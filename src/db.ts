import type { DeploymentRow, Env, ProjectRuntimeStateRow, ProjectSettingsRow, RuntimeStatus } from './types';

export interface ProjectSettingsInput {
  projectId?: string;
  enabled?: boolean;
  accessEnabled?: boolean;
  accountId?: string;
  zoneId?: string;
  zoneName?: string;
  hostnamePrefix?: string;
  hostname?: string;
}

export interface DeploymentInput {
  projectId?: string;
  accountId?: string;
  zoneId?: string;
  zoneName?: string;
  hostnamePrefix?: string;
  hostname?: string;
  enabled?: boolean;
  accessEnabled?: boolean;
}

export interface DeploymentRunInfoInput {
  githubRunId?: string | number;
  githubRunUrl?: string;
  status?: DeploymentRow['status'];
  message?: string;
}

export interface ProjectRuntimeStateInput {
  projectId?: string;
  workerName?: string;
  status?: RuntimeStatus;
  workerExists?: boolean;
  routeExists?: boolean;
  routeId?: string;
  routePattern?: string;
  hostname?: string;
  accessEnabled?: boolean;
  accessAppId?: string;
  lastError?: string;
  checkedAt?: string;
}

export function requireDb(env: Env): D1Database {
  if (!env.DB) {
    throw new Error('D1 binding DB is not configured.');
  }
  return env.DB;
}

export async function listProjectSettings(env: Env): Promise<ProjectSettingsRow[]> {
  const db = requireDb(env);
  const result = await db.prepare('SELECT * FROM project_settings ORDER BY project_id ASC').all<ProjectSettingsRow>();
  return result.results ?? [];
}

export async function getProjectSettings(env: Env, projectId: string): Promise<ProjectSettingsRow | null> {
  const db = requireDb(env);
  return db.prepare('SELECT * FROM project_settings WHERE project_id = ?').bind(projectId).first<ProjectSettingsRow>();
}

export async function upsertProjectSettings(
  env: Env,
  input: ProjectSettingsInput,
): Promise<ProjectSettingsRow> {
  const db = requireDb(env);
  const projectId = requiredString(input.projectId, 'projectId');
  const previous = await getProjectSettings(env, projectId);
  const now = new Date().toISOString();
  const zoneName = input.zoneName?.trim().toLowerCase() ?? '';
  const hostnamePrefix = normalizeHostnamePrefix(input.hostnamePrefix);
  const hostname = composeHostname(hostnamePrefix, zoneName, input.hostname);
  const enabled = input.enabled ?? (previous?.enabled === 1);
  const accessEnabled = input.accessEnabled ?? (previous?.access_enabled === 1);

  await db
    .prepare(
      `INSERT INTO project_settings
        (project_id, enabled, access_enabled, account_id, zone_id, zone_name, hostname_prefix, hostname, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id) DO UPDATE SET
        enabled = excluded.enabled,
        access_enabled = excluded.access_enabled,
        account_id = excluded.account_id,
        zone_id = excluded.zone_id,
        zone_name = excluded.zone_name,
        hostname_prefix = excluded.hostname_prefix,
        hostname = excluded.hostname,
        updated_at = excluded.updated_at`,
    )
    .bind(
      projectId,
      enabled ? 1 : 0,
      accessEnabled ? 1 : 0,
      input.accountId?.trim() ?? '',
      input.zoneId?.trim() ?? '',
      zoneName,
      hostnamePrefix,
      hostname,
      now,
      now,
    )
    .run();

  const settings = await getProjectSettings(env, projectId);
  if (!settings) {
    throw new Error('Project settings were not saved.');
  }
  return settings;
}

export async function listDeployments(env: Env): Promise<DeploymentRow[]> {
  const db = requireDb(env);
  const result = await db
    .prepare('SELECT * FROM deployments ORDER BY created_at DESC LIMIT 50')
    .all<DeploymentRow>();
  return result.results ?? [];
}

