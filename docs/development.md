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
