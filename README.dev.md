# 本地开发说明

这份文档只写本地调试需要的最小配置。线上部署、Cloudflare Access 和真实 Cloudflare 变量配置，见 [README.cli.md](./README.cli.md) 和 [README.md](./README.md)。

## 最小配置

先复制本地变量文件：

```bash
cp .dev.vars.example .dev.vars
```

然后保留这一项：

```bash
DEV_ALLOW_LOCAL_ACCESS=true
```

它只在请求来自 `localhost`、`127.0.0.1` 或 `[::1]` 时绕过 Cloudflare Access，方便本地打开管理页和调 API。线上不要配置它。

## 本地不需要的配置

正常跑 `npm run dev` 时，不需要这些线上变量：

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `ADMIN_HOST`
- `ACCESS_TEAM_DOMAIN`
- `ACCESS_AUD`

没有配置时，本地页面会按 fail-closed 方式提示，这是正常行为。

`ACCESS_ADMIN_EMAILS` 只有在本地测试项目级 Access 开关时才需要。
`DEPLOY_CALLBACK_TOKEN` 只有在本地测试 workflow 回写 API 时才需要。

如果你需要测试 Cloudflare Access、远程 D1、或者 Cloudflare Dashboard 变量，请切到 [CLI 部署](./README.cli.md)。CLI 部署会自动创建/更新 One-time PIN Access application 和邮箱白名单 policy。

## 可选的 Cloudflare 只读 token

如果你想在本地测试项目配置弹窗里的账号和 Zone 下拉框，再加：

```bash
CF_READ_TOKEN=...
```

这个 token 只会被管理页拿去读 Cloudflare API：

- `GET /client/v4/accounts`
- `GET /client/v4/zones?account.id=...`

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

不需要授予 `编辑`、`DNS 写入`、`Workers 脚本`、`Workers 路由`、`D1` 等权限。

官方说明：

- [API token permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)
- [List Accounts](https://developers.cloudflare.com/api/resources/accounts/methods/list/)
- [List Zones](https://developers.cloudflare.com/api/resources/zones/methods/list/)

建议单独建一个只读 token，不要复用部署 token 或 `CLOUDFLARE_API_TOKEN`。

## 可选的 Cloudflare 管理 token

如果要在本地直接测试这些真实线上动作，再加：

```bash
CF_MANAGE_TOKEN=...
ACCESS_ADMIN_EMAILS=admin@example.com
```

`CF_MANAGE_TOKEN` 会执行项目状态刷新、删除/恢复 Worker route、创建/删除项目级 Access application。最小权限：账户级 `Workers 脚本 / 读取`、`访问：应用和策略 / 编辑`、`访问：身份提供商 / 编辑`，区域级 `Workers 路由 / 编辑`。

这些动作会修改真实 Cloudflare 资源。只想调 UI 时不要配置 `CF_MANAGE_TOKEN`。

## 本地 D1

本地数据库是 Wrangler 的本地 D1，不是线上库。

```bash
npm run db:migrate:local
npm run db:seed:local
```

## 启动

```bash
npm run dev
```

`npm run dev` 会先生成项目清单并构建 `admin/` 前端，然后通过 Wrangler 的 `ASSETS` binding 服务 `dist/admin`。如果只改了前端代码，重新运行 `npm run build:admin` 后刷新本地页面即可；如果 Wrangler dev 没有拿到新静态资源，重启 `npm run dev`。
