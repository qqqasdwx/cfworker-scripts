export interface AccessUser {
  email: string;
  subject?: string;
  name?: string;
}

export type ProjectType = 'worker' | 'pages' | 'static' | 'portal';

export interface ProjectView {
  id: string;
  name: string;
  description: string;
  directory: string;
  type: ProjectType;
  targetName: string;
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
  cloudflareReadConfigured: boolean;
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
}
