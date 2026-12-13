# 文档索引

## 开发与调试

- [开发约定](./development.md) · 单页应用的改动边界、账号设置、生成文件和验证范围。
- [本地后端纯净测试](./local-backend.md) · 获取 Java 后端源码、启动隔离实例与重置测试数据。
- [AI 页面句柄](./ai-bridge.md) · 启用桥接、查询页面状态、调用命令和扩展句柄。

## 已实现的架构

- [启动与内嵌资源](./architecture/app-startup.md) · 首屏、配置和地图就绪的顺序，以及 WASM 的预热和缓存。
- [地图工作区与窗口](./architecture/app-window.md) · 窗口所有者、焦点、布局和关闭生命周期。
- [地图配置查看器](./architecture/map-system-config-viewer.md) · 按地区核对配置来源、生效值和坐标。
- [地图实体同步](./architecture/map-entity-sync.md) · 按账号和可见范围保存点位、物品与关联的本地基线。
- [网络通信诊断](./architecture/network-communication-diagnostics.md) · 从页面、Worker 和服务端的收发记录定位中断步骤。
- [底图瓦片与 OPFS 缓存](./architecture/tile-cache-opfs.md) · 公共与 Beta 瓦片的身份、版本和清理边界。
- [叠层资源](./architecture/overlay-resources.md) · 主图和选址小地图共用的图片下载、解码、预加载、重试与本地缓存。
- [Service Worker 静态资源缓存](./architecture/service-worker.md) · 字体、图标及叠层的请求筛选、存储与清理。

## 待实施或评审的方案

- [WebGPU 图标精灵图](./plan/webgpu-icon-sprite.md) · 将标签图集迁至 WebGPU 并按像素精确去重。
- [地图实体同步协议](./plan/map-entity-sync-protocol.md) · 服务端快照、可重放的事务日志和幂等命令。
- [Element Plus → Reka UI](./element-plus-to-reka-ui-migration-proposal.md) · 组件层与皮肤分层的团队评审稿。
