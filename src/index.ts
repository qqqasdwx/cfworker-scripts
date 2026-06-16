import { authenticateAdmin } from './access';
import {
  createDeployment,
  getProjectSettings,
  listDeployments,
  listProjectSettings,
  setDeploymentStatus,
  upsertProjectSettings,
  type DeploymentInput,
  type ProjectSettingsInput,
} from './db';
import { PROJECTS } from './generated/projects';
import { dispatchProjectDeployment } from './github';
import { renderAccessSetup } from './html';
import type { CloudflareListResponse, Env, ProjectDefinition, ProjectSettingsRow } from './types';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204 });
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
        return json({
          user: auth.user,
          setup: setupStatus(env),
          projects: mergeProjects(settings),
          deployments: await listDeployments(env),
        });
      }

      if (request.method === 'GET' && url.pathname === '/api/projects') {
        const settings = await listProjectSettings(env);
        return json({ projects: mergeProjects(settings) });
      }

      if (request.method === 'POST' && url.pathname === '/api/project-settings') {
        const input = (await request.json()) as ProjectSettingsInput;
        const project = requireProject(input.projectId);
        const settings = await upsertProjectSettings(env, input);
        return json({ project: mergeProject(project, settings) });
      }

      if (request.method === 'GET' && url.pathname === '/api/deployments') {
        return json({ deployments: await listDeployments(env) });
      }

      if (request.method === 'POST' && url.pathname === '/api/deployments') {
        const input = (await request.json()) as DeploymentInput;
        const project = requireProject(input.projectId);
        const previousSettings = await getProjectSettings(env, project.id);
        const enabled = input.enabled ?? previousSettings?.enabled === 1;

        if (!enabled) {
          throw new Error('Project is disabled.');
        }

        const settings = await upsertProjectSettings(env, {
          projectId: project.id,
          enabled,
          accountId: input.accountId ?? previousSettings?.account_id ?? '',
          zoneId: input.zoneId ?? previousSettings?.zone_id ?? '',
          zoneName: input.zoneName ?? previousSettings?.zone_name ?? '',
          hostnamePrefix: input.hostnamePrefix ?? previousSettings?.hostname_prefix ?? '',
          hostname: input.hostname ?? previousSettings?.hostname ?? '',
        });
        const deployment = await createDeployment(
          env,
          {
            projectId: project.id,
            accountId: settings.account_id,
            zoneId: settings.zone_id,
            zoneName: settings.zone_name,
            hostname: settings.hostname,
          },
          auth.user.email,
          project.targetName,
        );
        const dispatch = await dispatchProjectDeployment(env, project, deployment);
        const updated = await setDeploymentStatus(
          env,
          deployment.id,
          dispatch.ok ? 'queued' : dispatch.configured ? 'failed' : 'blocked',
          dispatch.message,
        );

        return json({ deployment: updated, dispatch }, dispatch.ok ? 202 : 200);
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
      'Cloudflare 账号与 Zone 读取',
      '让项目配置弹窗能列出 Cloudflare 账号和 Zone，避免手填账号 ID 与 zone ID。',
      '去 Cloudflare API Tokens 创建只读 token，然后分别在 preview/production Worker 的 Secrets 中配置 CF_READ_TOKEN。',
      [
        configItem(
          'CF_READ_TOKEN',
          Boolean(env.CF_READ_TOKEN?.trim()),
          'Cloudflare Worker 变量',
          '密钥',
          '只读调用 Cloudflare API，列出账号和 zone，应配置为 Secret。',
        ),
      ],
    ),
    configGroup(
      'project-dispatch',
      '项目部署触发',
      '管理后台点击部署时，用 GitHub workflow_dispatch 触发项目部署 workflow。',
      '仓库信息分别放在 preview/production Worker 的文本变量中；GITHUB_DISPATCH_TOKEN 用对应 Worker Secret 保存，token 需要能触发本仓库 GitHub Actions。',
      [
        configItem(
          'GITHUB_OWNER',
          Boolean(env.GITHUB_OWNER?.trim()),
          'Cloudflare Worker 变量',
          '文本',
          '触发项目部署 workflow 时需要知道 GitHub owner 或组织名。',
        ),
        configItem(
          'GITHUB_REPO',
          Boolean(env.GITHUB_REPO?.trim()),
          'Cloudflare Worker 变量',
          '文本',
          '触发项目部署 workflow 时需要知道仓库名。',
        ),
        configItem(
          'GITHUB_WORKFLOW_FILE',
          Boolean(env.GITHUB_WORKFLOW_FILE?.trim()),
          'Cloudflare Worker 变量',
          '文本',
          '触发项目部署 workflow 的文件名，例如 deploy-project.yml。',
        ),
        configItem(
          'GITHUB_DISPATCH_TOKEN',
          Boolean(env.GITHUB_DISPATCH_TOKEN?.trim()),
          'Cloudflare Worker 变量',
          '密钥',
          '用于调用 GitHub workflow_dispatch API，应配置为 Secret，不能用明文变量。',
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
      env.GITHUB_OWNER?.trim() &&
        env.GITHUB_REPO?.trim() &&
        env.GITHUB_WORKFLOW_FILE?.trim() &&
        env.GITHUB_DISPATCH_TOKEN?.trim(),
    ),
    cloudflareReadConfigured: Boolean(env.CF_READ_TOKEN?.trim()),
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

function configItem(name: string, configured: boolean, location: string, type: string, reason: string): ConfigItem {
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

function mergeProjects(settings: ProjectSettingsRow[]) {
  const settingsByProject = new Map(settings.map((item) => [item.project_id, item]));
  return PROJECTS.map((project) => mergeProject(project, settingsByProject.get(project.id)));
}

function mergeProject(project: ProjectDefinition, settings: ProjectSettingsRow | null | undefined) {
  return {
    ...project,
    enabled: settings?.enabled === 1,
    accountId: settings?.account_id ?? '',
    zoneId: settings?.zone_id ?? '',
    zoneName: settings?.zone_name ?? '',
    hostnamePrefix: settings?.hostname_prefix ?? '',
    hostname: settings?.hostname ?? '',
    settingsUpdatedAt: settings?.updated_at ?? '',
  };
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
