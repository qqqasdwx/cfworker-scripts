import type {
  Env,
  ProjectDefinition,
  ProjectRuntimeStateRow,
  ProjectSettingsRow,
  RuntimeStatus,
} from './types';

export interface RuntimeSnapshot {
  workerName: string;
  status: RuntimeStatus;
  workerExists: boolean;
  routeExists: boolean;
  routeId: string;
  routePattern: string;
  hostname: string;
  accessEnabled: boolean;
  accessAppId: string;
  lastError: string;
}

interface CloudflareResponse<T> {
  success: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  result: T;
}

interface WorkerRoute {
  id: string;
  pattern: string;
  script?: string;
}

interface AccessIdentityProvider {
  id: string;
  name?: string;
  type?: string;
}

interface AccessApplication {
  id: string;
  name?: string;
  domain?: string;
  aud?: string;
  destinations?: Array<{ type?: string; uri?: string }>;
}

interface AccessPolicy {
  id: string;
  name?: string;
}

const projectAccessIdpName = 'cfworker-scripts OTP';

export async function readProjectRuntime(
  env: Env,
  project: ProjectDefinition,
  settings: ProjectSettingsRow | null,
): Promise<RuntimeSnapshot> {
  const hostname = settings?.hostname ?? '';
  const workerName = project.targetName;
  const zoneId = settings?.zone_id ?? '';
  const accountId = settings?.account_id ?? '';
  const snapshot: RuntimeSnapshot = {
    workerName,
    status: 'unknown',
    workerExists: false,
    routeExists: false,
    routeId: '',
    routePattern: hostname ? routePatternForHostname(hostname) : '',
    hostname,
    accessEnabled: false,
    accessAppId: '',
    lastError: '',
  };

  if (project.deploy.runtime !== 'worker') {
    return {
      ...snapshot,
      status: 'error',
      lastError: `Runtime ${project.deploy.runtime} is not supported in phase 1.`,
    };
  }

  if (!accountId || !zoneId || !hostname) {
    return {
      ...snapshot,
      status: 'unknown',
      lastError: 'Target account, zone, or hostname is not configured.',
    };
  }

  try {
    const token = getCloudflareToken(env, false);
    snapshot.workerExists = await workerExists(token, accountId, workerName);
    const route = await findWorkerRouteByPattern(token, zoneId, hostname);
    snapshot.routeExists = route?.script === workerName;
    snapshot.routeId = route?.id ?? '';
    snapshot.routePattern = route?.pattern ?? snapshot.routePattern;

    const accessApp = await findProjectAccessApplication(token, accountId, project.id, hostname);
    snapshot.accessEnabled = Boolean(accessApp);
    snapshot.accessAppId = accessApp?.id ?? '';
    snapshot.status = resolveRuntimeStatus(snapshot.workerExists, snapshot.routeExists);
    if (route && route.script !== workerName) {
      snapshot.status = 'error';
      snapshot.lastError = `Route ${route.pattern} is bound to ${route.script || 'no Worker'}, not ${workerName}.`;
    }
    if (accessApp && accessApp.name !== projectAccessApplicationName(project.id)) {
      snapshot.lastError = [
        snapshot.lastError,
        `Access application ${accessApp.name || accessApp.id} is not managed by this project.`,
      ]
        .filter(Boolean)
        .join(' ');
    }
    return snapshot;
  } catch (error) {
    return {
      ...snapshot,
      status: 'error',
      lastError: error instanceof Error ? error.message : 'Cloudflare status check failed.',
    };
  }
}

export async function stopProjectRoute(
  env: Env,
  project: ProjectDefinition,
  settings: ProjectSettingsRow,
  previousState: ProjectRuntimeStateRow | null,
): Promise<RuntimeSnapshot> {
  assertWorkerRuntime(project);
  const token = getCloudflareToken(env, true);
  const hostname = requiredSetting(settings.hostname, 'hostname');
  const zoneId = requiredSetting(settings.zone_id, 'zoneId');
  const accountId = requiredSetting(settings.account_id, 'accountId');
  const workerName = project.targetName;

  const route = await findWorkerRouteByPattern(token, zoneId, hostname);
  if (route && route.script !== workerName) {
    throw new Error(`Route ${route.pattern} is bound to ${route.script || 'no Worker'}; refusing to delete it for ${workerName}.`);
  }
  if (route) {
    await cloudflare(token, 'DELETE', `/zones/${zoneId}/workers/routes/${route.id}`);
  }

  return {
    workerName,
    status: 'stopped',
    workerExists: await workerExists(token, accountId, workerName),
    routeExists: false,
    routeId: previousState?.route_id || route?.id || '',
    routePattern: previousState?.route_pattern || route?.pattern || routePatternForHostname(hostname),
    hostname,
    accessEnabled: previousState?.access_enabled === 1,
    accessAppId: previousState?.access_app_id ?? '',
    lastError: '',
  };
}

