# cfworker-scripts

> [!IMPORTANT]
> **项目已于 2026-08-09 归档。** 此仓库不再维护或部署，原 preview Worker、自定义域名绑定、Access 应用和 D1 数据库均已移除。现有源码和文档仅作为历史设计与实现记录保留，本文其余部署说明不应视为当前可用的操作指南。

这个仓库默认部署一个 Cloudflare Worker 管理后台。第一阶段定位是 local 单仓库多项目管理后台：项目代码、项目元信息和统一部署 workflow 都在本仓库内，后台负责选择项目、保存目标域名、触发真实 GitHub Actions 部署、查看状态，并控制业务启停、线上入口启停和项目级 Cloudflare Access。

直接使用 GitHub Actions 页面只能触发 workflow，不能集中保存项目目标、展示 Cloudflare runtime/Access 状态，也不能提供可恢复的入口停止和项目级 Access 开关。这个后台补齐的是这些运行期管理能力。

管理后台不内置密码登录，只接受 Cloudflare Access 保护后的请求。没有有效 Access JWT，或访问域名不是 `ADMIN_HOST` 时，页面只显示配置提示，所有 `/api/*` 返回 `403`。

部署脚本会创建/更新仓库托管的 Cloudflare Access application，使用 One-time PIN 登录，并只允许 `ACCESS_ADMIN_EMAILS` 中的邮箱访问。不要把 Access policy 改成 `Everyone`。

## 目录结构

```text
src/                     # 管理后台 Worker API、Access 鉴权和兜底配置页
admin/                   # React + Vite + Tailwind 管理后台前端
dist/admin/              # admin 前端构建产物，部署前生成，不手改
projects/                # 每个项目一个目录，目录内放 project.json
scripts/                 # 项目清单生成脚本
migrations/              # D1 migrations
.github/workflows/
  deploy-admin.yml       # 部署管理后台
  deploy-project.yml     # 第一阶段 local Worker 项目部署 workflow
```

## 线上环境

推荐使用两套真实 Worker 环境：

```text
preview     cfworker-scripts-admin-preview  通过 CLI 执行 npm run deploy:preview
production  cfworker-scripts-admin          GitHub Actions 自动部署
```

两套环境的 Access application 和管理后台校验变量由部署脚本自动配置。其他 Worker Variables、Secrets 仍在 Cloudflare Dashboard 里分别配置。仓库启用了 `keep_vars = true`，部署不会清空 Dashboard 中维护的变量。

管理后台必须部署到受 Cloudflare Access 保护的自定义域名。`workers.dev` 已在 `wrangler.toml` 中关闭，不作为管理后台入口。

远程 D1 迁移需要在 `wrangler.toml` 中配置对应环境的 `database_id`。preview 已绑定 `cfworker-scripts-admin-preview-db`；production 首次部署前需要创建 production D1，并把 `database_name` 和 `database_id` 写到 `[env.production]` 的 `DB` binding。

## 必要配置

GitHub Actions 配置：

```text
CLOUDFLARE_API_TOKEN      Actions Secret
CLOUDFLARE_ACCOUNT_ID     Actions Variable 或 Secret
PRODUCTION_CUSTOM_DOMAIN  Actions Variable，例如 admin.example.com
ACCESS_ADMIN_EMAILS       Actions Variable 或 Secret，逗号分隔的管理员邮箱白名单
```

`CLOUDFLARE_API_TOKEN` 用于部署管理后台、迁移 D1、绑定自定义域名，并配置 Cloudflare Access。中文界面的最小权限建议是：账户级 `Workers 脚本 / 编辑`、`D1 / 编辑`、`访问：应用和策略 / 编辑`、`访问：身份提供商 / 编辑`、`访问：组织 / 读取`，以及管理域名所属区域的 `Workers 路由 / 编辑`。英文界面对照是 `Workers Scripts Edit`、`D1 Edit`、`Access: Apps and Policies Edit`、`Access: Identity Providers Edit`、`Access: Organizations Read`、`Workers Routes Edit`。如果 Cloudflare 界面显示旧的合并权限名，可以用 `访问：组织、身份提供商和组`（`Access: Organizations, Identity Providers, and Groups`）替代 `访问：身份提供商` 和 `访问：组织` 两项。更详细的创建步骤见 [README.cli.md](./README.cli.md)。`deploy-admin.yml` 会先检查这些值，缺少时直接失败，不会部署出没有自定义域名入口或 Access 保护的管理后台。

部署脚本会自动注入这些 Worker 运行时校验变量：

```text
ADMIN_HOST                文本变量，例如 admin.example.com
ACCESS_TEAM_DOMAIN        文本变量，例如 your-team.cloudflareaccess.com
ACCESS_AUD                文本变量，Access 应用的 Audience Tag
```

