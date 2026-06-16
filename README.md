# cfworker-scripts

这个仓库默认部署一个 Cloudflare Worker 管理后台。公开工具箱首页和其他工具都放在 `projects/` 目录下，作为独立项目由管理后台触发 GitHub Actions 可选部署。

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
  deploy-project.yml     # 项目部署 workflow 模板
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
GITHUB_OWNER              文本变量，GitHub owner 或组织名
GITHUB_REPO               文本变量，本仓库名
GITHUB_WORKFLOW_FILE      文本变量，通常是 deploy-project.yml
GITHUB_REF                文本变量，可选，默认 master
CF_READ_TOKEN             Secret，用于读取 Cloudflare accounts/zones
GITHUB_DISPATCH_TOKEN     Secret，用于触发 GitHub workflow_dispatch
```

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

项目名称、简介、目录、类型、默认 Worker/Pages 名称都来自项目目录里的 `project.json`，不在管理页面里维护。

示例：

```json
{
  "id": "portal",
  "name": "工具箱首页",
  "description": "公开工具入口页面，后续作为普通项目可选部署。",
  "type": "portal",
  "targetName": "tools-portal"
}
```

管理页面只维护运行时配置：

```text
enabled
account_id
zone_id
zone_name
hostname_prefix
hostname
deployment history
```

域名按“前缀 + Zone”配置。如果 Zone 是 `a.com`，输入前缀 `b`，最终域名就是 `b.a.com`。

## 本地开发

更细的本地配置说明见 [README.dev.md](./README.dev.md)。
如果需要测试 Cloudflare Access、远程 D1 或 Dashboard 变量，请看 [CLI 部署说明](./README.cli.md)。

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
npm run typecheck
npm run dev
npm run deploy:preview
npm run deploy:production
```

`npm run dev`、`npm run deploy:preview`、`npm run deploy:production`、`npm run typecheck` 都会自动先生成项目清单并构建 admin 前端。

## 管理后台前端

管理后台前端位于 `admin/`，使用 React、Vite、Tailwind CSS 和 shadcn/ui 风格的本地组件。Worker 通过 `ASSETS` binding 服务 `dist/admin`，所有请求仍先经过 Worker，因此 Cloudflare Access 鉴权、`/api/*` 路由和未授权兜底提示仍由 `src/index.ts` 控制。

前端构建产物在 `dist/admin/`，不要手工修改。需要改 UI 时编辑 `admin/src/`，然后运行：

```bash
npm run build:admin
npm run typecheck
```
