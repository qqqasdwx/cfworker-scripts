export interface Env {
  ADMIN_HOST?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  GITHUB_OWNER?: string;
  GITHUB_REPO?: string;
  GITHUB_WORKFLOW_FILE?: string;
  GITHUB_REF?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  CF_READ_TOKEN?: string;
  DEV_ALLOW_LOCAL_ACCESS?: string;
  DB?: D1Database;
  ASSETS?: Fetcher;
}

export interface AccessUser {
  email: string;
  subject?: string;
  name?: string;
}

export interface AuthAllowed {
  ok: true;
  user: AccessUser;
}

export interface AuthDenied {
  ok: false;
  code: string;
  title: string;
  message: string;
  status: number;
}

export type AuthResult = AuthAllowed | AuthDenied;

export type ProjectType = 'worker' | 'pages' | 'static' | 'portal';

export interface ProjectDefinition {
  id: string;
  name: string;
  description: string;
  directory: string;
  type: ProjectType;
  targetName: string;
}

export interface ProjectSettingsRow {
  project_id: string;
  enabled: number;
  account_id: string;
  zone_id: string;
  zone_name: string;
  hostname_prefix: string;
  hostname: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectView extends ProjectDefinition {
  enabled: boolean;
  accountId: string;
  zoneId: string;
  zoneName: string;
  hostnamePrefix: string;
  hostname: string;
  settingsUpdatedAt: string;
}

export interface DeploymentRow {
  id: string;
  project_id: string;
  status: 'queued' | 'blocked' | 'failed' | 'succeeded';
  account_id: string;
  zone_id: string;
  zone_name: string;
  hostname: string;
  worker_name: string;
  requested_by: string;
  message: string;
  created_at: string;
  updated_at: string;
}

export interface CloudflareListResponse<T> {
  success: boolean;
  errors?: Array<{ code: number; message: string }>;
  result: T[];
}
