import type { MarkerVo } from '@/api/alova/globals'
import type { MarkerCommand } from './model'
import { isEntityId } from './model'

// 比较的是提交时间与服务端创建时间，网络恢复时距离提交多久不影响核对。
const CREATE_TIME_TOLERANCE = 5 * 60 * 1000

const axis = (value: string) => (value.trim() ? Number(value) : Number.NaN)

function* markersAtPosition(draft: MarkerVo, markers: Iterable<MarkerVo>) {
  if (typeof draft.position !== 'string') return
  const parts = draft.position.split(',').map(axis)
  if (parts.length !== 2 || !parts.every(Number.isFinite)) return
  const [x, y] = parts
  for (const marker of markers) {
    const { id, position } = marker
    if (!isEntityId(id) || typeof position !== 'string') continue
    // 扫描全部点位时先比较横坐标，避免为每一行分配坐标数组。
    const comma = position.indexOf(',')
    if (comma < 1 || axis(position.slice(0, comma)) !== x) continue
    if (axis(position.slice(comma + 1)) === y) yield { id, marker }
  }
}

/** 提交前记录同坐标下的全部点位，避免把随后修改的旧点位误判为新增。 */
export function existingPositionIds(draft: MarkerVo, markers: Iterable<MarkerVo>): number[] {
  return Array.from(markersAtPosition(draft, markers), ({ id }) => id)
}

function itemSignature(items: MarkerVo['itemList']) {
  if (!Array.isArray(items) || !items.length) return
  const entries: string[] = []
  for (const item of items) {
    const { itemId, count } = item ?? {}
    if (!isEntityId(itemId) || count == null || !Number.isSafeInteger(count) || count < 0) return
    entries.push(`${itemId}:${count}`)
  }
  return entries.sort().join(',')
}

const normalize = (text?: string) => (typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : '')

/** 仅使用发送时保存的快照。缺少基线、账号或时间证据的候选留给用户核对。 */
export function matchMarkerCreate(
  command: MarkerCommand,
  markers: Iterable<MarkerVo>,
): { candidates: number[]; matchedId?: number } {
  if (command.status === 'accepted' || command.status === 'failed') return { candidates: [] }
  const { draft, previousIds, userId, createdAt } = command
  const previous = new Set(previousIds)
  const items = itemSignature(draft.itemList)
  const itemIds = new Set(
    Array.isArray(draft.itemList)
      ? draft.itemList.map(item => item?.itemId).filter(isEntityId)
      : [],
  )
  const title = normalize(draft.markerTitle)
  const content = normalize(draft.content)
  const candidates: number[] = []
  let matchedId: number | undefined

  for (const { id, marker } of markersAtPosition(draft, markers)) {
    if (previous.has(id)) continue
    const authors = [marker.creatorId, marker.markerCreatorId].filter(isEntityId)
    if (isEntityId(userId) && authors.some(author => author !== userId)) continue
    // 在线接口返回日期字符串，二进制快照返回毫秒时间戳。
    const delta = Math.abs(new Date(marker.createTime ?? '').getTime() - createdAt)
    if (delta > CREATE_TIME_TOLERANCE) continue

    const sameTitle = Boolean(title.trim()) && title === normalize(marker.markerTitle)
    const sameContent = content === normalize(marker.content)
    const hasCommonItem =
      Array.isArray(marker.itemList)
      && marker.itemList.some(item => isEntityId(item?.itemId) && itemIds.has(item.itemId))
    if (!sameTitle && !(content.trim() && sameContent) && !hasCommonItem) continue
    candidates.push(id)

    if (
      previousIds
      && isEntityId(userId)
      && authors.length
      && Number.isFinite(delta)
      && sameTitle
      && sameContent
      && items
      && items === itemSignature(marker.itemList)
    )
      matchedId = id
  }
  return candidates.length === 1 && matchedId ? { candidates, matchedId } : { candidates }
}
