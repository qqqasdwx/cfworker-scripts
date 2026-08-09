#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checks = [];

check('portal project is the phase-1 local Worker sample', () => {
  const project = readJson('projects/portal/project.json');
  equal(project.id, 'portal');
  equal(project.type, 'worker');
  equal(project.targetName, 'tools-portal');
  equal(project.source?.type, 'local');
  equal(project.source?.directory, 'projects/portal');
  equal(project.deploy?.runtime, 'worker');
  equal(project.deploy?.entrypoint, 'src/index.ts');
  includes(read('projects/portal/src/index.ts'), 'export default');
});

check('project manifest generator preserves local source, build, and deploy fields', () => {
  const generator = read('scripts/generate-projects-manifest.mjs');
  includes(generator, "const sourceTypes = new Set(['local'])");
  includes(generator, "const deployRuntimes = new Set(['worker', 'pages', 'static'])");
  includes(generator, 'normalizeSource(config.source, directory)');
  includes(generator, 'normalizeBuild(config.build, directory)');
  includes(generator, 'normalizeDeploy(config.deploy, type, directory)');
  includes(generator, "return {\n      type: 'local',\n      directory,");
});

check('runtime and deployment D1 migrations are present', () => {
  const migration2 = read('migrations/0002_phase1_runtime_state.sql');
  includes(migration2, 'ALTER TABLE project_settings ADD COLUMN access_enabled');
  includes(migration2, 'ALTER TABLE project_settings ADD COLUMN runtime_status');
  includes(migration2, 'ALTER TABLE deployments ADD COLUMN github_run_id');
  includes(migration2, 'ALTER TABLE deployments ADD COLUMN github_run_url');
  includes(migration2, 'ALTER TABLE deployments ADD COLUMN completed_at');
  includes(migration2, 'CREATE TABLE IF NOT EXISTS project_runtime_states');

  const migration3 = read('migrations/0003_allow_running_deployments.sql');
  includes(migration3, "status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'blocked', 'failed', 'succeeded'))");
});

check('Worker API exposes phase-1 deployment, runtime, Access, and callback routes', () => {
  const index = read('src/index.ts');
  const callbackRoute = "POST' && url.pathname.match(/^\\/api\\/deployments\\/[^/]+\\/callback$/)";
  includes(index, callbackRoute);
  assert(
    index.indexOf(callbackRoute) < index.indexOf('const auth = await authenticateAdmin(request, env);'),
    'deployment callback must run before Access admin auth',
  );
  includes(index, "POST' && url.pathname === '/api/deployments'");
  includes(index, "POST' && url.pathname.match(/^\\/api\\/deployments\\/[^/]+\\/sync$/)");
  includes(index, "POST' && url.pathname.match(/^\\/api\\/projects\\/[^/]+\\/refresh$/)");
  includes(index, "POST' && url.pathname.match(/^\\/api\\/projects\\/[^/]+\\/enabled$/)");
  includes(index, "POST' && url.pathname.match(/^\\/api\\/projects\\/[^/]+\\/runtime\\/stop$/)");
  includes(index, "POST' && url.pathname.match(/^\\/api\\/projects\\/[^/]+\\/runtime\\/restore$/)");
  includes(index, "POST' && url.pathname.match(/^\\/api\\/projects\\/[^/]+\\/access$/)");
  includes(index, 'constantTimeEqual(token, expectedToken)');
  includes(index, "input.status !== 'succeeded' && input.status !== 'failed'");
});

check('GitHub dispatch is fixed to the current repository workflow and syncs run status', () => {
  const github = read('src/github.ts');
  includes(github, "env.GITHUB_WORKFLOW_FILE?.trim() || 'deploy-project.yml'");
  includes(github, 'GITHUB_REPOSITORY');
  includes(github, 'deployment_id: deployment.id');
  includes(github, 'project_directory: project.source.directory');
  includes(github, 'deploy_runtime: project.deploy.runtime');
  includes(github, 'deploy_entrypoint: project.deploy.entrypoint');
  includes(github, 'admin_api_base_url: getAdminApiBaseUrl(env)');
  includes(github, "run.status === 'in_progress'");
  includes(github, "run.conclusion === 'success' ? 'succeeded' : 'failed'");
});

