export interface Env {
  ADMIN_HOST?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ACCESS_ADMIN_EMAILS?: string;
  GITHUB_REPOSITORY?: string;
  GITHUB_OWNER?: string;
  GITHUB_REPO?: string;
  GITHUB_WORKFLOW_FILE?: string;
  GITHUB_REF?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  CF_READ_TOKEN?: string;
  CF_MANAGE_TOKEN?: string;
  DEPLOY_CALLBACK_TOKEN?: string;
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
export type ProjectSourceType = 'local';
export type DeployRuntime = 'worker' | 'pages' | 'static';
export type RuntimeStatus = 'unknown' | 'running' | 'stopped' | 'missing' | 'error';
export type DeploymentStatus = 'queued' | 'running' | 'blocked' | 'failed' | 'succeeded';

export interface ProjectSourceDefinition {
  type: ProjectSourceType;
  directory: string;
}

export interface ProjectBuildDefinition {
  command: string;
  output: string;
}

export interface ProjectDeployDefinition {
  runtime: DeployRuntime;
  entrypoint: string;
}

export interface ProjectDefinition {
  id: string;
  name: string;
  description: string;
  directory: string;
  type: ProjectType;
  targetName: string;
  source: ProjectSourceDefinition;
  build: ProjectBuildDefinition;
  deploy: ProjectDeployDefinition;
}

export interface ProjectSettingsRow {
  project_id: string;
  enabled: number;
  access_enabled: number;
  runtime_status: RuntimeStatus;
  last_status_checked_at: string;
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
  accessEnabled: boolean;
  runtimeStatus: RuntimeStatus;
  lastStatusCheckedAt: string;
  accountId: string;
  zoneId: string;
  zoneName: string;
  hostnamePrefix: string;
  hostname: string;
  settingsUpdatedAt: string;
  runtimeState: ProjectRuntimeStateRow | null;
  latestDeployment: DeploymentRow | null;
}

export interface DeploymentRow {
  id: string;
  project_id: string;
  status: DeploymentStatus;
  account_id: string;
  zone_id: string;
  zone_name: string;
  hostname: string;
  worker_name: string;
  requested_by: string;
  message: string;
  github_run_id: string;
  github_run_url: string;
  completed_at: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectRuntimeStateRow {
  project_id: string;
  worker_name: string;
  status: RuntimeStatus;
  worker_exists: number;
  route_exists: number;
  route_id: string;
  route_pattern: string;
  hostname: string;
  access_enabled: number;
  access_app_id: string;
  last_error: string;
  checked_at: string;
  updated_at: string;
}

export interface CloudflareListResponse<T> {
  success: boolean;
  errors?: Array<{ code: number; message: string }>;
  result: T[];
}
