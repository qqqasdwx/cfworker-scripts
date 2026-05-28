import type { DeploymentRow, Env, ProjectSettingsRow } from './types';

export interface ProjectSettingsInput {
  projectId?: string;
  enabled?: boolean;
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
  const now = new Date().toISOString();
  const zoneName = input.zoneName?.trim().toLowerCase() ?? '';
  const hostnamePrefix = normalizeHostnamePrefix(input.hostnamePrefix);
  const hostname = composeHostname(hostnamePrefix, zoneName, input.hostname);

  await db
    .prepare(
      `INSERT INTO project_settings
        (project_id, enabled, account_id, zone_id, zone_name, hostname_prefix, hostname, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id) DO UPDATE SET
        enabled = excluded.enabled,
        account_id = excluded.account_id,
        zone_id = excluded.zone_id,
        zone_name = excluded.zone_name,
        hostname_prefix = excluded.hostname_prefix,
        hostname = excluded.hostname,
        updated_at = excluded.updated_at`,
    )
    .bind(
      projectId,
      input.enabled === false ? 0 : 1,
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
  await db
    .prepare('UPDATE deployments SET status = ?, message = ?, updated_at = ? WHERE id = ?')
    .bind(status, message, now, id)
    .run();

  const deployment = await getDeployment(env, id);
  if (!deployment) {
    throw new Error('Deployment was not updated.');
  }
  return deployment;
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
