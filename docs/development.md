# 开发约定

## 业务边界

- 登录、点位表单和系统管理共用地图工作区。新增界面沿用弹窗、窗口或侧边栏。只有任务明确要求时才拆分路由或替换状态、UI 框架。[主页面](../src/HomePage.vue)
- 登录后的账号设置放在 1 号云存档槽位。通过 `usePreferenceStore()` 或 `archiveStore.preference` 读写设置，切换进度槽位时仍沿用同一份偏好。`currentArchive.body` 只承载所选槽位的点位进度和刷新时间。前端负责补建 1 号槽位，并禁止删除该槽或读取其历史。[账号设置](../src/stores/userPreference.ts) · [存档与槽位](../src/stores/archive.ts)
- API 运行时行为以 Java 后端为准。Java/Rust 协议对比限于后端迁移或协议任务，日常前端改动使用单元测试和接口契约测试。[测试配置](../vitest.config.ts)

## 改动与验证

- 注释、界面文案、文档用中文，标识符和命令 ID 用英文。遵循目标目录已有实现，优先复用已有依赖。
- alova 的 `apiDefinitions.ts`、`createApis.ts`、`globals.d.ts` 以及 protobuf 的 `compiled.js`、`compiled.d.ts` 由对应接口流程生成。修改协议时从定义重新生成并核对差异。[API 目录](../src/api/)
- 环境配置使用本地文件。提交源码、文档和测试快照前排除真实账号、口令、令牌及部署配置。[环境配置说明](../README.md#环境变量配置)
- 业务逻辑变更需有对应单测。纯逻辑优先注入依赖，浏览器 API 替身复用[测试初始化](../tests/setup.ts)。桥接变更还需覆盖权限、只读模式和受影响的页面行为。[桥接扩展与验证](./ai-bridge.md#11-扩展方式)
- 提交前检查类型、单元测试、lint 和构建。CI 运行 `unit`、`api-contract` 和浏览器端到端测试。`api-integration` 会向开发后端写入并清理真实数据，运行前需确认环境与清理逻辑。[CI 配置](../.github/workflows/ci.yml)
- 本地首次运行浏览器端到端测试时，执行 `pnpm exec playwright install chromium`，再执行 `pnpm test:e2e`。图标管理用例在 Chromium 中运行实际页面和图集渲染线程，测试接口保存上传的 PNG 字节并在刷新后提供回读。运行不需要开发后端或账号。[浏览器用例](../tests/e2e/iconManager.spec.ts)
- oxfmt 只检查和格式化本次改动文件。仓库有历史格式差异和 lint 警告，lint 以零错误为准。改动 Markdown 时核对相对链接和移动文件的旧引用。[格式化配置](../.oxfmtrc.json)

## Dependabot 安全更新

Dependabot 发往 `dev` 的 PR 关联开放的安全告警、通过 `Vitest` 并获得审批后，GitHub Actions 会压缩合并。审批到达时会触发一次 CI，以覆盖先完成 CI、后获得审批的情况。合并前会核对 CI 通过的提交 SHA，并确认 PR 的所有提交均来自 Dependabot 且签名有效。[合并工作流](../.github/workflows/dependabot-security-merge.yml)

部署时，将专用 GitHub App 安装到本仓库。需要以下仓库权限：`Contents` 读写、`Pull requests` 只读、`Dependabot alerts` 只读、`Workflows` 读写。工作流权限用于合并修复 GitHub Actions 依赖的 PR。将 App 的 Client ID 保存为仓库变量 `DEPENDABOT_MERGE_APP_CLIENT_ID`，将私钥保存为 Actions 仓库机密 `DEPENDABOT_MERGE_APP_PRIVATE_KEY`。[创建 GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app)

在 `dev` 的分支保护规则中，把 App 加入允许推送的名单，并保留现有审批要求。允许压缩合并后，工作流可通过 GitHub API 合并。已通过审批的旧 PR 可以重新运行对应的 CI 来触发检查。[分支保护配置](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