export async function getLatestDeploymentByProject(env: Env, projectId: string): Promise<DeploymentRow | null> {
  const db = requireDb(env);
  return db
    .prepare('SELECT * FROM deployments WHERE project_id = ? ORDER BY created_at DESC LIMIT 1')
    .bind(projectId)
    .first<DeploymentRow>();
}

export async function createDeployment(
  env: Env,
  input: DeploymentInput,
  requestedBy: string,
  targetName: string,
): Promise<DeploymentRow> {
  const db = requireDb(env);
  const projectId = requiredString(input.projectId, 'projectId');

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO deployments
        (id, project_id, status, account_id, zone_id, zone_name, hostname, worker_name, requested_by, message, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      projectId,
      'queued',
      input.accountId?.trim() ?? '',
      input.zoneId?.trim() ?? '',
      input.zoneName?.trim().toLowerCase() ?? '',
      input.hostname?.trim().toLowerCase() ?? '',
      targetName,
      requestedBy,
      '',
      now,
      now,
    )
    .run();

  const deployment = await getDeployment(env, id);
  if (!deployment) {
    throw new Error('Deployment was not created.');
  }
  return deployment;
}

export async function getDeployment(env: Env, id: string): Promise<DeploymentRow | null> {
  const db = requireDb(env);
  return db.prepare('SELECT * FROM deployments WHERE id = ?').bind(id).first<DeploymentRow>();
}

export async function setDeploymentStatus(
  env: Env,
  id: string,
  status: DeploymentRow['status'],
  message: string,
): Promise<DeploymentRow> {
  const db = requireDb(env);
  const now = new Date().toISOString();
  const completedAt = isFinalDeploymentStatus(status) ? now : '';
  await db
    .prepare('UPDATE deployments SET status = ?, message = ?, completed_at = ?, updated_at = ? WHERE id = ?')
    .bind(status, message, completedAt, now, id)
    .run();

  const deployment = await getDeployment(env, id);
  if (!deployment) {
    throw new Error('Deployment was not updated.');
  }
  return deployment;
}

