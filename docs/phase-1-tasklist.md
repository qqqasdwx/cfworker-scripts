# 第一阶段任务清单：Local 单仓库多 Worker

## 阶段目标

第一阶段只支持 `local` 项目来源。所有项目都在当前仓库内，通过当前仓库固定的 `deploy-project.yml` 部署，复用本仓库 GitHub Actions Secrets 中的 Cloudflare 部署凭证，并复用管理后台的 Cloudflare Access 配置能力。

完成标准：

- 可以在后台选择本仓库内的项目并触发真实部署。
- 可以查看项目运行状态、最近部署状态、目标域名和 Access 状态。
- 可以启用/停用项目。
- 可以以可恢复方式停止/恢复某个项目线上入口。
- 可以为单个项目开启/关闭 Cloudflare Access。

## 0. 当前状态确认

- [x] 确认 `portal` 项目作为第一阶段端到端样例。
  - 产出：明确 `projects/portal` 的项目类型、构建方式和部署目标。
  - 验收：文档或 `project.json` 中能看出 `portal` 应如何构建和部署。

- [x] 确认第一阶段部署运行时类型范围。
  - 产出：明确第一版先支持 `worker`、`pages`、`static`、`portal` 中的哪些类型。
  - 验收：不支持的类型在后台和 workflow 中有明确错误提示。

- [x] 确认停止 Worker 的第一版策略。
  - 产出：在“删除路由/自定义域名”“切换维护响应”“删除 Worker 部署”中选择一种可恢复策略。
  - 验收：任务实现前有明确策略，避免误删线上资源。

## 1. Local 项目模型

- [x] 扩展 `project.json` schema。
  - 产出：支持 `source.type=local`、`source.directory`、`build`、`deploy` 字段。
  - 验收：旧项目配置仍可读取；没有 `source` 时默认按 `local` 处理。

- [x] 更新项目清单生成脚本。
  - 产出：`scripts/generate-projects-manifest.mjs` 输出扩展后的项目元信息。
  - 验收：`npm run generate:projects` 成功，`src/generated/projects.ts` 类型正确。

- [x] 更新 TypeScript 类型。
  - 产出：`ProjectDefinition` 支持 local source、build、deploy 配置。
  - 验收：`npm run typecheck` 通过。

- [x] 在后台项目详情中展示 source/build/deploy 信息。
  - 产出：项目详情或编辑弹窗显示来源、目录、构建命令、部署运行时。
  - 验收：用户能确认当前项目来自本仓库哪个目录。

## 2. D1 数据模型

- [x] 新增 migration 扩展项目运行状态字段。
  - 产出：给 `project_settings` 增加 `access_enabled`、`runtime_status`、`last_status_checked_at`。
  - 验收：本地和 preview D1 migration 可重复执行。

- [x] 新增部署结果字段。
  - 产出：给 `deployments` 增加 `github_run_id`、`github_run_url`、`completed_at`。
  - 验收：旧部署记录兼容，新部署记录可保存 GitHub run 信息。

- [x] 新增 `project_runtime_states` 表。
  - 产出：保存 Worker/Pages 是否存在、线上入口状态、Access 状态、最近错误。
  - 验收：每个项目能独立记录运行状态。

- [x] 更新 `src/db.ts` 读写方法。
  - 产出：新增读取/写入 runtime state、更新部署 run 信息的函数。
  - 验收：类型检查通过，已有项目保存和部署记录功能不回退。

## 3. GitHub Actions 触发与回写

- [x] 固定第一阶段为本仓库 workflow。
  - 产出：后端默认触发当前仓库 `.github/workflows/deploy-project.yml`。
  - 验收：第一阶段不要求用户配置外部仓库 owner/repo/workflow。

- [x] 简化第一阶段 GitHub 环境配置。
  - 产出：只保留触发本仓库 workflow 所需的最小配置。
  - 验收：环境状态页不再把多仓库配置作为第一阶段阻塞项。

- [x] 触发 workflow 后获取 GitHub run 信息。
  - 产出：保存 `github_run_id` 和 `github_run_url`，或提供可靠的后续查询机制。
  - 验收：后台部署历史能打开对应 GitHub Actions run。

- [x] 增加部署状态同步 API。
  - 产出：后端能查询 GitHub workflow run 状态并更新 D1。
  - 验收：queued/running/succeeded/failed 能在后台刷新后体现。

- [x] 处理 GitHub API 失败。
  - 产出：token 无效、workflow 不存在、权限不足时写入明确错误。
  - 验收：部署记录不会停留在无解释状态。

## 4. 真实部署 Workflow

- [ ] 将 `.github/workflows/deploy-project.yml` 从模板改成真实部署流程。
  - 产出：workflow 能根据 inputs 找到项目目录并执行构建/部署。
  - 验收：`portal` 项目能从后台触发并进入真实部署步骤。
  - 当前状态：代码和离线不变量检查已覆盖；待 preview 端到端部署证明。

