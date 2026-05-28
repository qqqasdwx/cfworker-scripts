# cfworker-scripts

这个仓库默认部署一个 Cloudflare Worker 管理后台。公开工具箱首页和其他工具都放在 `projects/` 目录下，作为独立项目由管理后台触发 GitHub Actions 可选部署。

管理后台不内置密码登录，只接受 Cloudflare Access 保护后的请求。没有有效 Access JWT，或访问域名不是 `ADMIN_HOST` 时，页面只显示配置提示，所有 `/api/*` 返回 `403`。

用户授权完全交给 Cloudflare Access policy，本项目不再维护额外邮箱白名单。不要把 Access policy 开放给任意邮箱。

## 目录结构

```text
src/                     # 管理后台 Worker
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

两套环境的 Access、Worker Variables、Secrets 都在 Cloudflare Dashboard 里分别配置。仓库启用了 `keep_vars = true`，部署不会清空 Dashboard 中维护的变量。

管理后台必须部署到受 Cloudflare Access 保护的自定义域名。`workers.dev` 已在 `wrangler.toml` 中关闭，不作为管理后台入口。

远程 D1 迁移需要在 `wrangler.toml` 中配置对应环境的 `database_id`。preview 已绑定 `cfworker-scripts-admin-preview-db`；production 首次部署前需要创建 production D1，并把 `database_name` 和 `database_id` 写到 `[env.production]` 的 `DB` binding。

## 必要配置

GitHub Actions 配置：

```text
CLOUDFLARE_API_TOKEN      Actions Secret
CLOUDFLARE_ACCOUNT_ID     Actions Variable 或 Secret
PRODUCTION_CUSTOM_DOMAIN  Actions Variable，例如 admin.example.com
```

`CLOUDFLARE_API_TOKEN` 用于部署管理后台、迁移 D1、绑定自定义域名。最小权限建议包含 Account 级 `Workers Scripts Edit`、`D1 Edit`，以及管理域名所属 Zone 的 `Workers Routes Edit`。`deploy-admin.yml` 会先检查这些值，缺少时直接失败，不会部署出没有自定义域名入口的管理后台。

Cloudflare Worker 运行时配置，preview 和 production 都要分别配置：

```text
ADMIN_HOST                文本变量，例如 admin.example.com
ACCESS_TEAM_DOMAIN        文本变量，例如 your-team.cloudflareaccess.com
ACCESS_AUD                文本变量，Access 应用的 Audience Tag
GITHUB_OWNER              文本变量，GitHub owner 或组织名
GITHUB_REPO               文本变量，本仓库名
GITHUB_WORKFLOW_FILE      文本变量，通常是 deploy-project.yml
GITHUB_REF                文本变量，可选，默认 master
CF_READ_TOKEN             Secret，用于读取 Cloudflare accounts/zones
GITHUB_DISPATCH_TOKEN     Secret，用于触发 GitHub workflow_dispatch
```

`ADMIN_HOST` 必须等于当前环境实际发布的管理域名：preview 对应 `.env.deploy` 中的 `PREVIEW_CUSTOM_DOMAIN`，production 对应 GitHub Actions Variable `PRODUCTION_CUSTOM_DOMAIN`。

配置位置：

```text
Cloudflare Dashboard
-> Workers & Pages
-> cfworker-scripts-admin-preview 或 cfworker-scripts-admin
-> Settings
-> Variables and Secrets / Bindings
```

## Cloudflare Access

在 Cloudflare Zero Trust 中分别为 preview 和 production 管理域名创建 Self-hosted application，例如：

```text
admin-preview.example.com/*
admin.example.com/*
```

`ADMIN_HOST` 必须配置成对应管理域名。管理后台会拒绝从 `workers.dev` 或其他未受 Access 保护的域名访问。

本项目不会再检查额外邮箱白名单。请在 Cloudflare Access policy 里限制到具体用户、群组或可信邮箱域，不要允许任意邮箱登录管理后台。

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
npm run generate:projects
npm run typecheck
npm run dev
npm run deploy:preview
npm run deploy:production
```

`npm run dev`、`npm run deploy:preview`、`npm run deploy:production`、`npm run typecheck` 都会自动先生成项目清单。
