#!/usr/bin/env node

const target = process.argv[2];
const domain = process.argv[3];

if (!target || !domain) {
  console.error('Usage: node scripts/provision-access.mjs <preview|production> <admin-host>');
  process.exit(1);
}

const token = requireEnv('CLOUDFLARE_API_TOKEN');
const accountId = requireEnv('CLOUDFLARE_ACCOUNT_ID');
const adminEmails = parseAdminEmails(requireEnv('ACCESS_ADMIN_EMAILS'));
const apiBase = `https://api.cloudflare.com/client/v4/accounts/${accountId}`;
const appName = `cfworker-scripts-admin-${target}`;
const policyName = `Allow cfworker admin ${target}`;
const idpName = 'cfworker-scripts OTP';

const organization = await getOrganization();
const accessTeamDomain = normalizeTeamDomain(organization.auth_domain);
const idp = await ensureOneTimePinIdentityProvider();
const app = await ensureAccessApplication(idp.id);
const policy = await ensureEmailPolicy(app.id);

console.log(`ACCESS_TEAM_DOMAIN=${accessTeamDomain}`);
console.log(`ACCESS_AUD=${app.aud}`);
console.error(`Provisioned Access app ${app.id} and policy ${policy.id} for ${domain}.`);

async function getOrganization() {
  const response = await cloudflare('GET', '/access/organizations');
  if (!response.result?.auth_domain) {
    throw new Error('Cloudflare Zero Trust organization is missing auth_domain. Set up Zero Trust for this account first.');
  }
  return response.result;
}

async function ensureOneTimePinIdentityProvider() {
  const providers = await cloudflare('GET', '/access/identity_providers');
  const existing =
    providers.result.find((provider) => provider.type === 'onetimepin' && provider.name === idpName) ??
    providers.result.find((provider) => provider.type === 'onetimepin');

  if (existing) {
    return existing;
  }

  return (
    await cloudflare('POST', '/access/identity_providers', {
      config: {},
      name: idpName,
      type: 'onetimepin',
    })
  ).result;
}

async function ensureAccessApplication(idpId) {
  const applicationInput = {
    domain,
    type: 'self_hosted',
    name: appName,
    destinations: [{ type: 'public', uri: domain }],
    allowed_idps: [idpId],
    auto_redirect_to_identity: true,
    app_launcher_visible: false,
    http_only_cookie_attribute: true,
    same_site_cookie_attribute: 'strict',
    session_duration: process.env.ACCESS_SESSION_DURATION?.trim() || '24h',
  };

  const apps = await cloudflare('GET', `/access/apps?${new URLSearchParams({ domain, exact: 'true' })}`);
  const existing = apps.result.find((app) => app.domain === domain || app.destinations?.some((item) => item.uri === domain));

  if (!existing) {
    return (await cloudflare('POST', '/access/apps', applicationInput)).result;
  }

  const policies = await cloudflare('GET', `/access/apps/${existing.id}/policies`);
  assertNoUnmanagedPolicies(existing.id, policies.result);
  return (await cloudflare('PUT', `/access/apps/${existing.id}`, applicationInput)).result;
}

async function ensureEmailPolicy(appId) {
  const policyInput = {
    decision: 'allow',
    include: adminEmails.map((email) => ({ email: { email } })),
    name: policyName,
    precedence: 1,
    session_duration: process.env.ACCESS_SESSION_DURATION?.trim() || '24h',
  };

  const policies = await cloudflare('GET', `/access/apps/${appId}/policies`);
  assertNoUnmanagedPolicies(appId, policies.result);
  const existing = policies.result.find((policy) => policy.name === policyName);

  if (!existing) {
    const created = (await cloudflare('POST', `/access/apps/${appId}/policies`, policyInput)).result;
    await verifyManagedPolicySet(appId);
    return created;
  }

  const updated = (await cloudflare('PUT', `/access/apps/${appId}/policies/${existing.id}`, policyInput)).result;
  await verifyManagedPolicySet(appId);
  return updated;
}

async function cloudflare(method, path, body) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const payload = await response.json().catch(() => undefined);
  if (!response.ok || !payload?.success) {
    const message =
      payload?.errors?.map((error) => error.message).join('; ') || `${response.status} ${response.statusText}`;
    throw new Error(`Cloudflare API ${method} ${path} failed: ${message}`);
  }

  return payload;
}

function requireEnv(key) {
  const value = process.env[key]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function parseAdminEmails(value) {
  const emails = [...new Set(value.split(',').map((email) => email.trim().toLowerCase()).filter(Boolean))];
  if (emails.length === 0) {
    throw new Error('ACCESS_ADMIN_EMAILS must contain at least one email address.');
  }

  const invalid = emails.filter((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  if (invalid.length > 0) {
    throw new Error(`ACCESS_ADMIN_EMAILS contains invalid email address(es): ${invalid.join(', ')}`);
  }

  return emails;
}

function normalizeTeamDomain(value) {
  return value.replace(/^https?:\/\//i, '').replace(/\/+$/g, '').toLowerCase();
}

async function verifyManagedPolicySet(appId) {
  const policies = await cloudflare('GET', `/access/apps/${appId}/policies`);
  assertNoUnmanagedPolicies(appId, policies.result);
}

function assertNoUnmanagedPolicies(appId, policies) {
  const managed = policies.filter((policy) => policy.name === policyName);
  const unmanaged = policies.filter((policy) => policy.name !== policyName);

  if (managed.length > 1) {
    throw new Error(`Access app ${appId} has multiple managed policies named "${policyName}". Remove duplicates first.`);
  }

  if (unmanaged.length > 0) {
    throw new Error(
      `Access app ${appId} has unmanaged policies: ${unmanaged.map(formatPolicy).join(', ')}. ` +
        'Remove them before deploying so the admin app remains email-allowlist only.',
    );
  }
}

function formatPolicy(policy) {
  return `${policy.name || '(unnamed)'}${policy.id ? ` (${policy.id})` : ''}`;
}
