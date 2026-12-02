# WebSocket 通信诊断

「设置 → 网络」将一次通信拆成当前页面、浏览器后台（Worker）和服务器三端的步骤。页面接入失败、服务器超时和业务详情读取失败可以分别定位。采集随连接运行，关闭设置后仍可在同一账号下回看。

## 连接和送达

- 页面以 `attach/init` 确认与 Worker 的通道，再用当前凭证打开 Socket.IO 连接。SharedWorker 按服务器地址、路径、账号和令牌复用连接，每个页面有独立端口。浏览器缺少 SharedWorker 时，普通 Worker 使用相同的端口处理逻辑。凭证变化后，页面按绑定编号丢弃旧连接的状态和推送。[页面接入](../../src/stores/socket/hooks/useSocket.ts) · [Worker 连接与端口](../../src/worker/webSocket/socket.worker.ts)
- Worker 为每次建连分配连接编号，为每次推送分配通信编号。后台记录「收到推送」及「解析完成」或「解析失败」的步骤。解析成功后，它将通信编号和业务事件一同转交各页。每页记录接收步骤、回传回执，并在实际业务回调中追加回读、缺失、失败或分发结果。多个点位推送即使合并成一次批量回读，也按各自的 ID 和通信编号记录结果。[实体同步事件处理](../../src/stores/mapEntitySync/start.ts) · [批量回读用例](../../tests/stores/mapEntityRecovery.test.ts)
- 本地心跳检测单个页面端口。远端检测随实际连接运行，共享同一连接的标签页收到同一轮结果。刚接入的页面可取得该连接最近一次样本和原测量时间。页面回执超时时，已记录的页面接收证据保留，两步可以同时出现在时间线上。[Worker 端口协议](../../src/worker/webSocket/socket.worker.ts)

## 响应时延

远端连接建立后立即发送一次 `rttcheck`。Worker 同时只等待一个编号，时限为 10 秒。收到匹配回包或超时后，间隔 30 秒再测。重连会分配新编号并结束旧轮次。迟到回包可补记到旧记录，当前样本仍属于当前连接和轮次。[检测配置](../../src/configs/websocket.ts) · [远端检测循环](../../src/worker/webSocket/remote-connection.ts)

**网络往返耗时 = Worker 单调时钟测得的收发总耗时 − 服务器收发时间戳之差。** 例如总用时 46 ms、服务器处理 4 ms，面板显示 42 ms。两端分别相减，无需校准两台设备的时钟。服务器处理耗时缺失、为负或超过总用时时，只能确认收到回复及检测总用时。页面分别呈现待测、超时、无有效样本和最近一次成功值。[时延计算](../../src/worker/webSocket/remote-connection.ts) · [面板取值](../../src/components/AppSettings/modules/network/NetworkDiagnostics.vue)

## 存储和历史回看

Worker 与页面各自提交新增步骤。每次写入都在一个 Dexie 读写事务内按通信编号读取并合并现有记录，按页面及步骤标识去重。`websocket.diagnostics` 只保存步骤、结果、原因和耗时等诊断字段。每个账号分别保留最近 100 条已结束普通记录和 50 条已结束异常记录。异常恢复后追加恢复时间，原始失败仍可追溯。诊断写入失败会提示记录可能不完整，业务消息继续分发。旧 `websocket.logs` 表保留，状态栏的业务历史单独写入 `AppData.websocketEvents`。[诊断表](../../src/database/websocket/index.ts) · [合并与保留规则](../../src/database/websocket/diagnostics.ts) · [业务事件历史](../../src/stores/socket/hooks/useMessageList.ts)

面板订阅当前账号的摘要，展开后读取最近 100 条往来，并单独订阅已选记录。默认选最近异常，没有异常时选最新记录。连续正常检测在列表中合并，查看详情期间新记录不会切换选中项。三列时间线优先展示本页分支，实线表示已有接收证据，虚线表示仅确认已发起。[时序图](../../src/components/AppSettings/modules/network/DiagnosticTimeline.vue) · [历史选择用例](../../tests/components/NetworkDiagnostics.test.ts)
