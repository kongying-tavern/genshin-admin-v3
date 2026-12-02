# 地图窗口工作区

管理页、用户手册和地图工具共享首页的非模态窗口工作区。点位批量操作可以在窗口旁继续框选地图，管理页也可以在窗口内发起模态编辑弹窗。应用启动时创建一个 `WindowContext`，注入 Vue 应用，并把同一个管理器的只读接口交给 AI 桥接。[应用启动](../../src/main.ts) · [首页工作区](../../src/HomePage.vue)

## 窗口归属与生命周期

业务组件用 `useAppWindow` 声明稳定的业务 `key`、权限和回调。每次创建句柄时分配独立的实例 `id`，同一句柄关闭再打开沿用该 id。工作区负责栈序、激活和布局，宿主负责测量地图容器、注册内容与浮层挂点。业务组件通过 Teleport 渲染到挂点，仍持有自己的表单、任务和依赖注入上下文。[业务句柄](../../src/components/AppWindow/hooks/useAppWindow.ts) · [窗口宿主](../../src/components/AppWindow/AppWindowProvider.vue) · [内容传送](../../src/components/AppWindow/components/WindowTeleporter.vue)

- **打开。** `open()` 先预留栈位，再检查权限与打开守卫。同一实例的并发请求共用结果，成功打开时已有有效的工作区尺寸和内容挂点，异步页面可继续加载。地图任务可用它保留画布焦点。管理入口用 `show(event)` 显示、恢复并聚焦窗口，同时记录发起控件。
- **普通关闭。** `close()` 等待同步或异步的 `beforeClose`。守卫拒绝或抛错时保留窗口。允许关闭时移除实例，在会话内为该句柄记住布局，调用一次 `onClosed(reason)` 收尾。关闭期间再次打开会等待收尾完成。
- **处置。** 所有者卸载或撤权时处置对应实例，登出、切换账号或工作区卸载时清理整个工作区。处置直接释放窗口、布局缓存及待打开请求。每次打开携带独立的 `generation`，旧挂点和迟到回调无法重新打开已释放的窗口。[生命周期实现](../../src/components/AppWindow/core/WindowContext.ts) · [并发与清理测试](../../tests/components/AppWindow/WindowContext.test.ts)

业务收尾按原因处理。点位关联在提交期间通过守卫拒绝普通关闭，结束后发出任务清理事件。批量操作在关闭时释放地图任务，附加图层窗口仅在用户主动关闭时回写显示偏好。[点位关联](../../src/components/AppStateBar/components/MarkerLink/hooks/useLinkWindow.ts) · [批量操作](../../src/components/MapMarkerTweakController/hooks/useMultiSelect.ts) · [附加图层](../../src/components/AppStateBar/components/SwitchOverlay.vue)

## 布局与输入

窗口的位置和尺寸以地图宿主左上角为原点，单位为 CSS 像素。管理器保存常规矩形，根据工作区的有效尺寸约束显示范围。最大化占满工作区，容器临时缩小后可还原用户布局。最小化独立于常规或最大化状态，面板进入底部浮动任务栏，业务内容和 iframe 继续挂载。恢复时沿用原来的显示状态。置顶只改变层级，面板的 DOM 顺序按创建次序保持稳定。[几何计算](../../src/components/AppWindow/core/geometry.ts) · [浮动任务栏](../../src/components/AppWindow/components/WindowTaskbar.vue)

面板用 `transform` 平移到工作区坐标，拖动预览只更新位移。最大化、最小化与还原动画在目标位置的位移上叠加平移和缩放，使动画结束时的面板与目标矩形对齐。[窗口面板](../../src/components/AppWindow/components/WindowPanel.vue) · [状态切换动画](../../src/components/AppWindow/hooks/useWindowMotion.ts)

标题拖动和八向缩放共用单指针操作，抬起时提交矩形，取消、失去捕获或出现模态弹窗时丢弃预览。窗口菜单也支持用方向键或按钮调整几何。窗口激活后保留内容焦点，点回画布可清除活动窗口。关闭有焦点的窗口时，优先恢复发起控件，其次选择最近可聚焦的窗口，最后回到地图。登录、全局弹窗和公告显示期间暂停背景窗口激活。[输入处理](../../src/components/AppWindow/hooks/useWindowOperation.ts) · [焦点管理](../../src/components/AppWindow/hooks/windowWorkspace.ts) · [工作区交互测试](../../tests/components/AppWindow/Workspace.test.ts)

窗口内的浮层优先使用本窗口的浮层挂点。必须挂到页面级节点的下拉菜单通过所属实例的标识关联到原窗口，窗口失活时收起。[浮层挂点与下拉菜单](../../src/components/AppWindow/hooks/useWindowPopup.ts)

## 管理入口与 AI 桥接

新增管理窗口时，在侧栏定义中登记业务 key、名称、图标、组件及权限。菜单和 `window.<key>` 句柄共用同一权限判断。AI 使用业务 key 打开窗口，快照中的 `ui.windows[].id` 标识运行实例。最小化仍算打开，`size` 和 `translate` 表示受当前工作区约束的常规矩形。关闭守卫拒绝时句柄返回 `closed: false`。名称列表变化才触发 `window:change`，拖动和置顶不会触发该事件。[管理窗口定义](../../src/components/AppSiderMenu/windowOptions.ts) · [句柄适配](../../src/components/AppSiderMenu/windowCapabilities.ts) · [桥接协议](../ai-bridge.md) · [契约测试](../../tests/ai/windows.test.ts)
