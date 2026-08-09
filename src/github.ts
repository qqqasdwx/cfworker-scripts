import type { DeploymentRow, DeploymentStatus, Env, ProjectDefinition } from './types';

export interface DispatchResult {
  configured: boolean;
  ok: boolean;
  message: string;
  runId?: string;
  runUrl?: string;
}

export interface WorkflowRunInfo {
  id: string;
  htmlUrl: string;
  status: DeploymentStatus;
  message: string;
}

interface GitHubRun {
  id: number;
  html_url?: string;
  status?: string;
  conclusion?: string | null;
  name?: string;
  display_title?: string;
}

export async function dispatchProjectDeployment(
  env: Env,
  project: ProjectDefinition,
  deployment: DeploymentRow,
  accessEnabled: boolean,
): Promise<DispatchResult> {
  const repo = getRepository(env);
  const workflow = getWorkflowFile(env);
  const token = env.GITHUB_DISPATCH_TOKEN?.trim();

  if (!repo || !workflow || !token) {
    return {
      configured: false,
      ok: false,
      message: 'GitHub workflow dispatch is not configured.',
    };
  }

  const response = await githubFetch(
    token,
    `/repos/${repo.owner}/${repo.name}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`,
    {
      method: 'POST',
      body: JSON.stringify({
        ref: env.GITHUB_REF?.trim() || 'master',
        inputs: {
          deployment_id: deployment.id,
          project_id: project.id,
          project_directory: project.source.directory,
          project_type: project.type,
          deploy_runtime: project.deploy.runtime,
          deploy_entrypoint: project.deploy.entrypoint,
          build_command: project.build.command,
          build_output: project.build.output,
          target_account_id: deployment.account_id,
          target_zone_id: deployment.zone_id,
          target_hostname: deployment.hostname,
          worker_name: deployment.worker_name,
          access_enabled: accessEnabled ? 'true' : 'false',
          admin_api_base_url: getAdminApiBaseUrl(env),
        },
      }),
    },
  );

  if (response.status === 204) {
    const run = await findWorkflowRunForDeployment(env, deployment.id);
    return {
      configured: true,
      ok: true,
      message: run
        ? `GitHub Actions deployment was queued: ${run.htmlUrl}`
        : 'GitHub Actions deployment was queued. Run link will appear after the next status refresh.',
      runId: run?.id,
      runUrl: run?.htmlUrl,
    };
  }

  return {
    configured: true,
    ok: false,
    message: `GitHub dispatch failed with ${response.status}: ${await response.text()}`,
  };
}

export async function findWorkflowRunForDeployment(
  env: Env,
  deploymentId: string,
): Promise<WorkflowRunInfo | null> {
  const repo = getRepository(env);
  const workflow = getWorkflowFile(env);
  const token = env.GITHUB_DISPATCH_TOKEN?.trim();

  if (!repo || !workflow || !token) {
    return null;
  }

  const query = new URLSearchParams({
    event: 'workflow_dispatch',
    per_page: '20',
  });
  const response = await githubFetch(
    token,
    `/repos/${repo.owner}/${repo.name}/actions/workflows/${encodeURIComponent(workflow)}/runs?${query}`,
  );

  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as { workflow_runs?: GitHubRun[] };
  const runs = payload.workflow_runs ?? [];
  const target = runs.find((run) => runMatchesDeployment(run, deploymentId));

  return target ? normalizeRun(target) : null;
}

export async function getWorkflowRun(env: Env, runId: string): Promise<WorkflowRunInfo> {
  const repo = getRepository(env);
  const token = env.GITHUB_DISPATCH_TOKEN?.trim();

  if (!repo || !token) {
    throw new Error('GitHub workflow status is not configured.');
  }

  const response = await githubFetch(token, `/repos/${repo.owner}/${repo.name}/actions/runs/${encodeURIComponent(runId)}`);
  if (!response.ok) {
    throw new Error(`GitHub run lookup failed with ${response.status}: ${await response.text()}`);
  }

  return normalizeRun((await response.json()) as GitHubRun);
}

function getRepository(env: Env): { owner: string; name: string } | null {
  const owner = env.GITHUB_OWNER?.trim();
  const repo = env.GITHUB_REPO?.trim();
  if (owner && repo) {
    return { owner, name: repo };
  }

  const repository = env.GITHUB_REPOSITORY?.trim();
  if (!repository) {
    return null;
  }
  const [repositoryOwner, repositoryName] = repository.split('/');
  if (!repositoryOwner || !repositoryName) {
    return null;
  }
  return { owner: repositoryOwner, name: repositoryName };
}

function getWorkflowFile(env: Env): string {
  return env.GITHUB_WORKFLOW_FILE?.trim() || 'deploy-project.yml';
}

function getAdminApiBaseUrl(env: Env): string {
  const host = env.ADMIN_HOST?.trim().replace(/^https?:\/\//i, '').replace(/\/+$/g, '');
  return host ? `https://${host}` : '';
}

function runMatchesDeployment(run: GitHubRun, deploymentId: string): boolean {
  const haystack = `${run.name ?? ''} ${run.display_title ?? ''}`.toLowerCase();
  return haystack.includes(deploymentId.toLowerCase());
}

function normalizeRun(run: GitHubRun): WorkflowRunInfo {
  const status = mapRunStatus(run);
  return {
    id: String(run.id),
    htmlUrl: run.html_url ?? '',
    status,
    message: `GitHub run ${run.id}: ${run.status ?? 'unknown'}${run.conclusion ? ` / ${run.conclusion}` : ''}`,
  };
}

function mapRunStatus(run: GitHubRun): DeploymentStatus {
  if (run.status === 'queued' || run.status === 'requested' || run.status === 'waiting' || run.status === 'pending') {
    return 'queued';
  }
  if (run.status === 'in_progress') {
    return 'running';
  }
  if (run.status === 'completed') {
    return run.conclusion === 'success' ? 'succeeded' : 'failed';
  }
  return 'queued';
}

function githubFetch(token: string, path: string, init: RequestInit = {}) {
  return fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'cfworker-scripts-admin',
      'X-GitHub-Api-Version': '2022-11-28',
      ...init.headers,
    },
  });
}