export async function setDeploymentRunInfo(
  env: Env,
  id: string,
  input: DeploymentRunInfoInput,
): Promise<DeploymentRow> {
  const current = await getDeployment(env, id);
  if (!current) {
    throw new Error('Deployment was not found.');
  }

  const db = requireDb(env);
  const now = new Date().toISOString();
  const status = input.status ?? current.status;
  const completedAt = isFinalDeploymentStatus(status) ? current.completed_at || now : '';

  await db
    .prepare(
      `UPDATE deployments
       SET github_run_id = ?,
           github_run_url = ?,
           status = ?,
           message = ?,
           completed_at = ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      input.githubRunId === undefined ? current.github_run_id : String(input.githubRunId),
      input.githubRunUrl ?? current.github_run_url,
      status,
      input.message ?? current.message,
      completedAt,
      now,
      id,
    )
    .run();

  const deployment = await getDeployment(env, id);
  if (!deployment) {
    throw new Error('Deployment was not updated.');
  }
  return deployment;
}

export async function listRuntimeStates(env: Env): Promise<ProjectRuntimeStateRow[]> {
  const db = requireDb(env);
  const result = await db
    .prepare('SELECT * FROM project_runtime_states ORDER BY project_id ASC')
    .all<ProjectRuntimeStateRow>();
  return result.results ?? [];
}

export async function getRuntimeState(env: Env, projectId: string): Promise<ProjectRuntimeStateRow | null> {
  const db = requireDb(env);
  return db
    .prepare('SELECT * FROM project_runtime_states WHERE project_id = ?')
    .bind(projectId)
    .first<ProjectRuntimeStateRow>();
}

export async function upsertRuntimeState(
  env: Env,
  input: ProjectRuntimeStateInput,
): Promise<ProjectRuntimeStateRow> {
  const db = requireDb(env);
  const projectId = requiredString(input.projectId, 'projectId');
  const previous = await getRuntimeState(env, projectId);
  const now = new Date().toISOString();
  const checkedAt = input.checkedAt ?? now;
  const status = input.status ?? previous?.status ?? 'unknown';
  const workerExists = input.workerExists ?? previous?.worker_exists === 1;
  const routeExists = input.routeExists ?? previous?.route_exists === 1;
  const accessEnabled = input.accessEnabled ?? previous?.access_enabled === 1;

  await db
    .prepare(
      `INSERT INTO project_runtime_states
        (project_id, worker_name, status, worker_exists, route_exists, route_id, route_pattern, hostname, access_enabled, access_app_id, last_error, checked_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id) DO UPDATE SET
        worker_name = excluded.worker_name,
        status = excluded.status,
        worker_exists = excluded.worker_exists,
        route_exists = excluded.route_exists,
        route_id = excluded.route_id,
        route_pattern = excluded.route_pattern,
        hostname = excluded.hostname,
        access_enabled = excluded.access_enabled,
        access_app_id = excluded.access_app_id,
        last_error = excluded.last_error,
        checked_at = excluded.checked_at,
        updated_at = excluded.updated_at`,
    )
    .bind(
      projectId,
      input.workerName ?? previous?.worker_name ?? '',
      status,
      workerExists ? 1 : 0,
      routeExists ? 1 : 0,
      input.routeId ?? previous?.route_id ?? '',
      input.routePattern ?? previous?.route_pattern ?? '',
      input.hostname ?? previous?.hostname ?? '',
      accessEnabled ? 1 : 0,
      input.accessAppId ?? previous?.access_app_id ?? '',
      input.lastError ?? previous?.last_error ?? '',
      checkedAt,
      now,
    )
    .run();

  await updateProjectRuntimeStatus(env, projectId, status, checkedAt);

  const state = await getRuntimeState(env, projectId);
  if (!state) {
    throw new Error('Project runtime state was not saved.');
  }
  return state;
}

export async function updateProjectRuntimeStatus(
  env: Env,
  projectId: string,
  status: RuntimeStatus,
  checkedAt = new Date().toISOString(),
): Promise<void> {
  const db = requireDb(env);
  await db
    .prepare('UPDATE project_settings SET runtime_status = ?, last_status_checked_at = ?, updated_at = ? WHERE project_id = ?')
    .bind(status, checkedAt, new Date().toISOString(), projectId)
    .run();
}

export async function updateProjectAccessEnabled(
  env: Env,
  projectId: string,
  enabled: boolean,
): Promise<ProjectSettingsRow | null> {
  const db = requireDb(env);
  const now = new Date().toISOString();
  await db
    .prepare('UPDATE project_settings SET access_enabled = ?, updated_at = ? WHERE project_id = ?')
    .bind(enabled ? 1 : 0, now, projectId)
    .run();
  return getProjectSettings(env, projectId);
}

function isFinalDeploymentStatus(status: DeploymentRow['status']): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'blocked';
}

function requiredString(value: string | undefined, fieldName: string): string {
  const normalized = value?.trim();
  if (!normalized) {
    throw new Error(`${fieldName} is required.`);
  }
  return normalized;
}

function normalizeHostnamePrefix(value: string | undefined): string {
  const normalized = value?.trim().toLowerCase().replace(/^\.+|\.+$/g, '') ?? '';
  if (!normalized) {
    return '';
  }
  if (normalized.includes('/')) {
    throw new Error('Hostname prefix must not include protocol or path.');
  }
  if (normalized.includes('.')) {
    throw new Error('Hostname prefix should only contain the subdomain prefix, not the full hostname.');
  }
  if (!/^[a-z0-9-]+$/.test(normalized) || normalized.startsWith('-') || normalized.endsWith('-')) {
    throw new Error('Hostname prefix must use letters, numbers, and hyphens.');
  }
  return normalized;
}

function composeHostname(prefix: string, zoneName: string, fallback: string | undefined): string {
  if (prefix && zoneName) {
    return `${prefix}.${zoneName}`;
  }
  return fallback?.trim().toLowerCase() ?? '';
}