- [x] 为 local Worker 项目定义部署约定。
  - 产出：约定项目目录中需要哪些文件、构建命令和输出。
  - 验收：不满足约定时 workflow 失败并给出明确错误。

- [ ] 实现 Worker 部署。
  - 产出：使用本仓库 GitHub Actions Secrets 中的 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID` 部署 Worker。
  - 验收：部署后 Cloudflare 上能看到对应 Worker。
  - 当前状态：workflow 已实现；待真实 GitHub Actions run 和 Cloudflare Worker 资源证明。

- [ ] 实现 hostname/route 绑定。
  - 产出：根据后台传入的 `target_hostname`、`target_zone_id` 绑定访问入口。
  - 验收：部署成功后目标域名可访问或进入预期 Access 登录页。
  - 当前状态：workflow 已实现保守绑定逻辑；待真实 route 和目标 hostname 验证。

- [ ] 支持 workflow 回写部署结果。
  - 产出：workflow 成功/失败后能让后台记录最终状态。
  - 验收：D1 中部署记录最终不是长期 `queued`。
  - 当前状态：callback API 和 workflow 回写已实现并通过本地不变量检查；待 preview D1 回写验证。

## 5. Cloudflare 状态检查

- [ ] 增加 Cloudflare 项目状态查询 API。
  - 产出：后端查询 Worker/Pages 是否存在、route/hostname 是否存在。
  - 验收：项目页能显示真实线上状态。
  - 当前状态：API 已实现；账号和 Zone 下拉使用 `CF_READ_TOKEN`，真实 runtime 状态刷新必须使用 `CF_MANAGE_TOKEN`，待线上资源验证。

- [ ] 增加 Access 状态查询。
  - 产出：后端能判断项目 hostname 是否有对应 Access application。
  - 验收：后台能显示项目级 Access 已开启/未开启。
  - 当前状态：API 已实现；待真实 Cloudflare Access application 验证。

- [x] 增加手动刷新状态按钮。
  - 产出：用户可以对单个项目刷新 Cloudflare/GitHub 状态。
  - 验收：刷新后 D1 runtime state 更新时间变化，错误可见。

- [x] 增加状态摘要。
  - 产出：项目列表显示运行状态、部署状态、Access 状态和目标域名。
  - 验收：不用点进详情也能扫出哪个项目异常。

## 6. 项目启停

- [x] 区分“业务启用”和“线上入口启停”。
  - 产出：UI 和 API 中分别表达 `enabled` 与 `runtime_status`。
  - 验收：停用项目不会误删线上资源。

- [x] 实现项目业务启用/停用。
  - 产出：停用项目后禁止触发新部署。
  - 验收：停用项目点击部署时得到明确阻止信息。

- [ ] 实现线上入口停止。
  - 产出：按已确认策略停止 Worker/route/hostname。
  - 验收：停止后目标入口不可用或进入维护状态，D1 状态更新。
  - 当前状态：删除项目 route 的实现已完成；待真实目标入口停止验证。

- [ ] 实现线上入口恢复。
  - 产出：恢复前一次可用入口配置。
  - 验收：恢复后目标入口可访问，D1 状态更新。
  - 当前状态：恢复 route 的实现已完成；待真实目标入口恢复验证。

- [x] 增加危险操作确认。
  - 产出：停止线上入口前需要明确确认。
  - 验收：不会因误点直接中断线上项目。

## 7. 项目级 Access

- [x] 设计项目级 Access 命名规则。
  - 产出：Access app 名称、policy 名称、metadata 标记规则。
  - 验收：不会和管理后台 Access app 混淆。

- [ ] 实现项目级 Access 开启。
  - 产出：为项目 hostname 创建或更新 Access Self-hosted application。
  - 验收：开启后访问项目域名会进入 Cloudflare Access 登录流程。
  - 当前状态：Access 创建/更新实现已完成；待真实 Access 登录流程验证。

- [ ] 实现项目级 Access 关闭。
  - 产出：删除或禁用项目对应 Access app。
  - 验收：关闭项目 Access 不影响管理后台 Access。
  - 当前状态：仅删除仓库命名规则匹配的项目 Access app；待真实关闭验证。

- [x] 复用管理员邮箱配置。
  - 产出：项目级 Access 默认使用 `ACCESS_ADMIN_EMAILS` 或后续项目级 allowlist。
  - 验收：没有项目级 allowlist 时仍能安全保护。

- [x] 增加 Access 开关 UI。
  - 产出：项目详情中可以查看和切换 Access 状态。
  - 验收：切换后状态刷新并显示结果。

## 8. 后台 UI 调整

- [x] 项目列表突出运行状态。
  - 产出：项目卡片或表格显示 enabled、runtime、deploy、Access 四类状态。
  - 验收：列表中能快速判断项目是否线上可用。

- [x] 项目详情拆分为独立区域。
  - 产出：基础信息、部署目标、运行状态、Access、部署历史分区展示。
  - 验收：不会把所有说明塞进一个大面板。

- [x] 部署按钮根据状态禁用。
  - 产出：缺少 zone/hostname、项目停用、环境未配置时按钮不可触发。
  - 验收：用户能看到具体阻塞原因。

- [x] 部署历史增加 GitHub run 链接。
  - 产出：每条部署记录可跳转 GitHub Actions run。
  - 验收：排错能从后台直达 Actions。

- [x] 增加操作反馈。
  - 产出：部署、停用、停止入口、Access 切换都有 loading、success、error。
  - 验收：长操作期间用户不会误以为无响应。

## 9. 文档和配置

- [x] 更新 README 项目定位。
  - 产出：明确第一阶段是 local 单仓库多项目管理后台。
  - 验收：新读者能理解为什么不是直接用 GitHub Actions 页面。

- [x] 更新部署配置文档。
  - 产出：第一阶段所需 GitHub Secrets、Cloudflare token 权限、Access 配置写清楚。
  - 验收：按文档能配置 preview 并跑通 local 项目部署。

- [x] 更新 `project.json` 示例。
  - 产出：`portal` 示例体现 local/build/deploy 字段。
  - 验收：示例可作为新增项目模板。

- [x] 增加故障排查文档。
  - 产出：覆盖 GitHub token、Cloudflare token、D1、Access、route/hostname 常见失败。
  - 验收：部署失败时能按文档定位到具体系统。

## 10. 验证和发布

- [x] 本地类型检查。
  - 命令：`npm run typecheck`
  - 验收：通过。

- [x] 本地 D1 migration。
  - 命令：`npm run db:migrate:local`
  - 验收：通过且可重复执行。

- [x] 本地 smoke test。
  - 命令：`npm run dev`
  - 验收：后台可打开，项目列表和状态接口正常。

- [ ] Preview migration 和部署。
  - 命令：`npm run deploy:preview`
  - 验收：preview Worker 部署成功，Access 入口正常。
  - 前置预检：`npm run check:phase1-preview-env`。
  - 当前预检：preview admin deploy 所需 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`PREVIEW_CUSTOM_DOMAIN`、`ACCESS_ADMIN_EMAILS` 已存在。

- [ ] 端到端部署样例。
  - 产出：从 preview 后台触发 `portal` 项目部署。
  - 验收：GitHub Actions run 成功，Cloudflare 目标入口可访问，D1 部署记录为 `succeeded`。
  - 前置预检：`GITHUB_REPOSITORY`、`GITHUB_DISPATCH_TOKEN`、`DEPLOY_CALLBACK_TOKEN`、`CF_READ_TOKEN`、`CF_MANAGE_TOKEN` 需要在 preview Worker runtime 配置；GitHub Actions 侧也需要 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`DEPLOY_CALLBACK_TOKEN`。
  - 当前预检：`.env.deploy`/当前 shell 中缺少 `GITHUB_REPOSITORY`、`GITHUB_DISPATCH_TOKEN`、`DEPLOY_CALLBACK_TOKEN`、`CF_READ_TOKEN`、`CF_MANAGE_TOKEN`；GitHub Actions 远端 secret 仍需外部确认。

- [x] 回归检查。
  - 产出：确认管理后台 Access、环境页、项目编辑、部署历史没有回退。
  - 验收：关键路径可用，无明显 UI 溢出或状态错乱。

- [x] 第一阶段离线不变量检查。
  - 命令：`npm run verify:phase1`
  - 验收：本地静态检查覆盖 portal 配置、manifest、migration、API 路由、GitHub workflow、Cloudflare 管理模块、后台操作入口和文档一致性。

- [x] Preview/e2e 配置预检脚本。
  - 命令：`npm run check:phase1-preview-env`
  - 验收：本地检查 preview 部署和端到端部署所需变量是否存在且格式合理，不调用外部 API、不输出 secret。

- [x] Preview runtime 配置写入脚本。
  - 命令：`npm run configure:preview-runtime`
  - 验收：授权后可把第一阶段项目部署所需 runtime 配置写入 preview Worker secrets；GitHub Actions 远端 secrets 仍由外部配置管理。

## 暂缓到第二阶段

- [ ] 多 GitHub token。
- [ ] 外部 GitHub 仓库接入。
- [ ] 多 branch/tag 选择。
- [ ] 多 Cloudflare 只读连接。
- [ ] 跨仓库 workflow 管理。
- [ ] 后台托管 Cloudflare 部署写权限 token。