check('Cloudflare runtime module manages Worker routes and project Access conservatively', () => {
  const cloudflare = read('src/cloudflare.ts');
  includes(cloudflare, 'readProjectRuntime');
  includes(cloudflare, 'stopProjectRoute');
  includes(cloudflare, 'restoreProjectRoute');
  includes(cloudflare, 'setProjectAccess');
  includes(cloudflare, "await cloudflare(token, 'DELETE', `/zones/${zoneId}/workers/routes/${route.id}`)");
  includes(cloudflare, "await cloudflare<WorkerRoute>(token, 'POST', `/zones/${zoneId}/workers/routes`");
  includes(cloudflare, 'CF_MANAGE_TOKEN is required for project status checks.');
  assert(!cloudflare.includes('return readToken;'), 'runtime status checks must not fall back to CF_READ_TOKEN');
  includes(cloudflare, 'refusing to delete it');
  includes(cloudflare, 'refusing to overwrite it');
  includes(cloudflare, 'cfworker-scripts-project-${projectId}');
  includes(cloudflare, 'Allow cfworker project ${projectId}');
  includes(cloudflare, 'ACCESS_ADMIN_EMAILS is required to enable project Access.');
});

check('deploy-project workflow performs real Worker deploy, route binding, and callback reporting', () => {
  const workflow = read('.github/workflows/deploy-project.yml');
  includes(workflow, 'run-name: Deploy ${{ inputs.project_id }} / ${{ inputs.deployment_id }}');
  includes(workflow, 'Phase 1 only supports deploy.runtime=worker');
  includes(workflow, 'npm ci');
  includes(workflow, 'npx wrangler deploy "${{ inputs.project_directory }}/${{ inputs.deploy_entrypoint }}"');
  includes(workflow, '--name "${{ inputs.worker_name }}"');
  includes(workflow, '/workers/routes?per_page=100');
  includes(workflow, 'refusing to overwrite it with');
  includes(workflow, 'Report deployment success');
  includes(workflow, 'Report deployment failure');
  includes(workflow, '/api/deployments/${deploymentId}/callback');
  includes(workflow, 'DEPLOY_CALLBACK_TOKEN: ${{ secrets.DEPLOY_CALLBACK_TOKEN }}');
  includes(workflow, 'continue-on-error: true');

  const bindSection = section(workflow, '      - name: Bind Worker route', '      - name: Report deployment success');
  assert(!bindSection.includes('DEPLOY_CALLBACK_TOKEN'), 'route binding must not require deployment callback token');
});

check('admin frontend exposes phase-1 project runtime and Access operations', () => {
  const api = read('admin/src/lib/api.ts');
  includes(api, 'createDeployment');
  includes(api, 'syncDeployment');
  includes(api, 'refreshProject');
  includes(api, 'setProjectEnabled');
  includes(api, 'stopProjectRuntime');
  includes(api, 'restoreProjectRuntime');
  includes(api, 'setProjectAccess');

  const app = read('admin/src/App.tsx');
  includes(app, 'window.confirm(`确认停止');
  includes(app, '来源目录');
  includes(app, '构建命令');
  includes(app, '部署运行时');
  includes(app, '这里显示真实 Cloudflare Access 状态');
  includes(app, '打开 GitHub run');
  includes(app, 'getDeploymentBlockedReason');
});

check('documentation describes phase-1 runtime, stop strategy, secrets, and troubleshooting', () => {
  const readme = read('README.md');
  includes(readme, '第一阶段定位是 local 单仓库多项目管理后台');
  includes(readme, '第一阶段只实际部署 `deploy.runtime=worker`');
  includes(readme, '线上入口停止策略是删除 `hostname/*` Worker route');
  includes(readme, 'npm run check:phase1-preview-env');
  includes(readme, 'npm run configure:preview-runtime');
  includes(readme, 'DEPLOY_CALLBACK_TOKEN');
  includes(readme, 'CF_MANAGE_TOKEN');
  includes(readme, 'cfworker-scripts-project-<project_id>');

  const troubleshooting = read('docs/troubleshooting.md');
  includes(troubleshooting, 'GitHub Actions 没有触发');
  includes(troubleshooting, 'Cloudflare 状态刷新失败');
  includes(troubleshooting, 'Bind Worker route');
  assert(!troubleshooting.includes('--route <target_hostname>/*'), 'troubleshooting must not document stale wrangler --route usage');
  includes(troubleshooting, '项目级 Access');
});

const failed = checks.filter((item) => !item.ok);
for (const item of checks) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'} ${item.name}${item.ok ? '' : `: ${item.error}`}`);
}

if (failed.length > 0) {
  process.exit(1);
}

console.log(`Verified ${checks.length} phase-1 invariant groups.`);

function check(name, fn) {
  try {
    fn();
    checks.push({ name, ok: true });
  } catch (error) {
    checks.push({ name, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), 'utf8');
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function includes(value, expected) {
  assert(value.includes(expected), `missing expected text: ${expected}`);
}

function equal(actual, expected) {
  assert(actual === expected, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function section(value, start, end) {
  const startIndex = value.indexOf(start);
  const endIndex = value.indexOf(end, startIndex + start.length);
  assert(startIndex >= 0, `missing section start: ${start}`);
  assert(endIndex >= 0, `missing section end: ${end}`);
  return value.slice(startIndex, endIndex);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
