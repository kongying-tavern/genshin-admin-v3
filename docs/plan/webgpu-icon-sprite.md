# 图标精灵图的 WebGPU 渲染与精确像素去重

基线为 `dev@0a905a11`。计划分两期交付。第一期将标签精灵图的缩放和合成迁入 Worker 内的 WebGPU，验收画质与兼容性。第二期用 WGSL Compute Shader 合并相同图块，去重阶段零像素回读，每轮只向 Worker 返回一次槽位表。两期均沿用 PNG 和 `positionList: { ids, pos }[]` 输出契约。[标签精灵图 Worker](../../src/worker/tagSpriteRenderer/renderer.worker.ts) · [输出类型](../../src/database/types/cache.d.ts)

## 现有链路与去重位置

图标列表先按 URL 分组，每个不同 URL 请求、解码一次。标签 Worker 预留第 0 格给 `unknown.webp`，将加载失败的 ID 指向该格；成功图片按 `contain` 居中绘制到透明的 64 × 64 格子，默认格间距为 2 px。目前“检测重复图片”日志之后直接按格数排版，并未比较图像内容。并发请求按完成顺序返回，因此冷重建的格子顺序可能变化。[刷新入口](../../src/stores/hooks/useIconTextureRender.ts) · [并发收集](../../src/utils/limitPromiseAll.ts) · [缩放几何](../../src/utils/getObjectFitSize.ts)

去重单位选用**缩放后、圆形裁剪前的完整 64 × 64 标签图块**，包含透明留白，排除格间距。后台列表和弹窗用 CSS 坐标展示整个方形标签，四角存在差异的两张图需要各自保留。点位 Worker 按 `positionList` 每组绘制一次，将同组所有 ID 映射到同一坐标，状态边框和地下标记另占纹理位置供地图叠加。上游每合并一格，点位图就少绘制一次。地图继续消费第二级 PNG 和映射。[后台标签组件](../../src/components/AppIconTagRenderer.vue) · [点位精灵图 Worker](../../src/worker/markerSpriteRenderer/renderer.worker.ts) · [地图图层入口](../../src/hooks/useMapLayers/useMarkerLayer.ts)

## 第一期：迁移标签渲染，按 URL 排版

