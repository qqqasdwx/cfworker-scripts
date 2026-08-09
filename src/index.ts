import { authenticateAdmin } from './access';
import {
  readProjectRuntime,
  restoreProjectRoute,
  setProjectAccess,
  stopProjectRoute,
} from './cloudflare';
import {
  createDeployment,
  getDeployment,
  getLatestDeploymentByProject,
  getProjectSettings,
  getRuntimeState,
  listDeployments,
  listProjectSettings,
  listRuntimeStates,
  setDeploymentRunInfo,
  setDeploymentStatus,
  updateProjectAccessEnabled,
  upsertProjectSettings,
  upsertRuntimeState,
  type DeploymentInput,
  type ProjectSettingsInput,
} from './db';
import { PROJECTS } from './generated/projects';
import { dispatchProjectDeployment, findWorkflowRunForDeployment, getWorkflowRun } from './github';
import { renderAccessSetup } from './html';
import type {
  CloudflareListResponse,
  DeploymentRow,
  Env,
  ProjectDefinition,
  ProjectRuntimeStateRow,
  ProjectSettingsRow,
} from './types';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204 });
    }

    if (request.method === 'POST' && url.pathname.match(/^\/api\/deployments\/[^/]+\/callback$/)) {
      try {
        return json({ deployment: await handleDeploymentCallback(request, env, url.pathname.split('/')[3]) });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unexpected error';
        return json({ error: message }, message.includes('not configured') ? 503 : 400);
      }
    }

    const auth = await authenticateAdmin(request, env);
    if (!auth.ok) {
      if (url.pathname.startsWith('/api/')) {
        return json({ error: auth.message, code: auth.code }, auth.status);
      }
      return html(renderAccessSetup(auth, { localDevAccessEnabled: env.DEV_ALLOW_LOCAL_ACCESS === 'true' }), auth.status);
    }

    try {
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/admin')) {
        return serveAsset(request, env);
      }

      if (request.method === 'GET' && url.pathname === '/api/bootstrap') {
        const settings = await listProjectSettings(env);
        const runtimeStates = await listRuntimeStates(env);
        const deployments = await syncPendingDeployments(env, await listDeployments(env));
        return json({
          user: auth.user,
          setup: setupStatus(env),
          projects: mergeProjects(settings, runtimeStates, deployments),
          deployments,
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/projects') {
        const settings = await listProjectSettings(env);
        const runtimeStates = await listRuntimeStates(env);
        const deployments = await syncPendingDeployments(env, await listDeployments(env));
        return json({ projects: mergeProjects(settings, runtimeStates, deployments) });
      }

      if (request.method === 'POST' && url.pathname === '/api/project-settings') {
        const input = (await request.json()) as ProjectSettingsInput;
        const project = requireProject(input.projectId);
        const previousSettings = await getProjectSettings(env, project.id);
        const settings = await upsertProjectSettings(env, {
          ...input,
          accessEnabled: previousSettings?.access_enabled === 1,
        });
        const runtimeState = await getRuntimeState(env, project.id);
        const latestDeployment = await getLatestDeploymentByProject(env, project.id);
        return json({ project: mergeProject(project, settings, runtimeState, latestDeployment) });
      }

      if (request.method === 'GET' && url.pathname === '/api/deployments') {
        return json({ deployments: await syncPendingDeployments(env, await listDeployments(env)) });
      }

      if (request.method === 'POST' && url.pathname === '/api/deployments') {
        const input = (await request.json()) as DeploymentInput;
        const project = requireProject(input.projectId);
        const previousSettings = await getProjectSettings(env, project.id);
        const enabled = input.enabled ?? previousSettings?.enabled === 1;
        const accessEnabled = previousSettings?.access_enabled === 1;

        if (!enabled) {
          throw new Error('Project is disabled.');
        }
        if (project.deploy.runtime !== 'worker') {
          throw new Error(`Runtime ${project.deploy.runtime} is not supported in phase 1.`);
        }

        const settings = await upsertProjectSettings(env, {
          projectId: project.id,
          enabled,
          accessEnabled,
          accountId: input.accountId ?? previousSettings?.account_id ?? '',
          zoneId: input.zoneId ?? previousSettings?.zone_id ?? '',
          zoneName: input.zoneName ?? previousSettings?.zone_name ?? '',
          hostnamePrefix: input.hostnamePrefix ?? previousSettings?.hostname_prefix ?? '',
          hostname: input.hostname ?? previousSettings?.hostname ?? '',
        });

        if (!settings.account_id || !settings.zone_id || !settings.hostname) {
          throw new Error('Target account, zone, and hostname are required before deployment.');
        }

        const deployment = await createDeployment(
          env,
          {
            projectId: project.id,
            accountId: settings.account_id,
            zoneId: settings.zone_id,
            zoneName: settings.zone_name,
            hostname: settings.hostname,
            accessEnabled,
          },
          auth.user.email,
          project.targetName,
        );
        const dispatch = await dispatchProjectDeployment(env, project, deployment, accessEnabled);
        let updated = await setDeploymentStatus(
          env,
          deployment.id,
          dispatch.ok ? 'queued' : dispatch.configured ? 'failed' : 'blocked',
          dispatch.message,
        );
        if (dispatch.runId || dispatch.runUrl) {
          updated = await setDeploymentRunInfo(env, deployment.id, {
            githubRunId: dispatch.runId,
            githubRunUrl: dispatch.runUrl,
          });
        }

        return json({ deployment: updated, dispatch }, dispatch.ok ? 202 : 200);
      }

      if (request.method === 'POST' && url.pathname.match(/^\/api\/deployments\/[^/]+\/sync$/)) {
        const deploymentId = url.pathname.split('/')[3];
        const deployment = await syncDeploymentStatus(env, deploymentId);
        return json({ deployment });
      }

      if (request.method === 'POST' && url.pathname.match(/^\/api\/projects\/[^/]+\/refresh$/)) {
        const projectId = url.pathname.split('/')[3];
        const project = requireProject(projectId);
        const settings = await getProjectSettings(env, project.id);
        const snapshot = await readProjectRuntime(env, project, settings);
        const runtimeState = await upsertRuntimeState(env, {
          projectId: project.id,
          workerName: snapshot.workerName,
          status: snapshot.status,
          workerExists: snapshot.workerExists,
          routeExists: snapshot.routeExists,
          routeId: snapshot.routeId,
          routePattern: snapshot.routePattern,
          hostname: snapshot.hostname,
          accessEnabled: snapshot.accessEnabled,
          accessAppId: snapshot.accessAppId,
          lastError: snapshot.lastError,
        });
        const latestDeployment = await getLatestDeploymentByProject(env, project.id);
        return json({ project: mergeProject(project, settings, runtimeState, latestDeployment), runtimeState });
      }

      if (request.method === 'POST' && url.pathname.match(/^\/api\/projects\/[^/]+\/enabled$/)) {
        const projectId = url.pathname.split('/')[3];
        const project = requireProject(projectId);
        const input = (await request.json()) as { enabled?: boolean };
        const previousSettings = await getProjectSettings(env, project.id);
        const settings = await upsertProjectSettings(env, {
          projectId: project.id,
          enabled: input.enabled === true,
          accessEnabled: previousSettings?.access_enabled === 1,
          accountId: previousSettings?.account_id ?? '',
          zoneId: previousSettings?.zone_id ?? '',
          zoneName: previousSettings?.zone_name ?? '',
          hostnamePrefix: previousSettings?.hostname_prefix ?? '',
          hostname: previousSettings?.hostname ?? '',
        });
        const runtimeState = await getRuntimeState(env, project.id);
        const latestDeployment = await getLatestDeploymentByProject(env, project.id);
        return json({ project: mergeProject(project, settings, runtimeState, latestDeployment) });
      }

      if (request.method === 'POST' && url.pathname.match(/^\/api\/projects\/[^/]+\/runtime\/stop$/)) {
        const projectId = url.pathname.split('/')[3];
        const project = requireProject(projectId);
        const settings = await requireProjectSettings(env, project.id);
        const previousState = await getRuntimeState(env, project.id);
        const snapshot = await stopProjectRoute(env, project, settings, previousState);
        const runtimeState = await upsertRuntimeState(env, {
          projectId: project.id,
          workerName: snapshot.workerName,
          status: snapshot.status,
          workerExists: snapshot.workerExists,
          routeExists: snapshot.routeExists,
          routeId: snapshot.routeId,
          routePattern: snapshot.routePattern,
          hostname: snapshot.hostname,
          accessEnabled: snapshot.accessEnabled,
          accessAppId: snapshot.accessAppId,
          lastError: snapshot.lastError,
        });
        return json({ runtimeState });
      }

      if (request.method === 'POST' && url.pathname.match(/^\/api\/projects\/[^/]+\/runtime\/restore$/)) {
        const projectId = url.pathname.split('/')[3];
        const project = requireProject(projectId);
        const settings = await requireProjectSettings(env, project.id);
        const previousState = await getRuntimeState(env, project.id);
        const snapshot = await restoreProjectRoute(env, project, settings, previousState);
        const runtimeState = await upsertRuntimeState(env, {
          projectId: project.id,
          workerName: snapshot.workerName,
          status: snapshot.status,
          workerExists: snapshot.workerExists,
          routeExists: snapshot.routeExists,
          routeId: snapshot.routeId,
          routePattern: snapshot.routePattern,
          hostname: snapshot.hostname,
          accessEnabled: snapshot.accessEnabled,
          accessAppId: snapshot.accessAppId,
          lastError: snapshot.lastError,
        });
        return json({ runtimeState });
      }

      if (request.method === 'POST' && url.pathname.match(/^\/api\/projects\/[^/]+\/access$/)) {
        const projectId = url.pathname.split('/')[3];
        const project = requireProject(projectId);
        const input = (await request.json()) as { enabled?: boolean };
        const settings = await requireProjectSettings(env, project.id);
        const result = await setProjectAccess(env, project, settings, input.enabled === true);
        const updatedSettings = await updateProjectAccessEnabled(env, project.id, result.enabled);
        const previousState = await getRuntimeState(env, project.id);
        const runtimeState = await upsertRuntimeState(env, {
          projectId: project.id,
          workerName: project.targetName,
          status: previousState?.status ?? settings.runtime_status,
          workerExists: previousState?.worker_exists === 1,
          routeExists: previousState?.route_exists === 1,
          routeId: previousState?.route_id ?? '',
          routePattern: previousState?.route_pattern ?? '',
          hostname: settings.hostname,
          accessEnabled: result.enabled,
          accessAppId: result.appId,
          lastError: '',
        });
        const latestDeployment = await getLatestDeploymentByProject(env, project.id);
        return json({
          project: mergeProject(project, updatedSettings ?? settings, runtimeState, latestDeployment),
          runtimeState,
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/cloudflare/accounts') {
        return json({ accounts: await listCloudflareAccounts(env) });
      }

      if (request.method === 'GET' && url.pathname === '/api/cloudflare/zones') {
        return json({ zones: await listCloudflareZones(env, url.searchParams.get('accountId')) });
      }

      if (request.method === 'GET' && url.pathname === '/api/session') {
        return json({ user: auth.user, setup: setupStatus(env) });
      }

      if (url.pathname === '/favicon.ico') {
        return serveAsset(request, env);
      }

      if (request.method === 'GET' && !url.pathname.startsWith('/api/')) {
        return serveAsset(request, env);
      }

      return json({ error: 'Not found' }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected error';
      return json({ error: message }, message.includes('not configured') ? 503 : 400);
    }
  },
};

function setupStatus(env: Env) {
  const groups = [
    configGroup(
      'admin-access',
      '管理后台访问保护',
      '控制谁能打开管理后台，并校验请求确实来自 Cloudflare Access 保护的管理域名。',
      '在 Cloudflare Zero Trust 为 preview/production 各自的管理域名创建 Access Self-hosted application，并在 Access policy 中限制允许访问的用户。代码不维护邮箱白名单，不要把 Access policy 开放给任意邮箱。',
      [
        configItem(
          'ADMIN_HOST',
          Boolean(env.ADMIN_HOST?.trim()),
          'Cloudflare Worker 变量',
          '文本',
          '限制管理后台只能从指定管理域名访问，避免 workers.dev 等未保护入口绕过 Access。',
        ),
        configItem(
          'ACCESS_TEAM_DOMAIN',
          Boolean(env.ACCESS_TEAM_DOMAIN?.trim()),
          'Cloudflare Worker 变量',
          '文本',
          '用于校验 Cloudflare Access JWT 的 issuer，例如 your-team.cloudflareaccess.com。',
        ),
        configItem(
          'ACCESS_AUD',
          Boolean(env.ACCESS_AUD?.trim()),
          'Cloudflare Worker 变量',
          '文本',
          '用于校验 Cloudflare Access JWT 的 audience，确保凭证来自正确的 Access 应用。',
        ),
      ],
    ),
    configGroup(
      'runtime-data',
      '运行时数据存储',
      '保存项目启用状态、部署目标和部署历史。',
      'preview 和 production 使用不同 D1。无需手动创建数据库或填写 database_id；部署脚本会通过 Wrangler 自动创建并绑定 DB。',
      [
        configItem(
          'DB',
          Boolean(env.DB),
          'Cloudflare Worker 绑定',
          'D1 数据库绑定（自动 provision）',
          '绑定名必须是 DB。远程部署会自动创建并绑定；没有这个绑定时，管理后台无法保存项目配置或部署历史。',
        ),
      ],
    ),
    configGroup(
      'cloudflare-read',
      'Cloudflare 项目管理',
      '读取账号/Zone，并对项目 route、runtime 状态和项目级 Access 执行管理操作。',
      '去 Cloudflare API Tokens 创建 token，然后分别在 preview/production Worker 的 Secrets 中配置。只读下拉可用 CF_READ_TOKEN；启停入口和项目级 Access 需要 CF_MANAGE_TOKEN。',
      [
        configItem(
          'CF_READ_TOKEN',
          Boolean(env.CF_READ_TOKEN?.trim()),
          'Cloudflare Worker 变量',
          '密钥',
          '只读调用 Cloudflare API，列出账号和 zone。最小权限：Account Settings Read + Zone Read，应配置为 Secret。',
        ),
        configItem(
          'CF_MANAGE_TOKEN',
          Boolean(env.CF_MANAGE_TOKEN?.trim()),
          'Cloudflare Worker 变量',
          '密钥',
          '项目状态刷新、route 启停和项目级 Access 开关使用的写权限 token，应配置为 Secret。',
        ),
        configItem(
          'ACCESS_ADMIN_EMAILS',
          Boolean(env.ACCESS_ADMIN_EMAILS?.trim()),
          'Cloudflare Worker 变量',
          '文本或密钥',
          '项目级 Access 默认 allowlist，和管理后台部署脚本使用同一组管理员邮箱。',
        ),
      ],
    ),
    configGroup(
      'project-dispatch',
      '项目部署触发',
      '管理后台点击部署时，固定触发本仓库 .github/workflows/deploy-project.yml。',
      '第一阶段不要求配置外部仓库；可通过 GITHUB_REPOSITORY 或 GITHUB_OWNER/GITHUB_REPO 明确当前仓库，GITHUB_DISPATCH_TOKEN 用对应 Worker Secret 保存。',
      [
        configItem(
          'GITHUB_REPOSITORY',
          Boolean(env.GITHUB_REPOSITORY?.trim() || (env.GITHUB_OWNER?.trim() && env.GITHUB_REPO?.trim())),
          'Cloudflare Worker 变量',
          '文本',
          '当前仓库路径，例如 qqqasdwx/cfworker-scripts。也可用 GITHUB_OWNER + GITHUB_REPO 分开配置。',
        ),
        configItem(
          'GITHUB_OWNER',
          null,
          'Cloudflare Worker 变量',
          '文本',
          '可选。未设置 GITHUB_REPOSITORY 时，用它和 GITHUB_REPO 组成当前仓库路径。',
        ),
        configItem(
          'GITHUB_REPO',
          null,
          'Cloudflare Worker 变量',
          '文本',
          '可选。未设置 GITHUB_REPOSITORY 时，用它和 GITHUB_OWNER 组成当前仓库路径。',
        ),
        configItem(
          'GITHUB_WORKFLOW_FILE',
          null,
          'Cloudflare Worker 变量',
          '文本',
          '可选。未设置时固定使用 deploy-project.yml。',
        ),
        configItem(
          'GITHUB_DISPATCH_TOKEN',
          Boolean(env.GITHUB_DISPATCH_TOKEN?.trim()),
          'Cloudflare Worker 变量',
          '密钥',
          '用于调用本仓库的 GitHub workflow_dispatch API，应配置为 Secret，不能用明文变量。',
        ),
        configItem(
          'DEPLOY_CALLBACK_TOKEN',
          Boolean(env.DEPLOY_CALLBACK_TOKEN?.trim()),
          'Cloudflare Worker 变量',
          '密钥',
          '可选但建议配置。deploy-project.yml 完成后用它回写部署最终状态，避免长期 queued。',
        ),
      ],
    ),
    configGroup(
      'optional',
      '可选行为',
      '不影响管理后台启动，但可以调整部署 workflow 的默认行为。',
      '按需在 preview/production 对应 Worker 的 Settings > Variables 中配置。',
      [
        configItem(
          'GITHUB_REF',
          Boolean(env.GITHUB_REF?.trim()),
          'Cloudflare Worker 变量',
          '文本',
          '可选。指定触发项目部署 workflow 的分支或 tag；未设置时默认 master。',
        ),
      ],
      true,
    ),
  ];
  const requiredItems = groups.flatMap((group) =>
    group.optional ? [] : group.items.filter((item) => item.configured !== null),
  );
  const configured = requiredItems.filter((item) => item.configured === true).length;

  return {
    configured,
    total: requiredItems.length,
    allConfigured: configured === requiredItems.length,
    groups,
    adminHost: Boolean(env.ADMIN_HOST?.trim()),
    accessConfigured: Boolean(env.ACCESS_TEAM_DOMAIN?.trim() && env.ACCESS_AUD?.trim()),
    dbConfigured: Boolean(env.DB),
    githubDispatchConfigured: Boolean(
      (env.GITHUB_REPOSITORY?.trim() || (env.GITHUB_OWNER?.trim() && env.GITHUB_REPO?.trim())) &&
        env.GITHUB_DISPATCH_TOKEN?.trim(),
    ),
    deploymentCallbackConfigured: Boolean(env.DEPLOY_CALLBACK_TOKEN?.trim()),
    cloudflareReadConfigured: Boolean(env.CF_READ_TOKEN?.trim()),
    cloudflareManageConfigured: Boolean(env.CF_MANAGE_TOKEN?.trim()),
  };
}

type ConfigItem = {
  name: string;
  configured: boolean | null;
  location: string;
  type: string;
  reason: string;
};

function configGroup(
  id: string,
  title: string,
  description: string,
  configureAt: string,
  items: ConfigItem[],
  optional = false,
) {
  return {
    id,
    title,
    description,
    configureAt,
    items,
    optional,
  };
}

function configItem(name: string, configured: boolean | null, location: string, type: string, reason: string): ConfigItem {
  return {
    name,
    configured,
    location,
    type,
    reason,
  };
}

function requireProject(projectId: string | undefined): ProjectDefinition {
  const normalized = projectId?.trim();
  const project = PROJECTS.find((item) => item.id === normalized);
  if (!project) {
    throw new Error(`Project ${normalized || ''} is not defined in projects/*/project.json.`);
  }
  return project;
}

function mergeProjects(
  settings: ProjectSettingsRow[],
  runtimeStates: ProjectRuntimeStateRow[],
  deployments: DeploymentRow[],
) {
  const settingsByProject = new Map(settings.map((item) => [item.project_id, item]));
  const statesByProject = new Map(runtimeStates.map((item) => [item.project_id, item]));
  const latestDeploymentByProject = new Map<string, DeploymentRow>();
  for (const deployment of deployments) {
    if (!latestDeploymentByProject.has(deployment.project_id)) {
      latestDeploymentByProject.set(deployment.project_id, deployment);
    }
  }

  return PROJECTS.map((project) =>
    mergeProject(
      project,
      settingsByProject.get(project.id),
      statesByProject.get(project.id),
      latestDeploymentByProject.get(project.id),
    ),
  );
}

function mergeProject(
  project: ProjectDefinition,
  settings: ProjectSettingsRow | null | undefined,
  runtimeState?: ProjectRuntimeStateRow | null,
  latestDeployment?: DeploymentRow | null,
) {
  return {
    ...project,
    enabled: settings?.enabled === 1,
    accessEnabled: settings?.access_enabled === 1,
    runtimeStatus: runtimeState?.status ?? settings?.runtime_status ?? 'unknown',
    lastStatusCheckedAt: runtimeState?.checked_at ?? settings?.last_status_checked_at ?? '',
    accountId: settings?.account_id ?? '',
    zoneId: settings?.zone_id ?? '',
    zoneName: settings?.zone_name ?? '',
    hostnamePrefix: settings?.hostname_prefix ?? '',
    hostname: settings?.hostname ?? '',
    settingsUpdatedAt: settings?.updated_at ?? '',
    runtimeState: runtimeState ?? null,
    latestDeployment: latestDeployment ?? null,
  };
}

async function requireProjectSettings(env: Env, projectId: string): Promise<ProjectSettingsRow> {
  const settings = await getProjectSettings(env, projectId);
  if (!settings) {
    throw new Error('Project settings are required before this operation.');
  }
  return settings;
}

async function syncDeploymentStatus(env: Env, deploymentId: string): Promise<DeploymentRow> {
  const deployment = await getDeployment(env, deploymentId);
  if (!deployment) {
    throw new Error('Deployment was not found.');
  }

  let runId = deployment.github_run_id;
  let runUrl = deployment.github_run_url;
  if (!runId) {
    const discovered = await findWorkflowRunForDeployment(env, deployment.id);
    if (discovered) {
      runId = discovered.id;
      runUrl = discovered.htmlUrl;
    }
  }

  if (!runId) {
    return setDeploymentRunInfo(env, deployment.id, {
      status: deployment.status === 'queued' ? 'queued' : deployment.status,
      message: `${deployment.message || 'GitHub Actions run has not been discovered yet.'}`,
    });
  }

  const run = await getWorkflowRun(env, runId);
  return setDeploymentRunInfo(env, deployment.id, {
    githubRunId: run.id,
    githubRunUrl: run.htmlUrl || runUrl,
    status: run.status,
    message: run.message,
  });
}

async function syncPendingDeployments(env: Env, deployments: DeploymentRow[]): Promise<DeploymentRow[]> {
  const synchronized: DeploymentRow[] = [];
  for (const deployment of deployments) {
    if (deployment.status === 'queued' || deployment.status === 'running') {
      try {
        synchronized.push(await syncDeploymentStatus(env, deployment.id));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'GitHub status sync failed.';
        try {
          synchronized.push(
            await setDeploymentRunInfo(env, deployment.id, {
              status: deployment.status,
              message: `${deployment.message ? `${deployment.message} ` : ''}GitHub status sync failed: ${message}`,
            }),
          );
        } catch {
          synchronized.push({
            ...deployment,
            message: `${deployment.message ? `${deployment.message} ` : ''}GitHub status sync failed: ${message}`,
          });
        }
      }
    } else {
      synchronized.push(deployment);
    }
  }
  return synchronized;
}

async function handleDeploymentCallback(request: Request, env: Env, deploymentId: string): Promise<DeploymentRow> {
  const expectedToken = env.DEPLOY_CALLBACK_TOKEN?.trim();
  if (!expectedToken) {
    throw new Error('DEPLOY_CALLBACK_TOKEN is not configured.');
  }

  const authorization = request.headers.get('Authorization') ?? '';
  const token = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!token || !constantTimeEqual(token, expectedToken)) {
    throw new Error('Invalid deployment callback token.');
  }

  const input = (await request.json()) as {
    status?: DeploymentRow['status'];
    message?: string;
    githubRunId?: string | number;
    githubRunUrl?: string;
  };
  if (input.status !== 'succeeded' && input.status !== 'failed') {
    throw new Error('Deployment callback status must be succeeded or failed.');
  }

  const deployment = await getDeployment(env, deploymentId);
  if (!deployment) {
    throw new Error('Deployment was not found.');
  }

  return setDeploymentRunInfo(env, deployment.id, {
    githubRunId: input.githubRunId,
    githubRunUrl: input.githubRunUrl,
    status: input.status,
    message: input.message || `Workflow reported ${input.status}.`,
  });
}

function constantTimeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  const length = Math.max(leftBytes.length, rightBytes.length);
  let diff = leftBytes.length ^ rightBytes.length;
  for (let index = 0; index < length; index += 1) {
    diff |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0);
  }
  return diff === 0;
}