export async function restoreProjectRoute(
  env: Env,
  project: ProjectDefinition,
  settings: ProjectSettingsRow,
  previousState: ProjectRuntimeStateRow | null,
): Promise<RuntimeSnapshot> {
  assertWorkerRuntime(project);
  const token = getCloudflareToken(env, true);
  const hostname = requiredSetting(settings.hostname, 'hostname');
  const zoneId = requiredSetting(settings.zone_id, 'zoneId');
  const accountId = requiredSetting(settings.account_id, 'accountId');
  const workerName = project.targetName;
  const pattern = previousState?.route_pattern || routePatternForHostname(hostname);

  const existing = await findWorkerRouteByPattern(token, zoneId, hostname);
  if (existing && existing.script !== workerName) {
    throw new Error(`Route ${existing.pattern} is bound to ${existing.script || 'no Worker'}; refusing to overwrite it for ${workerName}.`);
  }
  const route =
    existing ??
    (
      await cloudflare<WorkerRoute>(token, 'POST', `/zones/${zoneId}/workers/routes`, {
        pattern,
        script: workerName,
      })
    ).result;
  const exists = await workerExists(token, accountId, workerName);

  return {
    workerName,
    status: resolveRuntimeStatus(exists, true),
    workerExists: exists,
    routeExists: true,
    routeId: route.id,
    routePattern: route.pattern,
    hostname,
    accessEnabled: previousState?.access_enabled === 1,
    accessAppId: previousState?.access_app_id ?? '',
    lastError: '',
  };
}

export async function setProjectAccess(
  env: Env,
  project: ProjectDefinition,
  settings: ProjectSettingsRow,
  enabled: boolean,
): Promise<{ enabled: boolean; appId: string }> {
  assertWorkerRuntime(project);
  const token = getCloudflareToken(env, true);
  const accountId = requiredSetting(settings.account_id, 'accountId');
  const hostname = requiredSetting(settings.hostname, 'hostname');

  if (!enabled) {
    const app = await findManagedProjectAccessApplication(token, accountId, project.id, hostname);
    if (app) {
      await cloudflare(token, 'DELETE', `/accounts/${accountId}/access/apps/${app.id}`);
    }
    return { enabled: false, appId: '' };
  }

  const emails = parseAdminEmails(env.ACCESS_ADMIN_EMAILS);
  const idp = await ensureOneTimePinIdentityProvider(token, accountId);
  const app = await ensureProjectAccessApplication(token, accountId, project, hostname, idp.id);
  await ensureProjectAccessPolicy(token, accountId, app.id, project.id, emails);
  return { enabled: true, appId: app.id };
}

function assertWorkerRuntime(project: ProjectDefinition): void {
  if (project.deploy.runtime !== 'worker') {
    throw new Error(`Runtime ${project.deploy.runtime} is not supported in phase 1.`);
  }
}

function resolveRuntimeStatus(worker: boolean, route: boolean): RuntimeStatus {
  if (!worker) {
    return 'missing';
  }
  return route ? 'running' : 'stopped';
}

async function workerExists(token: string, accountId: string, workerName: string): Promise<boolean> {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${encodeURIComponent(workerName)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );

  if (response.status === 404) {
    return false;
  }

  if (!response.ok) {
    throw new Error(`Cloudflare worker lookup failed with ${response.status}: ${await response.text()}`);
  }

  return true;
}

async function findWorkerRouteByPattern(
  token: string,
  zoneId: string,
  hostname: string,
): Promise<WorkerRoute | null> {
  const data = await cloudflare<WorkerRoute[]>(token, 'GET', `/zones/${zoneId}/workers/routes?per_page=100`);
  const expected = routePatternForHostname(hostname);
  return data.result.find((route) => route.pattern === expected) ?? null;
}

async function findProjectAccessApplication(
  token: string,
  accountId: string,
  projectId: string,
  hostname: string,
): Promise<AccessApplication | null> {
  const params = new URLSearchParams({ domain: hostname, exact: 'true' });
  const data = await cloudflare<AccessApplication[]>(token, 'GET', `/accounts/${accountId}/access/apps?${params}`);
  const appName = projectAccessApplicationName(projectId);
  return (
    data.result.find((app) => app.name === appName) ??
    data.result.find((app) => app.domain === hostname || app.destinations?.some((destination) => destination.uri === hostname)) ??
    null
  );
}

async function findManagedProjectAccessApplication(
  token: string,
  accountId: string,
  projectId: string,
  hostname: string,
): Promise<AccessApplication | null> {
  const appName = projectAccessApplicationName(projectId);
  const app = await findProjectAccessApplication(token, accountId, projectId, hostname);
  return app?.name === appName ? app : null;
}

