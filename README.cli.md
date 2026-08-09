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

`CF_READ_TOKEN`、GitHub token 等其他 Worker 运行时配置不参与管理后台部署本身。部署后可以到 Cloudflare Dashboard 的对应 Worker 环境里配置，也可以确认后用本仓库脚本写入。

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

项目部署触发固定使用本仓库 `.github/workflows/deploy-project.yml`。部署后配置：

```text
GITHUB_REPOSITORY         文本变量，当前仓库，例如 qqqasdwx/cfworker-scripts
GITHUB_OWNER              文本变量，可选；未设置 GITHUB_REPOSITORY 时使用
GITHUB_REPO               文本变量，可选；未设置 GITHUB_REPOSITORY 时使用
GITHUB_WORKFLOW_FILE      文本变量，可选，默认 deploy-project.yml
GITHUB_REF                文本变量，可选，默认 master
GITHUB_DISPATCH_TOKEN     Secret，可触发本仓库 Actions 的 token
DEPLOY_CALLBACK_TOKEN     Secret，workflow 回写部署最终状态
```

多仓库和外部仓库接入暂缓到第二阶段。

`DEPLOY_CALLBACK_TOKEN` 还要以同名 GitHub Actions Secret 配置到本仓库，值必须和 Worker Secret 一致。

如果这些值已经写在 `.env.deploy` 或当前 shell 中，可以先做本地预检：

```bash
npm run check:phase1-preview-env
```

确认会修改 preview Worker 运行时配置后，可用脚本写入 preview Worker secrets：

```bash
npm run configure:preview-runtime
```

这个脚本会把 `GITHUB_REPOSITORY`、`GITHUB_OWNER`、`GITHUB_REPO`、`GITHUB_WORKFLOW_FILE`、`GITHUB_REF`、`GITHUB_DISPATCH_TOKEN`、`DEPLOY_CALLBACK_TOKEN`、`CF_READ_TOKEN`、`CF_MANAGE_TOKEN` 中已配置的值写入 `cfworker-scripts-admin-preview`。为避免把 token 暴露成明文变量，脚本统一使用 Wrangler secret 写入；Worker 读取方式不变。GitHub Actions 侧的 repository secrets/variables 不由这个脚本管理。

如果是测试项目配置里的账号和 Zone 下拉框，再加：

- `CF_READ_TOKEN`

如果要刷新项目真实 runtime 状态、停止/恢复 Worker route、开启/关闭项目级 Access，再加：

- `CF_MANAGE_TOKEN`

`CF_READ_TOKEN` 只读账号和 Zone，用于项目配置弹窗里的账号与 Zone 下拉。它应单独创建，不要复用部署用的 `CLOUDFLARE_API_TOKEN`。

创建位置：

```text
Cloudflare Dashboard
-> 我的个人资料
-> API 令牌
-> 创建令牌
-> 自定义令牌
```

最小权限：

```text
账户 -> 账户设置 -> 读取
区域 -> 区域（Zone） -> 读取
```

英文对照：

```text
Account -> Account Settings -> Read
Zone -> Zone -> Read
```

资源范围：

- 账户资源：选择当前管理后台所在的 Cloudflare 账户。
- 区域资源：选择项目配置下拉框需要显示的 Zone。多个 Zone 可以逐个选择；只是调试时也可以临时选择该账户的所有区域。
- 客户端 IP 地址筛选：保持空白，除非部署和访问 Worker 的出口公网 IP 固定。

不需要授予 `编辑`、`DNS 写入`、`Workers 脚本`、`Workers 路由`、`D1` 等权限。更多本地调试说明见 [README.dev.md](./README.dev.md)。

`CF_MANAGE_TOKEN` 建议单独创建，范围限制在需要管理项目的账号和 Zone。最小权限：账户级 `Workers 脚本 / 读取`、`访问：应用和策略 / 编辑`、`访问：身份提供商 / 编辑`，区域级 `Workers 路由 / 编辑`。

## 和生产的区别

- `CLI 部署` 负责 preview
- `GitHub Actions 部署` 负责 production

两者都是 Cloudflare 上的真实环境，只是触发方式不同。
