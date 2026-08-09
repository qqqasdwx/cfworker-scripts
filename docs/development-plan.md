# 统一 Cloudflare 小项目管理后台开发计划

## 项目定位

这个项目提供一个受 Cloudflare Access 保护的统一管理后台，用一个仓库承载多个 Cloudflare Worker、Pages 或静态单页小项目，避免为每个小项目重复创建仓库、GitHub Actions、Cloudflare API Token、Access 应用和运行时变量。

GitHub Actions 是部署执行器；管理后台负责项目清单、目标配置、权限入口、状态展示、启停控制和部署历史。

## 第一阶段：Local 单仓库多 Worker

### 目标

第一阶段只支持 `local` 项目来源。所有项目都在当前仓库内，通过当前仓库的统一 GitHub Actions workflow 部署，复用当前仓库的 Cloudflare 部署凭证和管理后台 Access 配置。

核心目标：

- 一个仓库承载多个小项目。
- 一个管理后台统一查看和管理这些项目。
- 复用本仓库 GitHub Actions Secrets 中的 Cloudflare 部署凭证。
- 复用本仓库部署脚本维护的 Cloudflare Access 配置。
- 支持多个 Worker/Pages/静态项目的启用、停用、部署和状态查看。
- 支持动态开关某个项目的 Access 保护。
- 支持停止/启用某个 Worker 或项目入口。

### 非目标

第一阶段不支持：

- 外部 GitHub 仓库接入。
- 多 GitHub token。
- 多分支/tag 部署选择。
- 多 Cloudflare 部署写权限 token。
- 跨仓库 GitHub Actions 管理。
- 通用 CI/CD 平台能力。

### 项目模型

项目元信息继续来自仓库内的 `projects/<id>/project.json`。

建议扩展为：

```json
{
  "id": "portal",
  "name": "工具箱首页",
  "description": "公开工具入口页面",
  "type": "worker",
  "targetName": "tools-portal",
  "source": {
    "type": "local",
    "directory": "projects/portal"
  },
  "build": {
    "command": "npm run build",
    "output": "dist"
  },
  "deploy": {
    "runtime": "worker"
  }
}
```

第一阶段可以先保持向后兼容：没有 `source` 时默认视为 `local`，`directory` 使用当前生成脚本已有逻辑。

### 数据模型

当前已有：

- `project_settings`: 项目启用状态、Cloudflare account/zone/hostname。
- `deployments`: 部署记录。

第一阶段建议新增或扩展：

```text
project_settings
- access_enabled INTEGER NOT NULL DEFAULT 0
- runtime_status TEXT NOT NULL DEFAULT 'unknown'
- last_status_checked_at TEXT NOT NULL DEFAULT ''

deployments
- github_run_id TEXT NOT NULL DEFAULT ''
- github_run_url TEXT NOT NULL DEFAULT ''
- completed_at TEXT NOT NULL DEFAULT ''

project_runtime_states
- project_id TEXT PRIMARY KEY
- worker_name TEXT NOT NULL
- status TEXT NOT NULL CHECK (status IN ('unknown', 'enabled', 'disabled', 'deleted', 'error'))
- access_enabled INTEGER NOT NULL DEFAULT 0
- last_error TEXT NOT NULL DEFAULT ''
- checked_at TEXT NOT NULL
- updated_at TEXT NOT NULL
```

### 部署执行

本仓库保留固定 workflow：

```text
.github/workflows/deploy-project.yml
```

管理后台触发本仓库 workflow，并传入：

```text
deployment_id
project_id
project_directory
project_type
target_account_id
target_zone_id
target_hostname
worker_name
access_enabled
```

workflow 使用本仓库 GitHub Actions Secrets：

```text
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ACCOUNT_ID
```

第一阶段需要把 `deploy-project.yml` 从模板改成真实执行流程：

1. checkout 当前仓库。
2. 安装依赖。
3. 读取 `project_directory`。
4. 根据 `project_type` 执行构建和部署。
5. 部署 Worker/Pages。
6. 配置自定义域名或路由。
7. 部署 workflow 只记录 `access_enabled` 的期望状态，不接收 Cloudflare Access 凭证，也不直接修改 Access。
8. 项目级 Access 由管理后台 API 的显式开关创建、更新或关闭。
9. 回调管理后台或通过 GitHub API 查询结果后写入 D1。

### 状态查看

管理后台应能展示：

