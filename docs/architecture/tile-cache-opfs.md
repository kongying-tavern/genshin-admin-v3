# 底图瓦片与 OPFS 缓存

主地图和选址小地图共用瓦片会话与 `GSTileLayer` 加载路径，各自持有位图和取消信号。地图包将原始图片保存到浏览器的源私有文件系统（OPFS）。Beta 瓦片的水印随请求 Cookie 改变，同一 URL 可对应不同账号的图片，因此缓存按图源、账号范围和底图版本隔离。[地形图层](../../src/hooks/useMapLayers/index.ts) · [瓦片加载](../../src/packages/map/src/utils/tileSource.ts)

## 会话、凭据与版本

| 登录后的会话条件 | 网络与持久化行为 |
| --- | --- |
| 普通用户，或 `tilesBeta` 缺失、为空 | 匿名请求正式瓦片。正式资源清单决定公共缓存版本，网络 URL 携带版本摘要。 |
| 当前账号具备 Beta 权限且 `tilesBeta` 非空 | 携带 Cookie 并使用 `cache: 'no-store'`。当前账号的私有缓存版本同时跟踪正式清单和叠加 Beta 配置后实际可见的清单，也支持只发布独立 Beta 底图的配置。 |
| 当前可见清单为空、开发代理使用固定 Cookie，或缓存维护失败 | 保持当前请求身份，在线取图。 |

地图和缓存共用地区底图解析结果。解析器先合并账号可见的配置，再为每个地区应用一层直接继承，保留地区对模板字段的覆盖。清单收集最终的底图编码和扩展名（默认 `png`），去重、排序后计算摘要。缺少有效编码或扩展名的条目跳过持久缓存。多个地区共用同一资源、调整视口或重排配置，都能沿用已缓存的瓦片。[地区解析与摘要](../../src/stores/systemConfigTiles.ts) · [清单回归测试](../../tests/stores/systemConfigTiles.test.ts)

订阅若提供正式或 Beta 的 `提瓦特-base0.code`，该值作为相应范围的附加发布标识。发布方原地覆盖同一路径的图片时，需要同步更新发布标识或更换资源编码，客户端才能识别新图。任一有效资源或发布标识变化后，该缓存范围的全部底图重新按需取图。首次升级到清单版本时也会重建该范围的缓存。[版本计算](../../src/stores/dadian.ts) · [开发配置集成测试](../../tests/api/integration/system-config.test.ts)

账号、Beta 资格或相关版本变化时，会话立即取消旧请求并撤下旧图层。目录维护按顺序完成，只有最新会话可发布。登出、切号、降权或移除 Beta 配置时清理当前图源下原账号的私有目录。未登录或瓦片返回 401 时，页面停止挂载 Deck 场景。重新登录后可恢复。[瓦片会话](../../src/stores/tileSession.ts) · [渲染门禁](../../src/hooks/useMapRenderGate.ts) · [切号与降权测试](../../tests/stores/tileSession.test.ts)

## 一次瓦片读取

1. 没有控制页面的 Service Worker 时可直接读取。存在控制器时，先用 `TILE_BYPASS_PROBE` 确认当前控制器支持瓦片直通，只接受该控制器的 `TILE_BYPASS_ACK`。等待超时后本次请求结束，迟到的确认会触发重试。控制器替换会使上一轮请求失效，防止旧 SW 返回按 URL 共享的瓦片。[控制器握手](../../src/packages/map/src/utils/tileServiceWorker.ts) · [静态资源 SW](./service-worker.md)
2. 加载器用规范化图源、底图编码和坐标查找 OPFS 文件。命中时为当前画布解码位图。缺失、空文件或无法解码时回源一次。服务端层级等于地图缩放级别加 13。开发代理仅改写网络地址，图层和 OPFS 仍使用原图源标识。[瓦片图层](../../src/packages/map/src/core/gsTileLayer.ts) · [加载回归测试](../../tests/map/tileSource.test.ts)
3. 仅将完整的 HTTP 200、`image/*`、非空且成功解码的响应写入 OPFS。写盘失败时仍返回已解码的位图。会话或图层请求取消后丢弃结果并释放刚解码的位图，另一张地图可继续独立读取。

## 清理与升级

OPFS 目录按图源摘要、公共或用户范围、版本摘要、底图和层级组织。换版会清理同范围内的旧版本。维护时遍历各图源，清理缺少有效访问时间或闲置超过 24 小时的用户目录。旧 OPFS 布局和可识别的旧 Cache Storage 瓦片缺少账号与版本信息，升级时予以清理，随后从当前图源重新获取。[目录与生命周期](../../src/packages/map/src/utils/tileCache.ts)

「设置 → 基本信息 → 本地存储」列出公共及当前账号的底图缓存，可按图源、范围、版本和底图清理。清理会更新持久化的版本标记，让仍在取图的其他标签页识别旧写入，避免刚清除的内容被回填。[设置页](../../src/components/AppSettings/modules/dashboard/ModuleDashboard.vue) · [隔离与清理测试](../../tests/map/tileCache.test.ts)