async function listCloudflareAccounts(env: Env): Promise<Array<{ id: string; name: string }>> {
  const token = env.CF_READ_TOKEN?.trim();
  if (!token) {
    throw new Error('CF_READ_TOKEN is not configured.');
  }

  const data = await cloudflareApi<Array<{ id: string; name: string }>>(token, '/accounts?per_page=100');
  return data.map((account) => ({ id: account.id, name: account.name }));
}

async function listCloudflareZones(
  env: Env,
  accountId: string | null,
): Promise<Array<{ id: string; name: string }>> {
  const token = env.CF_READ_TOKEN?.trim();
  if (!token) {
    throw new Error('CF_READ_TOKEN is not configured.');
  }

  const query = accountId ? `?per_page=100&account.id=${encodeURIComponent(accountId)}` : '?per_page=100';
  const data = await cloudflareApi<Array<{ id: string; name: string }>>(token, `/zones${query}`);
  return data.map((zone) => ({ id: zone.id, name: zone.name }));
}

async function cloudflareApi<T>(token: string, path: string): Promise<T> {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
  const data = (await response.json()) as CloudflareListResponse<unknown>;
  if (!response.ok || !data.success) {
    const message = data.errors?.map((error) => error.message).join('; ') || response.statusText;
    throw new Error(`Cloudflare API failed: ${message}`);
  }
  return data.result as T;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function html(markup: string, status = 200): Response {
  return new Response(markup, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function serveAsset(request: Request, env: Env): Promise<Response> {
  if (!env.ASSETS) {
    return html(
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Admin UI 未构建</title></head><body><main style="font-family: sans-serif; max-width: 720px; margin: 48px auto; line-height: 1.7;"><h1>Admin UI 未构建</h1><p>请先运行 <code>npm run build:admin</code>，再启动或部署 Worker。</p></main></body></html>',
      503,
    );
  }

  const response = await env.ASSETS.fetch(request);
  if (response.status !== 404) {
    return response;
  }

  const url = new URL(request.url);
  url.pathname = '/';
  url.search = '';
  return env.ASSETS.fetch(new Request(url, request));
}