其他 Worker 运行时配置，preview 和 production 都要分别配置：

```text
GITHUB_REPOSITORY         文本变量，当前仓库，例如 qqqasdwx/cfworker-scripts
GITHUB_OWNER              文本变量，可选；未设置 GITHUB_REPOSITORY 时使用
GITHUB_REPO               文本变量，可选；未设置 GITHUB_REPOSITORY 时使用
GITHUB_WORKFLOW_FILE      文本变量，可选，默认 deploy-project.yml
GITHUB_REF                文本变量，可选，默认 master
CF_READ_TOKEN             Secret，用于读取 Cloudflare accounts/zones
CF_MANAGE_TOKEN           Secret，用于项目状态刷新、route 启停和项目级 Access
GITHUB_DISPATCH_TOKEN     Secret，用于触发 GitHub workflow_dispatch
DEPLOY_CALLBACK_TOKEN     Secret，deploy-project.yml 回写部署结果时使用
```

第一阶段固定触发本仓库的 `.github/workflows/deploy-project.yml`。多仓库和外部仓库接入暂缓到第二阶段。

`DEPLOY_CALLBACK_TOKEN` 需要在两个地方配置为相同值：preview/production Worker Secret，以及 GitHub Actions Secret。workflow 完成后会调用管理后台 `/api/deployments/<id>/callback` 写回 `succeeded` 或 `failed`；callback 失败不会改变 GitHub Actions 本身的成功/失败结论，后台仍会用 GitHub run 查询作为兜底同步机制。

`CF_READ_TOKEN` 是项目配置下拉框使用的 Cloudflare 只读 token。创建位置是 `Cloudflare Dashboard -> 我的个人资料 -> API 令牌 -> 创建令牌 -> 自定义令牌`，最小权限是中文界面 `账户 / 账户设置 / 读取` 和 `区域 / 区域（Zone） / 读取`，英文对照是 `Account / Account Settings / Read` 和 `Zone / Zone / Read`。账户资源选择当前管理后台所在账号；区域资源选择需要显示在下拉框里的 Zone。它不需要 `编辑`、`DNS 写入`、`Workers` 或 `D1` 权限，也不要复用部署用的 `CLOUDFLARE_API_TOKEN`。

`CF_MANAGE_TOKEN` 用于项目运行状态刷新、删除/恢复 Worker route、创建/删除项目级 Access application。建议单独创建，最小权限覆盖需要管理的账号和 Zone：账户级 `Workers 脚本 / 读取`、`访问：应用和策略 / 编辑`、`访问：身份提供商 / 编辑`，区域级 `Workers 路由 / 编辑`。如果只想调下拉框，可以先不配置它。

`ADMIN_HOST` 必须等于当前环境实际发布的管理域名：preview 对应 `.env.deploy` 中的 `PREVIEW_CUSTOM_DOMAIN`，production 对应 GitHub Actions Variable `PRODUCTION_CUSTOM_DOMAIN`。部署脚本会从 Cloudflare Zero Trust organization 读取 `ACCESS_TEAM_DOMAIN`，并从 Access application 返回值读取 `ACCESS_AUD`。

配置位置：

```text
Cloudflare Dashboard
-> Workers & Pages
-> cfworker-scripts-admin-preview 或 cfworker-scripts-admin
-> Settings
-> Variables and Secrets / Bindings
```

## Cloudflare Access

部署脚本会在 Cloudflare Zero Trust 中分别为 preview 和 production 管理域名创建/更新 Self-hosted application，例如：

```text
admin-preview.example.com
admin.example.com
```

Access application 使用 One-time PIN 身份提供者，并创建 allow policy，只包含 `ACCESS_ADMIN_EMAILS` 中列出的邮箱。用户登录时必须能收到对应邮箱的一次性验证码。如果目标 Access app 上存在其他手工 policy，部署会失败，避免意外扩大访问范围。

部署脚本会把 Access cookie 配成 `SameSite=Lax`。不要改成 `Strict`，否则浏览器从 Cloudflare Access 登录页跳回管理域名时可能因为不带会话 cookie 进入重定向循环。

Worker 仍会校验 `ADMIN_HOST`、Access JWT issuer 和 Access JWT audience；即使 Access 或域名入口配置错误，也会 fail closed。不要手动把 Access policy 改成 `Everyone` 或只限制登录方式为 One-time PIN。

这是本仓库提供的默认保护策略。Fork 后如果你选择手工改 Access IdP、policy、域名入口，或关闭 Access，就等于接管这部分安全责任；后续再次运行部署脚本可能覆盖仓库托管的 app 设置，或因检测到手工 policy 而失败。

## 项目元信息

