# 叠层资源

「设置 → 叠层资源」优先显示当前可见的图片。可按楼层、文件名或地区搜索，再按状态筛选。下拉选项的数量随搜索结果变化，只统计当前配置中的图片。底部的本地缓存统计还包含当前作用域中已退出配置的历史缓存。[设置面板](../../src/components/AppSettings/modules/ModuleOverlayResources.vue)

列表显示图层名称、地区、大小和加载状态。搜索命中文件名时，第二行显示文件名。加载异常时可查看失败原因与重试倒计时。点击行末的「…」查看完整文件名、地区、缓存时间和尝试次数，也可以暂停自动重试或清除单项缓存。[资源详情](../../src/components/AppSettings/components/OverlayResourceDetails.vue)

## 从分片到图片

主地图和选址小地图共享[资源仓库](../../src/stores/overlayResources/index.ts)。地图配置决定哪些分片可见，同一张图片可以关联多个分片或地区。管理器只发布解码完成的可见图片。两个 Deck 实例独立创建纹理，沿用底图型分片、遮罩、普通分片的渲染顺序。切换楼层或释放会话后，管理器归还不再使用的对象 URL。[地图接入](../../src/hooks/useMapLayers/index.ts) · [GSOverlayer](../../src/packages/map/src/core/gsOverlayer.ts)

每次下载都从配置中的 HTTP(S) 地址开始，使用匿名 CORS 请求和 `cache: 'no-store'`。浏览器跟随跳转，管理器不保存或重用响应里的临时签名 URL。收到 200 后继续读取完整正文，转为 Blob 并用 `HTMLImageElement.decode()` 验证。校验成功后才允许写入本地缓存。刷新期间旧图片继续显示，新图就绪后再替换。[下载与解码](../../src/stores/overlayResources/source.ts) · [SW 直通](./service-worker.md)

## 悬停与定位

仅主地图已显示的普通叠层参与 `picking:hover`。片元着色器在写入拾取色前丢弃透明像素，下方楼层仍可命中。高亮在原绘制顺序中混合同一楼层所有分片的 RGB，保留透明度和上层遮挡。点位与关联连线优先响应，叠层不参与点击、拖动和主动拾取查询。选址小地图、底图型叠层及遮罩不启用此功能。[拾取与高亮](../../src/packages/map/src/core/gsOverlayer.ts) · [浏览器回归](../../tests/e2e/overlayPicking.spec.ts)

悬停地图内容时显示分组、楼层名称，并连到控制器中的对应行。控制器收起时连到入口，跨地区时显示临时提示，保留当前地区选择。反向悬停控制器中已显示的楼层也能定位地图区域。方向标记按已加载分片的矩形范围判断越界，点击后尽量避开控制器并居中整个楼层，必要时缩小。离开楼层后为前往按钮保留原目标 1.6 秒，期间高亮和文字继续跟随当前命中。[悬停状态](../../src/components/MapOverlayController/overlayHover.ts) · [连线和导航](../../src/components/MapOverlayController/OverlayHoverGuide.vue) · [视口计算](../../src/components/MapOverlayController/overlayGeometry.ts)

## 队列与控制

- 默认只自动请求可见项。「预加载全部」将尚未缓存的其余图片加入队列，关闭设置页后继续运行。总并发上限为 5，后台最多同时处理 2 项，可见项优先于单项手动加载和批量预加载。
- 「暂停后台」会取消正在进行的批量后台请求并保留任务，恢复后重新调度。可见项与单项手动请求仍会进行。单独暂停的项目需手动恢复。关闭页面或切换配置后重建队列。
- 每次回源和解码限时 30 秒。断流、超时、空正文、解码失败、HTTP 408、425、429 和 5xx 会依次等待 2、4、8、16、32 秒，此后每隔 60 秒继续重试。明确的其他 HTTP 错误和非图片响应等待手动重试。地址无效时需修正配置。
- 离线时仍能读取本地图片，缺失的图片等待联网。缓存解码失败时删除损坏的记录再回源。自动重试不占用等待期间的并发名额。

## 本地存储与清理

独立的 IndexedDB 库 `OverlayResources` 按 API 地址、账号、角色和 Beta 权限隔离。缓存身份取自配置 URL，每个路径段解码一次再统一编码，保留主机、查询串和路径分隔符的语义，忽略片段标识。数据库只保存作用域与地址的摘要、图片 Blob、大小及写入时间。读取列表只扫描元信息索引。[持久化实现](../../src/stores/overlayResources/cache.ts)

同一配置地址长期复用已验证的副本。图源原址换图时可点「刷新」，也可以通过配置地址的版本参数切换。服务器禁止存储、私有或要求重新验证的响应不写入磁盘。存储不可用时，当前可见图仍能显示。

单项清除或清空会阻止旧任务回填，等已登记的写入结束后删除对应记录。当前可见的图片保留到离开该楼层，之后再进入会重新加载。清空同时停止本页的后台预加载，不删除其他账号和权限范围的数据。多个标签页有各自的队列和内存副本。

[任务调度](../../src/stores/overlayResources/manager.ts) · [断流及竞态回归](../../tests/stores/overlayResources.test.ts) · [浏览器缓存与隔离验收](../../tests/e2e/overlayResources.spec.ts)
