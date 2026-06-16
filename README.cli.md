# CLI 部署说明

这份文档说明如何通过本地命令把 `preview` Worker 部署到 Cloudflare。它是线上真实环境，适合测试 Cloudflare Access、远程 D1 和 Dashboard 变量，不是本地模拟，也不需要 GitHub Actions。

## 需要的环境变量

本地执行部署命令时，需要先提供：

```bash
CLOUDFLARE_API_TOKEN=...
CLOUDFLARE_ACCOUNT_ID=...
PREVIEW_CUSTOM_DOMAIN=...
ACCESS_ADMIN_EMAILS=...
```

`CLOUDFLARE_API_TOKEN` 用于部署 Worker、迁移远程 D1、绑定自定义域名，并创建/更新 Cloudflare Access。去 Cloudflare Dashboard 创建自定义令牌：

```text
My Profile -> API Tokens -> Create Token -> Custom token
```

令牌名称建议填：

```text
cfworker-scripts-preview-deploy
```

中文界面按下面添加权限，右侧权限级别按表格选择：

| 资源类型 | 中文界面权限名称 | 英文对照 | 级别 | 用途 |
| --- | --- | --- | --- | --- |
| 账户 | `Workers 脚本` | `Workers Scripts` | `编辑` | 创建/更新 `cfworker-scripts-admin-preview` |
| 账户 | `D1` | `D1` | `编辑` | 执行远程 D1 migration 和自动 provision |
| 账户 | `访问：应用和策略` | `Access: Apps and Policies` | `编辑` | 创建/更新 Access self-hosted application 和 allow policy |
| 账户 | `访问：身份提供商` | `Access: Identity Providers` | `编辑` | 创建/复用 One-time PIN 身份提供商 |
| 账户 | `访问：组织` | `Access: Organizations` | `读取` | 读取 Zero Trust organization 的 team domain |
| 区域 | `Workers 路由` | `Workers Routes` | `编辑` | 把 Worker 绑定到 `PREVIEW_CUSTOM_DOMAIN` |

如果 Cloudflare 界面显示旧的合并权限名，可以用 `访问：组织、身份提供商和组`（`Access: Organizations, Identity Providers, and Groups`）替代上面 `访问：身份提供商` 和 `访问：组织` 两行，并同时授予 `读取` 和 `编辑`。

资源范围建议这样选：

```text
账户资源：包括 -> 特定帐户 -> 选择 CLOUDFLARE_ACCOUNT_ID 对应的账号
区域资源：包括 -> 特定区域 -> 选择 PREVIEW_CUSTOM_DOMAIN 所属的父级 zone
```

例如 `PREVIEW_CUSTOM_DOMAIN=admin-preview.example.com`，区域资源就选 `example.com`。如果只是先调试，也可以临时选择该账号的所有区域，但权限范围更大。客户端 IP 地址筛选保持空白，除非你确定部署机器的公网 IP 固定。

`CLOUDFLARE_ACCOUNT_ID` 需要指向要部署的 Cloudflare 账号。可以使用 `.env.deploy` 文件，也可以直接在 shell 里导出，或临时写在命令前。

`PREVIEW_CUSTOM_DOMAIN` 是这次 CLI 部署要绑定的 preview 自定义域名，只写 hostname，例如 `admin-preview.example.com`。它不是 Cloudflare Worker Variables，不需要提前创建 Worker；部署脚本会通过 `wrangler deploy --domain` 创建/更新 Worker 并发布到这个自定义域名，不使用 `workers.dev`。

`ACCESS_ADMIN_EMAILS` 是管理后台邮箱白名单，多个邮箱用英文逗号分隔，例如 `alice@example.com,bob@example.com`。Access 使用 One-time PIN 登录，用户必须能收到白名单邮箱的一次性验证码。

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
ACCESS_ADMIN_EMAILS=admin@example.com
```

加载 env 文件并部署：

```bash
set -a
source .env.deploy
set +a
npm run deploy:preview
```

`.env.deploy` 已加入 `.gitignore`，不要提交真实 token。

部署脚本会自动创建/更新 Cloudflare Access application、One-time PIN identity provider、邮箱白名单 allow policy，并把 `ADMIN_HOST`、`ACCESS_TEAM_DOMAIN`、`ACCESS_AUD` 注入 Worker 部署版本。如果目标 Access app 已有其他手工 policy，部署会失败，需要先清理。

这套 Access 配置是仓库提供的默认保护策略。如果你在 Cloudflare Dashboard 里手工改 IdP、policy、域名入口，或关闭 Access，就由你负责确认安全性；后续再次运行部署脚本可能覆盖仓库托管的 app 设置，或因为存在手工 policy 而停止。

`CF_READ_TOKEN`、GitHub token 等其他 Worker 运行时配置不放在 `.env.deploy`。部署后到 Cloudflare Dashboard 的对应 Worker 环境里配置，或确认后用 Wrangler 命令写入。

## 方式二：命令前临时传变量

不想创建 env 文件时，可以保留原来的写法：

```bash
CLOUDFLARE_API_TOKEN=... \
CLOUDFLARE_ACCOUNT_ID=... \
PREVIEW_CUSTOM_DOMAIN=admin-preview.example.com \
ACCESS_ADMIN_EMAILS=admin@example.com \
npm run deploy:preview
```

## 部署过程

以上两种方式最终都会执行同一个部署脚本。这个命令会：

1. 生成项目清单
2. 构建 React admin 前端到 `dist/admin`
3. 远程迁移 D1
4. 创建/更新 Cloudflare Access One-time PIN 保护和邮箱白名单 policy
5. 创建/更新 `cfworker-scripts-admin-preview`，上传 `dist/admin` 静态资源，注入 Access 校验变量，并发布到 `PREVIEW_CUSTOM_DOMAIN`

`preview` 是真实线上 Worker，适合验证 Cloudflare Access、Worker Variables、Secrets 和远程 D1 行为。

## 需要的 Cloudflare Dashboard 配置

部署后，还要到 `cfworker-scripts-admin-preview` 对应的 Cloudflare Dashboard 里配置项目部署相关的运行时变量和 Secrets。管理页自身需要的 `ADMIN_HOST`、`ACCESS_TEAM_DOMAIN`、`ACCESS_AUD` 已由部署脚本写入。

如果是测试项目配置里的账号和 Zone 下拉框，再加：

- `CF_READ_TOKEN`

`CF_READ_TOKEN` 只读账号和 Zone，最小权限是 `Account Settings Read` 和 `Zone Read`。具体说明见 [README.dev.md](./README.dev.md)。

## 和生产的区别

- `CLI 部署` 负责 preview
- `GitHub Actions 部署` 负责 production

两者都是 Cloudflare 上的真实环境，只是触发方式不同。