项目名称、简介、来源目录、构建方式、部署运行时和默认 Worker 名称都来自项目目录里的 `project.json`，不在管理页面里维护。旧项目没有 `source`、`build`、`deploy` 时仍按 local Worker 默认读取。

示例：

```json
{
  "id": "portal",
  "name": "工具箱首页",
  "description": "公开工具入口页面，第一阶段作为 local Worker 端到端部署样例。",
  "type": "worker",
  "targetName": "tools-portal",
  "source": {
    "type": "local",
    "directory": "projects/portal"
  },
  "build": {
    "command": "",
    "output": ""
  },
  "deploy": {
    "runtime": "worker",
    "entrypoint": "src/index.ts"
  }
}
```

第一阶段只实际部署 `deploy.runtime=worker`。不支持的 runtime 会在后台部署按钮和 GitHub workflow 中给出明确错误。

管理页面只维护运行时配置：

```text
enabled
account_id
zone_id
zone_name
hostname_prefix
hostname
deployment history
runtime status
project access status
```

域名按“前缀 + Zone”配置。如果 Zone 是 `a.com`，输入前缀 `b`，最终域名就是 `b.a.com`。

线上入口停止策略是删除 `hostname/*` Worker route，并把 route pattern 保存在 D1。恢复入口会重新创建 route，不删除 Worker script。

项目级 Access 与管理后台 Access 分开管理。第一阶段的标记规则：

```text
Access application name: cfworker-scripts-project-<project_id>
Access policy name:      Allow cfworker project <project_id>
Identity provider name:  cfworker-scripts OTP
D1 runtime state:        project_runtime_states.access_app_id
```

关闭项目 Access 时只删除名称符合 `cfworker-scripts-project-<project_id>` 的应用；如果同 hostname 已存在其他 Access application，后台会拒绝覆盖或删除。

部署 workflow 不接收任何 Cloudflare Access 凭证，也不会通过 `workflow_dispatch.inputs` 修改 Access。项目级 Access 只能通过后台里的显式 Access 开关创建或删除。

## 本地开发

更细的本地配置说明见 [README.dev.md](./README.dev.md)。
如果需要测试 Cloudflare Access、远程 D1 或 Dashboard 变量，请看 [CLI 部署说明](./README.cli.md)。
常见失败处理见 [第一阶段故障排查](./docs/troubleshooting.md)。

安装依赖：

```bash
npm install
```

复制本地变量示例：

```bash
cp .dev.vars.example .dev.vars
```

`.dev.vars` 已被 `.gitignore` 忽略，不要提交真实 secret。示例中的 `DEV_ALLOW_LOCAL_ACCESS=true` 只在本地 `localhost`、`127.0.0.1`、`[::1]` 请求下绕过 Cloudflare Access，方便调 UI 和 API；线上不要配置这个变量。

初始化本地 D1：

```bash
npm run db:migrate:local
npm run db:seed:local
```

启动本地 Worker：

```bash
npm run dev
```

本地 `wrangler dev` 只用于快速调试，不等价于 Cloudflare Access 的真实线上链路。Access 应使用 preview Worker 验证。

## 常用命令

```bash
npm run build:admin
npm run generate:projects
npm run check:phase1-preview-env
npm run configure:preview-runtime
npm run verify:phase1
npm run typecheck
npm run dev
npm run deploy:preview
npm run deploy:production
```

`npm run verify:phase1` 是第一阶段离线不变量检查，覆盖项目配置、manifest、migration、API 路由、部署 workflow、Cloudflare 管理模块、后台操作入口和文档一致性。

`npm run check:phase1-preview-env` 只检查 `.env.deploy` 和当前 shell 中第一阶段 preview/e2e 所需变量是否存在且格式合理，不调用 Cloudflare 或 GitHub，也不会输出 secret 值。

`npm run configure:preview-runtime` 会把第一阶段项目部署所需的 runtime 配置写入 preview Worker secrets，会修改真实 Cloudflare Worker 配置，执行前先确认目标环境。

`npm run dev`、`npm run deploy:preview`、`npm run deploy:production`、`npm run typecheck` 都会自动先生成项目清单并构建 admin 前端。

## 管理后台前端

管理后台前端位于 `admin/`，使用 React、Vite、Tailwind CSS 和 shadcn/ui 风格的本地组件。Worker 通过 `ASSETS` binding 服务 `dist/admin`，所有请求仍先经过 Worker，因此 Cloudflare Access 鉴权、`/api/*` 路由和未授权兜底提示仍由 `src/index.ts` 控制。

前端构建产物在 `dist/admin/`，不要手工修改。需要改 UI 时编辑 `admin/src/`，然后运行：

```bash
npm run build:admin
npm run typecheck
```
