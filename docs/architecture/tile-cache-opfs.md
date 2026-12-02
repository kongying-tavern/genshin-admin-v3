# 底图瓦片与 OPFS 缓存

主地图和选址小地图共用瓦片会话与 `GSTileLayer` 加载路径，各自持有位图和取消信号。地图包将原始图片保存到浏览器的源私有文件系统（OPFS）。Beta 瓦片的水印随请求 Cookie 改变，同一 URL 可对应不同账号的图片，因此缓存按图源、账号范围和底图版本隔离。[地形图层](../../src/hooks/useMapLayers/index.ts) · [瓦片加载](../../src/packages/map/src/utils/tileSource.ts)

## 会话、凭据与版本

| 登录后的会话条件 | 网络与持久化行为 |
| --- | --- |
| 普通用户，或 `tilesBeta` 缺失、为空 | 匿名请求正式瓦片。以 `tiles['提瓦特-base0'].code` 标识公共缓存版本，并把版本摘要加到网络 URL，换版后浏览器能重新取图。 |
| 当前账号具备 Beta 权限且 `tilesBeta` 非空 | 携带 Cookie，使用 `cache: 'no-store'`。所有底图的原始图片仅在当前用户的 OPFS 目录复用，版本由正式与 Beta 的 `提瓦特-base0` 编码共同决定。 |
| 缺少所需版本、配置固定 Cookie 的开发代理，或缓存维护失败 | 仅在线取图。固定 Cookie 可能属于代理账号，因此公共目录与当前用户目录都跳过写入。 |

账号、Beta 资格或相关版本变化时，会话立即取消旧请求并撤下旧图层。目录维护按顺序完成，只有最新会话可发布。登出、切号、降权或移除 Beta 配置时清理当前图源下原账号的私有目录。未登录或瓦片返回 401 时，页面停止挂载 Deck 场景。重新登录后可恢复。[瓦片会话](../../src/stores/tileSession.ts) · [渲染门禁](../../src/hooks/useMapRenderGate.ts) · [切号与降权测试](../../tests/stores/tileSession.test.ts)

## 一次瓦片读取

1. 没有控制页面的 Service Worker 时可直接读取。存在控制器时，先用 `TILE_BYPASS_PROBE` 确认当前控制器支持瓦片直通，只接受该控制器的 `TILE_BYPASS_ACK`。等待超时后本次请求结束，迟到的确认会触发重试。控制器替换会使上一轮请求失效，防止旧 SW 返回按 URL 共享的瓦片。[控制器握手](../../src/packages/map/src/utils/tileServiceWorker.ts) · [静态资源 SW](./service-worker.md)
2. 加载器用规范化图源、底图编码和坐标查找 OPFS 文件。命中时为当前画布解码位图。缺失、空文件或无法解码时回源一次。服务端层级等于地图缩放级别加 13。开发代理仅改写网络地址，图层和 OPFS 仍使用原图源标识。[瓦片图层](../../src/packages/map/src/core/gsTileLayer.ts) · [加载回归测试](../../tests/map/tileSource.test.ts)
3. 仅将完整的 HTTP 200、`image/*`、非空且成功解码的响应写入 OPFS。写盘失败时仍返回已解码的位图。会话或图层请求取消后丢弃结果并释放刚解码的位图，另一张地图可继续独立读取。

## 清理与升级

OPFS 目录按图源摘要、公共或用户范围、版本摘要、底图和层级组织。换版会清理同范围内的旧版本。维护时遍历各图源，清理缺少有效访问时间或闲置超过 24 小时的用户目录。旧 OPFS 布局和可识别的旧 Cache Storage 瓦片缺少账号与版本信息，升级时予以清理，随后从当前图源重新获取。[目录与生命周期](../../src/packages/map/src/utils/tileCache.ts)

「设置 → 基本信息 → 本地存储」列出公共及当前账号的底图缓存，可按图源、范围、版本和底图清理。清理会更新持久化的版本标记，让仍在取图的其他标签页识别旧写入，避免刚清除的内容被回填。[设置页](../../src/components/AppSettings/modules/dashboard/ModuleDashboard.vue) · [隔离与清理测试](../../tests/map/tileCache.test.ts)