- 项目是否启用。
- Worker/Pages 是否存在。
- 最近一次部署状态。
- 最近一次 GitHub Actions run 链接。
- 目标 hostname 是否已配置。
- Access 是否开启。
- 最近一次状态检查错误。

状态来源：

- D1 中的最近部署记录。
- Cloudflare API 查询 Worker/Pages、路由、自定义域名、Access app。
- GitHub API 查询 workflow run 状态。

### 启停控制

第一阶段需要区分两个动作：

- 停用项目：后台不允许触发新部署，页面显示停用状态。
- 停止 Worker：对 Cloudflare 上的项目入口执行停用或删除策略。

推荐策略：

- `enabled=false`: 只影响后台业务开关，不直接删除 Cloudflare 资源。
- `runtime_status=disabled`: 停止线上入口。具体实现可以是删除路由/自定义域名、切换到维护响应，或调用 Cloudflare API 删除 Worker 部署。第一版优先使用可恢复方案，避免误删资源。

### Access 控制

第一阶段复用本仓库的 Access 配置能力，但要支持项目级开关：

- 管理后台 Access：始终由部署脚本保护，不允许关闭。
- 项目 Access：每个项目可单独开启或关闭。

项目级 Access 开启时：

- 为项目 hostname 创建或更新 Cloudflare Access Self-hosted application。
- 使用与管理后台相同的 One-time PIN 身份提供者。
- 使用项目配置中的允许邮箱或默认管理员邮箱。

项目级 Access 关闭时：

- 删除或禁用对应项目 Access application。
- 不影响管理后台 Access。

### 第一阶段里程碑

1. 固化 local 项目模型
   - 更新 `project.json` schema。
   - 保持旧字段兼容。
   - 在后台显示 source/runtime/build 信息。

2. 完成真实项目部署 workflow
   - 将 `deploy-project.yml` 从模板改成可部署 local Worker 的实现。
   - 先以 `portal` 项目跑通端到端部署。

3. 部署结果回写
   - 保存 GitHub run id/url。
   - 记录 queued/running/succeeded/failed。
   - 前端展示最近部署状态和错误。

4. 状态检查
   - 增加 Cloudflare 状态检查 API。
   - 展示 Worker/hostname/Access 状态。

5. 项目启停
   - 实现后台业务启用/停用。
   - 实现线上入口停止/恢复的可恢复方案。

6. 项目级 Access
   - 支持单个项目开启/关闭 Access。
   - 防止影响管理后台 Access。

## 第二阶段：多连接、多仓库、多分支

### 目标

第二阶段在保留 local 默认路径的基础上，支持外部私有仓库和更复杂的部署来源。

核心目标：

- 支持多个 GitHub token。
- 支持多个 GitHub 仓库。
- 支持选择 branch/tag。
- 支持多个 Cloudflare 只读连接，用于账号、Zone、域名发现。
- 支持多域名、多 Zone、多账号的目标配置。
- 提供跨仓库 GitHub Actions 触发、状态查看和历史聚合。

### GitHub 连接模型

GitHub token 由用户在后台添加，使用 Worker Secret 中的加密密钥加密后存 D1。

新增 Worker Secret：

```text
TOKEN_ENCRYPTION_KEY
```

新增表：

```text
github_connections
- id TEXT PRIMARY KEY
- name TEXT NOT NULL
- github_login TEXT NOT NULL DEFAULT ''
- token_encrypted TEXT NOT NULL
- token_nonce TEXT NOT NULL
- token_last4 TEXT NOT NULL DEFAULT ''
- scopes TEXT NOT NULL DEFAULT ''
- status TEXT NOT NULL DEFAULT 'unknown'
- last_checked_at TEXT NOT NULL DEFAULT ''
- created_at TEXT NOT NULL
- updated_at TEXT NOT NULL
```

后台能力：

- 添加 GitHub token。
- 校验 token 身份。
- 列出 token 可访问仓库。
- 列出仓库默认分支、branches、tags。
- 检查固定 workflow 是否存在。

固定 workflow 路径：

```text
.github/workflows/deploy-project.yml
```

### 外部仓库项目模型

外部仓库项目示例：

```json
{
  "id": "private-tool",
  "name": "私有工具",
  "description": "来自外部私有仓库",
  "type": "worker",
  "targetName": "private-tool",
  "source": {
    "type": "github",
    "connectionId": "github-main",
    "repo": "owner/private-tool",
    "refType": "branch",
    "ref": "main",
    "directory": "."
  }
}
```

