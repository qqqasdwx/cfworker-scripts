import type {
  BootstrapResponse,
  CloudflareAccount,
  CloudflareZone,
  DeploymentRow,
  DispatchResult,
  ProjectSettingsInput,
  ProjectRuntimeStateRow,
  ProjectView,
} from '../types';

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  const text = await response.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : response.statusText;
    throw new Error(message);
  }
  return data as T;
}

export function loadBootstrap() {
  return api<BootstrapResponse>('/api/bootstrap');
}

export function listAccounts() {
  return api<{ accounts: CloudflareAccount[] }>('/api/cloudflare/accounts');
}

export function listZones(accountId: string) {
  return api<{ zones: CloudflareZone[] }>(`/api/cloudflare/zones?accountId=${encodeURIComponent(accountId)}`);
}

export function saveProjectSettings(input: ProjectSettingsInput) {
  return api<{ project: ProjectView }>('/api/project-settings', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createDeployment(input: ProjectSettingsInput) {
  return api<{ deployment: DeploymentRow; dispatch: DispatchResult }>('/api/deployments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function syncDeployment(deploymentId: string) {
  return api<{ deployment: DeploymentRow }>(`/api/deployments/${encodeURIComponent(deploymentId)}/sync`, {
    method: 'POST',
  });
}

export function refreshProject(projectId: string) {
  return api<{ project: ProjectView; runtimeState: ProjectRuntimeStateRow }>(
    `/api/projects/${encodeURIComponent(projectId)}/refresh`,
    { method: 'POST' },
  );
}

export function setProjectEnabled(projectId: string, enabled: boolean) {
  return api<{ project: ProjectView }>(`/api/projects/${encodeURIComponent(projectId)}/enabled`, {
    method: 'POST',
    body: JSON.stringify({ enabled }),
  });
}

export function stopProjectRuntime(projectId: string) {
  return api<{ runtimeState: ProjectRuntimeStateRow }>(
    `/api/projects/${encodeURIComponent(projectId)}/runtime/stop`,
    { method: 'POST' },
  );
}

export function restoreProjectRuntime(projectId: string) {
  return api<{ runtimeState: ProjectRuntimeStateRow }>(
    `/api/projects/${encodeURIComponent(projectId)}/runtime/restore`,
    { method: 'POST' },
  );
}

export function setProjectAccess(projectId: string, enabled: boolean) {
  return api<{ project: ProjectView; runtimeState: ProjectRuntimeStateRow }>(
    `/api/projects/${encodeURIComponent(projectId)}/access`,
    {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    },
  );
}
