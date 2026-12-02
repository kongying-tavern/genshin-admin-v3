# 地图系统配置查看器

「设置 → 地图 → 查看配置」可以按地区核对地图实际使用的底图、坐标、叠层与点位扩展，并追溯到 `system.json` 的原文字段。查看器在设置页内打开。所选地区、视图及展开状态保存在组件内，浏览期间主地图的视口和账号偏好保持原值。返回地图设置后，焦点回到「查看配置」。[设置入口](../../src/components/AppSettings/modules/ModuleMapSetting.vue) · [查看器组件](../../src/components/AppSettings/modules/map-config/MapConfigViewer.vue)

## 配置来源与可见范围

订阅归档和开发者加载的本地 JSON 都由 `useDadianStore` 发布原文与摘要。订阅用归档字节计算 SHA-256，本地配置校验通过后用文件字节计算摘要。加载期间以修订序号识别过期结果，旧请求无法覆盖已生效的新配置。[配置加载](../../src/stores/dadian.ts)

查看器从运行时的底图、叠层和点位扩展 store 取得生效值与来源。地区代码用于关联可见地区和已解析的底图，因此共用一张底图的地区仍可单独检查。初次进入优先选择主地图所在地区，其次取第一个可见且有底图配置的地区。全局资源直接读取配置中的 `application` 和 `editor`，地区列表尚未加载时也可浏览头像、名片、字体、快捷输入、特殊刷新时间和公告文本。[视图模型](../../src/components/AppSettings/modules/map-config/useMapConfigViewer.ts) · [资源分组](../../src/components/AppSettings/modules/map-config/model.ts)

Beta 权限同时控制解析输入、原文片段和版本显示。权限变化时重新计算可见地区及其详情，已无权查看的地区会退出选择。配置摘要、Beta 权限或选区变化都会清除叠层选中项和已展开的原文。[权限切换与配置重载测试](../../tests/components/MapConfigViewer.test.ts)

### 地图资源清单

「地图资源清单」列出 OPFS 参与版本计算的底图编码和格式，显示当前清单的资源数和资源摘要。每行可展开查看引用该资源的地区。多个地区共用同一编码和格式时只占一行，地区名称尚未加载时仍可按地区代码查看。普通账号查看正式清单；有 Beta 权限且配置已下发时，默认显示叠加 Beta 后的生效清单，也可切换查看正式清单。[清单组件](../../src/components/AppSettings/modules/map-config/MapConfigTileManifest.vue) · [OPFS 版本规则](./tile-cache-opfs.md)

## 从配置原文到地图坐标

底图解析先合并正式配置与当前角色可见的 Beta 配置，再用一层直接引用的 `extend` 模板补足地区字段。合并写入新对象，各地区的解析顺序不会污染原文。查看器保留地区和模板的原始片段，按字段标明生效值来自哪个 JSON 路径、内置地区配置或代码默认值。[底图解析](../../src/stores/systemConfigTiles.ts) · [模板与来源测试](../../tests/stores/systemConfigTiles.test.ts)

| 含义 | 换算规则 |
| --- | --- |
| 点位原点 | `tiles[地区].center` 是点位坐标 `[0, 0]` 对应的地图坐标。 |
| 初始视口 | 点位坐标依次取有效的内置地区 `target`、合并后的 `settings.center`、默认值 `[0, 0]`。加上点位原点后得到地图坐标，缩放取 `settings.zoom`，缺省为 0。 |
| 底图边界 | 左上角为 `tilesOffset`，右下角为 `tilesOffset + size`。宽或高无效时仍可查看字段和来源。 |
| 叠层边界 | 按分片、图层项、分组回退取得点位边界。两个端点分别加上地区点位原点得到地图边界。缺少边界或有效原点时，详情给出原因。 |

例如，若希穆兰卡的点位原点为 `[3568, 6286]`，视口中心为 `[500, -2211]`，地图会定位到 `[4068, 4075]`。叠层沿用相同的坐标换算，浏览分组或分片时可同时核对两套边界及其来源。[坐标换算](../../src/packages/map/src/utils/mapCoordinates.ts) · [叠层与点位扩展解析](../../src/stores/systemConfigLayers.ts) · [叠层回归用例](../../tests/stores/systemConfigLayers.test.ts)
