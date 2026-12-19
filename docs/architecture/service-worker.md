# Service Worker 静态资源缓存

主 Service Worker 用 Cache Storage 复用字体、图标和普通图片请求。主应用管理的[叠层资源](./overlay-resources.md)通过匿名脚本请求直通，使用独立的 IndexedDB 缓存。底图瓦片由地图包管理，因为同一瓦片 URL 可能随账号返回不同水印。SW 在匹配静态资源和记录日志之前放行图源与开发代理的瓦片请求，并向发起探测的页面确认直通。[SW 入口](../../src/worker/service/service.worker.ts) · [瓦片会话与 OPFS](./tile-cache-opfs.md)

## 请求边界与诊断

SW 只接管符合资源规则的 HTTP(S) GET。字体由请求的 `destination` 识别。图像请求和通过脚本获取的图片按路径或主机分类，`/d/underground/` 归入附加图层，`oss.` 主机或 `/icons/` 路径归入图标。API、导航、回环地址、带认证头或 Range 的请求、携带跨域凭据的请求，以及 `Request.cache` 为 `no-store` 或 `only-if-cached` 的请求，均交给浏览器处理。[请求与响应策略](../../src/worker/service/utils/static-resource-policy.ts)

对于附加图层，`destination` 为空且 `credentials` 为 `omit` 的脚本请求也直接放行，兼容开发者工具改写缓存模式的情况。普通图片元素及默认凭据模式的旧页面仍可使用原来的 SW 缓存。旧库可在「基本信息 → 本地存储」中清理。

资源诊断只投递给 `event.clientId` 指向的窗口。请求来自图集渲染线程、没有客户端标识或窗口投递失败时，错误写入 SW 自己的控制台。SW 也在该控制台输出安装和激活摘要，以及自动或手动清理缓存的失败原因。两处日志均不输出请求 URL、查询串、响应正文或原始异常消息，避免泄露凭据。[日志投递](../../src/worker/service/utils/service-worker-logger.ts)

排障时先看资源类别和失败的操作。收到 HTTP 4xx、5xx 时，`network` 日志会带上状态码。浏览器拒绝请求时，`fetch-error` 记录已知异常名和排查建议。仅凭 `TypeError` 无法确定是否为跨域问题，需在浏览器网络面板核对请求、代理和响应头。成功回退到过期缓存及请求取消分别记为 `stale` 和 `cancelled`，均为普通信息。

开发时，图集和页面在发起请求前就会转换[本地图片代理](../../README.md#本地图片代理)地址，首次打开页面时也能加载。回环地址仍由浏览器直通。图集独立记录网络、HTTP、传输和解码故障，每次绘制只汇总一条日志，列出失败数和部分图标 ID。加载失败的图标共用第 0 格占位图，本轮图集仅在内存中使用，下次渲染再试。图集缓存版本已升至 2，旧版可能包含失败占位图的缓存会自动重建。[图集渲染](../../src/worker/tagSpriteRenderer/renderer.worker.ts)

## 读取与回源

| 条件 | 页面得到的响应 |
| --- | --- |
| 普通请求命中新鲜条目 | 直接返回缓存。按 `max-age` 或 `Expires`，结合 `Date`、`Age` 判断新鲜度。在没有显式寿命、也没有重新验证要求时，按内容摘要命名的图标可长期复用。 |
| 条目缺失、过期、寿命不明，或请求指定 `reload`、`no-cache` | 用原始 `Request` 回源一次，保留调用方的 HTTP 缓存模式、查询串与请求头。原始请求也是新库的缓存键，浏览器据此匹配 `Vary` 变体。 |
| 回源失败 | 普通请求可回退到合法旧副本。显式刷新、请求取消、响应指令要求重新验证或没有可用副本时，SW 用 `Response.error()` 让调用方收到网络失败，避免 `respondWith` 的 Promise 被拒绝。服务器实际返回的 HTTP 响应原样传给页面。 |

只有完整、可读、类型匹配的 200 响应可写入。图像要求 `image/*`，字体兼容 `application/octet-stream`。部分内容、私有或禁止存储的响应、可见的 `Vary: *` 或按凭据区分的响应均跳过写入。后台写入使用响应克隆，并通过 `event.waitUntil` 登记。缓存读取或回填失败时，页面仍可取得成功的网络响应。服务器撤回资源或声明禁止存储时，SW 尝试删除旧副本。[缓存读写](../../src/worker/service/utils/static-resource-cache.ts) · [响应与故障回归测试](../../tests/worker/serviceWorkerFontCache.test.ts)

## 升级与手动清理

v4 库名包含应用标记、注册作用域、资源类别、版本、类型和请求模式。激活时只清理属于本应用与当前作用域的已知旧格式，即使枚举失败也继续接管页面。对于没有应用标记的 v3 库，只有根作用域兼容精确匹配的旧库名。旧版以 URL 字符串为键，缺少变体请求头，因此只有能确认无 `Vary` 且符合当前策略的条目才能复用。迁入新库成功后才删除旧条目。[库名归属](../../src/worker/service/utils/static-cache-name.ts) · [升级测试](../../tests/worker/staticCacheName.test.ts)

设置中的「本地存储」与 SW 共用库名识别规则。用户清理时，页面把库名交给活动 SW。SW 使同类在途请求的旧回填失效，等已登记的写入结束，再删除对应的 v4 库与可识别的 v3 条目。清理失败的选项保留勾选，便于重试。[设置页](../../src/components/AppSettings/modules/dashboard/ModuleDashboard.vue) · [清理消息](../../src/components/AppSettings/modules/dashboard/staticCacheClear.ts)
