# 地图实体同步

点位（Marker）、物品（Item）和点位关联（MarkerLink）共用一个 IndexedDB 提交入口。每类资源在当前作用域建立完整基线后，其业务 store 才向列表发布已提交的数据，地图图层和管理页据此更新。WebSocket 提醒可触发局部回读。启动、定时核对、网络恢复、标签页回到前台和断线重连也会触发对账。[同步入口](../../src/stores/mapEntitySync/start.ts) · [恢复用例](../../tests/stores/mapEntityRecovery.test.ts)

## 作用域与提交

作用域由后端地址（含开发代理目标）、账号、角色及可见标记组成。切换作用域时清空内存投影，结束旧订阅。异步操作提交前再次核对会话。数据库升级时清空无法确认归属的旧实体缓存，保留用户存档。实体行按作用域、资源、ID 保存。另表记录当前修订号、各资源基线、在线核对时间、待核对范围、已验证归档页及点位创建回执。[作用域与投影](../../src/stores/mapEntitySync/index.ts) · [数据库定义](../../src/database/db/app.ts)

同一作用域的网络对账排队执行。删除与失效登记可以在等待网络时先行提交。提交事务重读实体和元数据，以读取时的修订号、实体版本和删除记录检查结果，避免迟到的详情或旧归档覆盖新状态。实体、删除标记和同步状态一起落盘后才更新 Pinia。跨标签页优先用 Web Locks 串行化提交。缺少此 API 时由 IndexedDB 读写事务保护提交。其他标签页通过 Dexie `liveQuery` 感知修订号，补读已提交的行。[同步协调器](../../src/stores/mapEntitySync/index.ts) · [提交规则](../../src/stores/mapEntitySync/commit.ts) · [冲突与墓碑用例](../../tests/stores/mapEntityCommit.test.ts)

## 三种资源的对账方式

| 资源 | 默认读取路径 | 完整性与变化处理 |
| --- | --- | --- |
| [点位](../../src/stores/marker.ts) | 冷库或全量更新读取二进制全包，再用在线索引核对 ID、版本与关联组。热库从在线索引找差异，按 ID 分批补详情。 | 缺失或版本落后的详情留待核对。索引可以修正只改变 `linkageId` 的记录。 |
| [物品](../../src/stores/item.ts) | 取得地区列表，每区按接口返回的总数翻页。 | 分页提前结束、总数变化、重复 ID 或跨区歧义都进入待核对范围。有任何地区失败就保留未出现的旧物品，避免把跨区移动当作删除。 |
| [点位关联](../../src/stores/markerLink.ts) | 全量核对读整表。已知变更按通知中的组、端点和本地旧组回读。 | 首次整表导入沿用点位基线。局部变更只补读受影响的端点，把边和端点作为原子批次提交。合法空组或空表可移除旧边。 |

可按资源配置 `VITE_MAP_ENTITY_ARCHIVES`，在目标后端、角色和可见范围完成校验后启用。点位和物品按 MD5 下载分片，关联使用整表摘要及整包。分片通过摘要、解压和字段校验后暂存，重试时可复用。全部就绪后再次核对清单。物品和关联按新旧清单的完整成员集合识别移除，可保留跨页移动的实体。点位归档还需抽样比对在线详情，只用于补齐候选数据。点位是否移除以在线索引为准。归档不可用时走各资源的默认路径，已在线确认的修改与删除受提交规则保护。[归档适配器](../../src/stores/mapEntitySync/archives.ts) · [在线读取](../../src/stores/mapEntitySync/sources.ts) · [归档用例](../../tests/stores/mapEntityArchives.test.ts)

## 创建回执与视图更新

点位创建在发送前将同一作用域下的草稿及标识落盘。收到服务端的新 ID 后立即返回，随后按 ID 异步回读详情。回读失败时继续同步同一 ID。请求结果未知时保留草稿，拦截同一草稿的再次发送，表单可重新核对同坐标且物品重合的点位。设置的「数据库」页可查看待确认创建与各资源核对状态。[创建回执](../../src/stores/mapEntitySync/markerCommands.ts) · [表单核对](../../src/components/MarkerModifyer/hooks/useMarkerCreate.ts) · [创建用例](../../tests/stores/markerCommands.test.ts)

点位管理页将作用域、点位和物品修订号纳入筛选缓存，关联图层订阅关联数据的更新。客户端本地修订号用于区分已观察到的变化。跨资源服务端事务的重放和命令幂等仍属于协议提案。[管理页筛选](../../src/pages/pageMarkerManager/hooks/useMarkerList.ts) · [关联图层](../../src/hooks/useMapLayers/useLinkLayer.ts) · [同步协议提案](../plan/map-entity-sync-protocol.md)
