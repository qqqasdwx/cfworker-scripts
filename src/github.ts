import type { DeploymentRow, Env, ProjectDefinition } from './types';

export interface DispatchResult {
  configured: boolean;
  ok: boolean;
  message: string;
}

export async function dispatchProjectDeployment(
  env: Env,
  project: ProjectDefinition,
  deployment: DeploymentRow,
): Promise<DispatchResult> {
  const owner = env.GITHUB_OWNER?.trim();
  const repo = env.GITHUB_REPO?.trim();
  const workflow = env.GITHUB_WORKFLOW_FILE?.trim();
  const token = env.GITHUB_DISPATCH_TOKEN?.trim();

  if (!owner || !repo || !workflow || !token) {
    return {
      configured: false,
      ok: false,
      message: 'GitHub workflow dispatch is not configured.',
    };
  }

  const response = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'cfworker-scripts-admin',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        ref: env.GITHUB_REF?.trim() || 'master',
        inputs: {
          deployment_id: deployment.id,
          project_id: project.id,
          project_directory: project.directory,
          project_type: project.type,
          target_account_id: deployment.account_id,
          target_zone_id: deployment.zone_id,
          target_hostname: deployment.hostname,
          worker_name: deployment.worker_name,
        },
      }),
    },
  );

  if (response.status === 204) {
    return {
      configured: true,
      ok: true,
      message: 'GitHub Actions deployment was queued.',
    };
  }

  return {
    configured: true,
    ok: false,
    message: `GitHub dispatch failed with ${response.status}: ${await response.text()}`,
  };
}
