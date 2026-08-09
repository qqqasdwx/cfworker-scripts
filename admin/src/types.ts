export interface AccessUser {
  email: string;
  subject?: string;
  name?: string;
}

export type ProjectType = 'worker' | 'pages' | 'static' | 'portal';
export type DeployRuntime = 'worker' | 'pages' | 'static';
export type RuntimeStatus = 'unknown' | 'running' | 'stopped' | 'missing' | 'error';
export type DeploymentStatus = 'queued' | 'running' | 'blocked' | 'failed' | 'succeeded';

export interface ProjectSourceDefinition {
  type: 'local';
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

export interface ProjectView {
  id: string;
  name: string;
  description: string;
  directory: string;
  type: ProjectType;
  targetName: string;
  source: ProjectSourceDefinition;
  build: ProjectBuildDefinition;
  deploy: ProjectDeployDefinition;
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

export interface ConfigItem {
  name: string;
  configured: boolean | null;
  location: string;
  type: string;
  reason: string;
}

export interface ConfigGroup {
  id?: string;
  title: string;
  description: string;
  configureAt: string;
  items: ConfigItem[];
  optional?: boolean;
}

export interface SetupStatus {
  configured: number;
  total: number;
  allConfigured: boolean;
  groups: ConfigGroup[];
  adminHost: boolean;
  accessConfigured: boolean;
  dbConfigured: boolean;
  githubDispatchConfigured: boolean;
  deploymentCallbackConfigured: boolean;
  cloudflareReadConfigured: boolean;
  cloudflareManageConfigured: boolean;
}

export interface BootstrapResponse {
  user: AccessUser;
  setup: SetupStatus;
  projects: ProjectView[];
  deployments: DeploymentRow[];
}

export interface CloudflareAccount {
  id: string;
  name: string;
}

export interface CloudflareZone {
  id: string;
  name: string;
}

export interface ProjectSettingsInput {
  projectId: string;
  enabled: boolean;
  accessEnabled: boolean;
  accountId: string;
  zoneId: string;
  zoneName: string;
  hostnamePrefix: string;
  hostname: string;
}

export interface DispatchResult {
  configured: boolean;
  ok: boolean;
  message: string;
  runId?: string;
  runUrl?: string;
}
