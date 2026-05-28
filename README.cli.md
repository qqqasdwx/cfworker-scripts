# CLI 部署说明

这份文档说明如何通过本地命令把 `preview` Worker 部署到 Cloudflare。它是线上真实环境，适合测试 Cloudflare Access、远程 D1 和 Dashboard 变量，不是本地模拟，也不需要 GitHub Actions。

## 需要的环境变量

本地执行部署命令时，需要先提供：

```bash
CLOUDFLARE_API_TOKEN=...
CLOUDFLARE_ACCOUNT_ID=...
PREVIEW_CUSTOM_DOMAIN=...
```

`CLOUDFLARE_API_TOKEN` 的最小权限建议是：

- Account: `Workers Scripts Edit`
- Account: `D1 Edit`
- Zone: `Workers Routes Edit`，限制到 `PREVIEW_CUSTOM_DOMAIN` 所属 Zone

`CLOUDFLARE_ACCOUNT_ID` 需要指向要部署的 Cloudflare 账号。可以使用 `.env.deploy` 文件，也可以直接在 shell 里导出，或临时写在命令前。

`PREVIEW_CUSTOM_DOMAIN` 是这次 CLI 部署要绑定的 preview 自定义域名，只写 hostname，例如 `admin-preview.example.com`。它不是 Cloudflare Worker Variables，不需要提前创建 Worker；部署脚本会通过 `wrangler deploy --domain` 创建/更新 Worker 并发布到这个自定义域名，不使用 `workers.dev`。

## 方式一：使用 env 文件

复制示例文件：

```bash
cp .env.deploy.example .env.deploy
chmod 600 .env.deploy
```

编辑 `.env.deploy`，填入：

```bash
CLOUDFLARE_API_TOKEN=...
CLOUDFLARE_ACCOUNT_ID=...
PREVIEW_CUSTOM_DOMAIN=admin-preview.example.com
```

加载 env 文件并部署：

```bash
set -a
source .env.deploy
set +a
npm run deploy:preview
```

`.env.deploy` 已加入 `.gitignore`，不要提交真实 token。

部署完成后，在 Cloudflare Dashboard 里配置 Worker 变量 `ADMIN_HOST` 时，应填和 `PREVIEW_CUSTOM_DOMAIN` 相同的 hostname。

Access、`CF_READ_TOKEN`、GitHub token 等其他 Worker 运行时配置不放在 `.env.deploy`。部署后到 Cloudflare Dashboard 的对应 Worker 环境里配置，或确认后用 Wrangler 命令写入。

## 方式二：命令前临时传变量

不想创建 env 文件时，可以保留原来的写法：

```bash
CLOUDFLARE_API_TOKEN=... \
CLOUDFLARE_ACCOUNT_ID=... \
PREVIEW_CUSTOM_DOMAIN=admin-preview.example.com \
npm run deploy:preview
```

## 部署过程

以上两种方式最终都会执行同一个部署脚本。这个命令会：

1. 生成项目清单
2. 远程迁移 D1
3. 创建/更新 `cfworker-scripts-admin-preview`，并发布到 `PREVIEW_CUSTOM_DOMAIN`

`preview` 是真实线上 Worker，适合验证 Cloudflare Access、Worker Variables、Secrets 和远程 D1 行为。

## 需要的 Cloudflare Dashboard 配置

部署后，还要到 `cfworker-scripts-admin-preview` 对应的 Cloudflare Dashboard 里配置运行时变量和 Secrets。

如果是测试管理页本身，至少要有：

- `ADMIN_HOST`
- `ACCESS_TEAM_DOMAIN`
- `ACCESS_AUD`

`ADMIN_HOST` 必须等于 `.env.deploy` 里的 `PREVIEW_CUSTOM_DOMAIN`。

用户授权由 Cloudflare Access policy 控制。本项目不维护额外邮箱白名单，请在 Access policy 中限制到具体用户、群组或可信邮箱域。

如果是测试项目配置里的账号和 Zone 下拉框，再加：

- `CF_READ_TOKEN`

`CF_READ_TOKEN` 只读账号和 Zone，最小权限是 `Account Settings Read` 和 `Zone Read`。具体说明见 [README.dev.md](./README.dev.md)。

## 和生产的区别

- `CLI 部署` 负责 preview
- `GitHub Actions 部署` 负责 production

两者都是 Cloudflare 上的真实环境，只是触发方式不同。
