# 第一阶段故障排查

## GitHub Actions 没有触发

- 检查 Worker 变量 `GITHUB_REPOSITORY`，格式应为 `owner/repo`。也可以用 `GITHUB_OWNER` 和 `GITHUB_REPO` 分开配置。
- 检查 Worker Secret `GITHUB_DISPATCH_TOKEN`。token 需要能读取本仓库并触发 Actions workflow。
- 第一阶段默认 workflow 文件是 `.github/workflows/deploy-project.yml`。只有需要改名时才配置 `GITHUB_WORKFLOW_FILE`。
- 后台部署记录为 `blocked` 通常表示 GitHub 配置不完整；`failed` 通常表示 GitHub API 拒绝、workflow 不存在或 token 权限不足。
- `DEPLOY_CALLBACK_TOKEN` 需要同时配置为 Worker Secret 和 GitHub Actions Secret，值必须一致。缺少时 workflow 不能主动回写最终状态。

## GitHub run 链接为空

GitHub `workflow_dispatch` API 返回 `204`，不会直接返回 run id。后台会用 deployment id 反查最近的 workflow runs。运行名称必须包含 deployment id；本仓库 workflow 已通过 `run-name` 和 job name 固定包含它。

点击部署历史里的“同步”，后台会再次查询 GitHub run 并写入 `github_run_id` 和 `github_run_url`。

如果 workflow 已完成但 D1 仍是 `queued`，优先检查 `DEPLOY_CALLBACK_TOKEN` 是否两端一致；然后点击部署历史里的“同步”使用 GitHub run 查询兜底更新。

## Cloudflare 状态刷新失败

- 只刷新账号和 Zone 下拉时，`CF_READ_TOKEN` 需要 `Account Settings Read` 和 `Zone Read`。
- 刷新项目 runtime、停止/恢复入口、开启/关闭项目 Access 时，配置 `CF_MANAGE_TOKEN`，并授予 Workers Scripts Read、Workers Routes Edit、Access Apps and Policies Edit、Access Identity Providers Edit。
- 项目必须先保存 `account_id`、`zone_id` 和 `hostname`，否则状态刷新会显示目标配置缺失。

## Worker 部署失败

第一阶段只支持 `deploy.runtime=worker`。项目目录需要包含 `deploy.entrypoint` 指向的 Worker 入口文件。

`deploy-project.yml` 会执行：

```bash
npx wrangler deploy <project_directory>/<deploy_entrypoint> \
  --name <worker_name> \
  --compatibility-date 2024-11-01 \
  --keep-vars
```

部署 Worker 成功后，workflow 的 `Bind Worker route` 步骤会调用 Cloudflare API 创建或更新 `<target_hostname>/*` route，并拒绝覆盖已绑定到其他 Worker 的 route。

失败时先打开部署历史中的 GitHub Actions run 链接，看 `Validate phase-1 inputs`、`Check Cloudflare credentials`、`Deploy Worker` 和 `Bind Worker route` 四步的错误。

## route 或 hostname 不可访问

- 确认 `target_hostname` 所在 Zone 与保存的 `zone_id` 一致。
- 确认 GitHub Actions Secret `CLOUDFLARE_API_TOKEN` 有对应 Zone 的 Workers Routes Edit 权限；route 绑定发生在 workflow 的 `Bind Worker route` 步骤。
- 入口停止会删除 `hostname/*` route，但不会删除 Worker script。点击“恢复入口”会按 D1 中保存的 pattern 重新创建 route。

## 项目级 Access 无法开启

- `ACCESS_ADMIN_EMAILS` 必须存在，多个邮箱用英文逗号分隔。
- `CF_MANAGE_TOKEN` 需要 Access Apps and Policies Edit 和 Access Identity Providers Edit。
- 项目级 Access application 名称固定为 `cfworker-scripts-project-<project_id>`，policy 名称固定为 `Allow cfworker project <project_id>`，D1 会记录 `project_runtime_states.access_app_id`。这是第一阶段的可验证标记规则，不会复用管理后台 Access app。
- 如果同 hostname 已存在其他 Access application，后台会拒绝覆盖或删除，避免影响非项目资源。

## D1 migration 失败

本地重复执行：

```bash
npm run db:migrate:local
```

如果本地库已经手动改过旧 schema，先确认 `.wrangler/state` 是可丢弃的本地开发数据，再重建本地 D1。线上 preview/production 不要直接删除 D1，先导出现有数据。