1. **缓存与设备。** 先查可用的精灵图缓存，冷构建才在 Dedicated Worker 中申请适配器和设备。沿用现有 URL 处理、并发下载与解码。无安全上下文、缺少 WebGPU、申请失败或中途设备丢失时，走 Canvas2D 路径重建本轮结果。[WebGPU Worker 接口](https://www.w3.org/TR/webgpu/#navigator-gpu)
2. **像素约定。** 复用现有 `contain` 几何，固定 sRGB、RGBA8 和预乘 alpha，完全透明的像素清为零。使透明留白、居中位置和格间距与现有消费者一致。对大比例缩小先验证分级预过滤再采样，同时检查细线、透明边缘及横竖长图。记录最终采用的采样策略并纳入缓存版本。[WebGPU 图像颜色转换](https://www.w3.org/TR/webgpu/#dictdef-gpucopyexternalimagedestinfo)
3. **布局与资源。** 第 0 格恒为占位图，即使没有失败 ID 也保留。其余 URL 组按最小图标 ID 排序，组内 ID 升序。分批上传和释放已消费的原始位图，按设备限制规划暂存纹理与最终图集；分别校验标签图的设备尺寸和点位图既有的 WebGL 纹理上限。完成后导出 PNG，成套发布纹理与映射。

本机 Chrome 158、NVIDIA 适配器的 Worker 实验已跑通图像上传、绘制和 PNG 导出。与现有 Canvas2D 比较，64 × 64 的占位图在单次双线性采样下完全一致；800 × 800 的 `qiliangliang.png` 缩为 64 × 64 时，按预乘 RGBA 比较，有 955 个像素不同，其中 765 个像素至少有一个通道相差超过 8/255。这组样本用于检验采样策略；跨后端画质按实际素材对照验收，第二期在同一后端内始终按精确像素判等。[占位图](../../public/icons/unknown.webp) · [大尺寸样本](../../public/icons/qiliangliang.png)

## 第二期：GPU 内精确去重，一次回读槽位表

| 顺序 | 数据与操作 |
| --- | --- |
| 1. 保留标准图块 | 为占位图及每个成功 URL 分配稳定输入序号，将第一期实际渲染出的 RGBA8 图块保存在 GPU 暂存页中。分批上传时保留跨页图块的寻址信息，使不同批次可以互相去重。 |
| 2. 计算并组织指纹 | 每个工作组读取一块的 4,096 个像素，计算对像素位置敏感的指纹。按指纹和稳定输入序号在 GPU 上组织候选。指纹仅用于减少精确比较次数。 |
| 3. 核对碰撞 | 同指纹的输入与桶内最早的代表逐像素比较全部 RGBA8 通道。完全相等才共享代表；有差异则继续检查该桶其他代表，找不到时自成一组。占位图优先作为其像素组的代表。 |
| 4. 生成槽位 | 对代表标记做前缀和，给每个输入写出连续的 `slotIndex`，占位图固定为 0。指纹、精确比较和分配槽位使用前后有序的 dispatch，跨工作组的依赖由 dispatch 顺序表达。 |
| 5. 一次回读并打包 | 将 `uniqueCount` 和每个输入的一个 `u32 slotIndex` 一次读回 Worker。按唯一数创建最终尺寸的图集，在 GPU 上原样复制每个代表图块。Worker 将原有 URL 分组的 ID 展开到对应槽位，生成 `positionList`，再导出 PNG。 |

设输入槽数为 N（含占位），则回读量为 `4 × (N + 1)` 字节。1,000 槽只需 4,004 字节，全量 RGBA8 图块则为 15.625 MiB。像素、指纹和候选比较结果均留在 GPU。CPU 端的 CSS 和点位 Worker 需要最终坐标，因此保留这一次元数据回读。PNG 编码由浏览器执行，其内部数据搬运和耗时单独统计。Canvas2D 回退路径在 Worker 内也按其实际渲染的图块做精确比较，并沿用相同的槽位与排序规则。[坐标索引](../../src/stores/hooks/useIconTextureRender.ts) · [点位 Worker 输入](../../src/stores/hooks/useMarkerTextureRender.ts) · [WGSL 同步语义](https://www.w3.org/TR/WGSL/#workgroupBarrier-builtin)

本机的 Compute Shader 实验将 6 个图块的指纹强制设为相同，其中包含重复图块、仅一个像素的 RGB 不同和仅一个像素的 alpha 不同。结果得到 4 个唯一槽，映射为 `[0, 1, 1, 2, 3, 2]`，只回读了 28 字节元数据。实验验证了碰撞处理和回读边界；生产图标的重复率、峰值内存和端到端耗时仍待实测。

## 缓存与连续刷新

- **标签缓存。** 现有签名取自按 ID 排序的 ID、URL 列表，另检查缓存版本。两期各自更新版本，让签名覆盖影响结果的输入、尺寸、间距、采样和去重策略。有资源临时加载失败时，可以展示占位图，后续刷新仍需重试失败来源。[标签缓存](../../src/worker/tagSpriteRenderer/renderer.worker.ts)
- **点位缓存。** 现有校验比较标签 PNG 摘要、尺寸和映射键数，然后返回缓存中的旧映射。即使 PNG 相同，同图的 ID 也可能从 `[101, 102]` 换成 `[101, 103]`。将有序 `positionList`、点位样式和算法版本纳入签名，使缓存命中同时保证像素和 ID 归属有效。[点位缓存](../../src/worker/markerSpriteRenderer/renderer.worker.ts)
- **刷新代次与占位。** 两级异步刷新都按代次成套提交纹理与映射，较早的任务不得覆盖新结果或清掉新缓存。地图目前按点位纹理坐标 `(0, 64)` 寻找占位 ID 并在模块级记忆；更换映射时重新解析，覆盖首格无 ID、请求失败以及恢复成功三种情况。[图标刷新](../../src/stores/icon.ts) · [点位刷新](../../src/stores/hooks/useMarkerTextureRender.ts) · [地图占位查找](../../src/packages/map/src/core/gsMarkerLayer/gsMarkerLayer.ts)

## 验收

| 阶段 | 场景与通过条件 |
| --- | --- |
| 第一期画质与兼容 | 对照 Canvas2D 检查原尺寸、大比例缩小、横竖长图、半透明细线和透明角落。验证 PNG 解码、后台方形标签、地图点位及其状态图层；测试无适配器、设备丢失和热缓存命中。 |
| 第二期精确性 | 不同 URL、不同文件编码但标准像素相同时共槽；像素位置、单像素 RGB、alpha 或可见四角有差异时分槽。覆盖强制哈希碰撞、跨批重复、空列表、全重复和全唯一。GPU 主路径每轮只回读一次槽位表，结果按 ID 与精确比较的参考实现核对。 |
| 两级一致性 | 打乱下载完成顺序后分组和坐标仍一致。PNG 相同但 ID 替换或交换时，两级映射均指向当轮结果。请求或解码失败的 ID 共用首格，可重试恢复；非法 URL 在进入 Worker 前过滤，由 UI 显示缺图占位。连续编辑或渲染失败时，界面显示最近成功的一整套纹理与映射。 |
| 性能与收益 | 分别记录冷构建和热缓存耗时、唯一 URL 数、唯一像素槽数、两级图集尺寸、PNG 字节数和峰值内存。拆分下载、解码、缩放、GPU 去重、元数据回读、复制及 PNG 编码。不同 URL 在冷构建时仍各需请求和解码；只有跨过网格边长阈值，物理图集才缩小。 |