外部仓库可以由 D1 维护，不一定写入本仓库 `projects/`。第一版外部仓库接入可以先只作为 D1 项目存在。

### Cloudflare 多域名和多连接

Cloudflare 连接分两类：

- 只读连接：用于后台列账号、Zone、域名和状态。
- 部署写权限：默认继续放在执行部署的 GitHub 仓库 Secrets 中。

第二阶段优先支持多 Cloudflare 只读连接：

```text
cloudflare_connections
- id TEXT PRIMARY KEY
- name TEXT NOT NULL
- token_encrypted TEXT NOT NULL
- token_nonce TEXT NOT NULL
- token_last4 TEXT NOT NULL DEFAULT ''
- account_id TEXT NOT NULL DEFAULT ''
- account_name TEXT NOT NULL DEFAULT ''
- status TEXT NOT NULL DEFAULT 'unknown'
- last_checked_at TEXT NOT NULL DEFAULT ''
- created_at TEXT NOT NULL
- updated_at TEXT NOT NULL
```

部署目标表：

```text
deployment_targets
- id TEXT PRIMARY KEY
- project_id TEXT NOT NULL
- cloudflare_connection_id TEXT NOT NULL DEFAULT ''
- account_id TEXT NOT NULL
- zone_id TEXT NOT NULL
- zone_name TEXT NOT NULL
- hostname TEXT NOT NULL
- worker_name TEXT NOT NULL
- access_enabled INTEGER NOT NULL DEFAULT 0
- created_at TEXT NOT NULL
- updated_at TEXT NOT NULL
```

### 多仓库 Actions 管理

第二阶段后台提供：

- 跨仓库 workflow 存在性检查。
- 跨仓库 workflow run 状态聚合。
- 重新部署上一次配置。
- 显示目标仓库是否缺少必要 workflow。
- 显示目标仓库默认分支、选中 ref 和最后一次 run。

边界：

- 后台不尝试成为通用 CI/CD 平台。
- 外部仓库必须遵守固定 workflow 约定。
- 外部仓库负责自己的构建和部署细节。

### 关于是否由后台传入 GitHub Actions 变量

可以通过 `workflow_dispatch.inputs` 向 Actions 传入普通参数，例如 project id、hostname、zone id、ref、deployment id。

不应通过 `workflow_dispatch.inputs` 传入敏感凭证。inputs 不是 Secrets，容易出现在 workflow 上下文、日志或可见的运行详情中。

外部仓库 Cloudflare 部署凭证的推荐方案：

- 放在外部仓库自己的 GitHub Actions Secrets 中。
- 后台只传普通部署参数。
- 后台记录部署目标和触发历史。

待验证方向：

- GitHub fine-grained token 是否能在不配置仓库 Secrets 的情况下安全触发带环境保护的部署。
- 是否可以使用 GitHub Environments 将部署凭证绑定到环境，并由后台选择 environment。
- 是否需要 GitHub App 替代用户 token，以获得更好的组织级安装和权限管理。

### 第二阶段里程碑

1. Token 加密基础设施
   - 增加 `TOKEN_ENCRYPTION_KEY`。
   - 实现 AES-GCM 加密/解密。
   - 增加 GitHub/Cloudflare connection 表。

2. GitHub 连接管理
   - 添加 token。
   - 校验身份。
   - 列仓库、分支、tag。
   - 检查 `deploy-project.yml`。

3. 外部仓库项目接入
   - 支持选择 repo/ref/directory。
   - 保存到 D1。
   - 触发外部仓库 workflow。

4. 多 Cloudflare 只读连接
   - 添加 token。
   - 列账号、Zone。
   - 部署目标绑定 connection/account/zone/hostname。

5. 跨仓库部署历史
   - 记录 repo/ref/run url。
   - 汇总状态。
   - 支持筛选项目、仓库、分支、域名、状态。

## 实施原则

- 第一阶段必须先跑通 local 闭环，再做外部仓库。
- local 模式是默认路径，配置最少。
- 外部仓库是高级路径，功能必须显式区分。
- 固定 workflow 约定，避免后台演变成通用 CI/CD 平台。
- 后台不保存 Cloudflare 写权限 token，除非明确需要且完成威胁模型。
- 所有 token 加密存储，前端不回显明文，日志不打印明文。
- 启停线上资源优先采用可恢复操作，避免误删。