async function ensureOneTimePinIdentityProvider(
  token: string,
  accountId: string,
): Promise<AccessIdentityProvider> {
  const data = await cloudflare<AccessIdentityProvider[]>(
    token,
    'GET',
    `/accounts/${accountId}/access/identity_providers`,
  );
  const existing =
    data.result.find((provider) => provider.type === 'onetimepin' && provider.name === projectAccessIdpName) ??
    data.result.find((provider) => provider.type === 'onetimepin');

  if (existing) {
    return existing;
  }

  return (
    await cloudflare<AccessIdentityProvider>(token, 'POST', `/accounts/${accountId}/access/identity_providers`, {
      config: {},
      name: projectAccessIdpName,
      type: 'onetimepin',
    })
  ).result;
}

async function ensureProjectAccessApplication(
  token: string,
  accountId: string,
  project: ProjectDefinition,
  hostname: string,
  idpId: string,
): Promise<AccessApplication> {
  const input = {
    domain: hostname,
    type: 'self_hosted',
    name: projectAccessApplicationName(project.id),
    destinations: [{ type: 'public', uri: hostname }],
    allowed_idps: [idpId],
    auto_redirect_to_identity: true,
    app_launcher_visible: false,
    http_only_cookie_attribute: true,
    same_site_cookie_attribute: 'lax',
    session_duration: '24h',
  };
  const existing = await findProjectAccessApplication(token, accountId, project.id, hostname);
  if (existing && existing.name !== projectAccessApplicationName(project.id)) {
    throw new Error(
      `Hostname ${hostname} already has Access application ${existing.name || existing.id}; refusing to overwrite it.`,
    );
  }

  if (!existing) {
    return (await cloudflare<AccessApplication>(token, 'POST', `/accounts/${accountId}/access/apps`, input)).result;
  }

  return (
    await cloudflare<AccessApplication>(token, 'PUT', `/accounts/${accountId}/access/apps/${existing.id}`, input)
  ).result;
}

async function ensureProjectAccessPolicy(
  token: string,
  accountId: string,
  appId: string,
  projectId: string,
  emails: string[],
): Promise<AccessPolicy> {
  const policyName = projectAccessPolicyName(projectId);
  const input = {
    decision: 'allow',
    include: emails.map((email) => ({ email: { email } })),
    name: policyName,
    precedence: 1,
    session_duration: '24h',
  };
  const policies = await cloudflare<AccessPolicy[]>(
    token,
    'GET',
    `/accounts/${accountId}/access/apps/${appId}/policies`,
  );
  const existing = policies.result.find((policy) => policy.name === policyName);

  if (!existing) {
    return (
      await cloudflare<AccessPolicy>(token, 'POST', `/accounts/${accountId}/access/apps/${appId}/policies`, input)
    ).result;
  }

  return (
    await cloudflare<AccessPolicy>(
      token,
      'PUT',
      `/accounts/${accountId}/access/apps/${appId}/policies/${existing.id}`,
      input,
    )
  ).result;
}

async function cloudflare<T>(
  token: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<CloudflareResponse<T>> {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const payload = (await response.json().catch(() => undefined)) as CloudflareResponse<T> | undefined;
  if (!response.ok || !payload?.success) {
    const message = payload?.errors?.map((error) => error.message).filter(Boolean).join('; ');
    throw new Error(`Cloudflare API ${method} ${path} failed: ${message || `${response.status} ${response.statusText}`}`);
  }

  return payload;
}

function getCloudflareToken(env: Env, write: boolean): string {
  const manageToken = env.CF_MANAGE_TOKEN?.trim();
  if (manageToken) {
    return manageToken;
  }
  throw new Error(
    write
      ? 'CF_MANAGE_TOKEN is required for project runtime and Access changes.'
      : 'CF_MANAGE_TOKEN is required for project status checks.',
  );
}

function parseAdminEmails(value: string | undefined): string[] {
  const emails = [...new Set((value ?? '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean))];
  if (emails.length === 0) {
    throw new Error('ACCESS_ADMIN_EMAILS is required to enable project Access.');
  }

  const invalid = emails.filter((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  if (invalid.length > 0) {
    throw new Error(`ACCESS_ADMIN_EMAILS contains invalid email address(es): ${invalid.join(', ')}`);
  }

  return emails;
}

function requiredSetting(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new Error(`${field} is required.`);
  }
  return normalized;
}

function routePatternForHostname(hostname: string): string {
  return `${hostname.toLowerCase()}/*`;
}

function projectAccessApplicationName(projectId: string): string {
  return `cfworker-scripts-project-${projectId}`;
}

function projectAccessPolicyName(projectId: string): string {
  return `Allow cfworker project ${projectId}`;
}
