import type { MarkerVo } from '@/api/alova/globals'
import type { MapEntitySync } from './index'
import type { MarkerCommand } from './model'
import Apis, { ApiResponseError } from '@/api/alova'
import db from '@/database'
import { canDismissMarkerCreate, isEntityId, jsonKey, MARKER_CREATE_WAIT_MS } from './model'

export class MarkerCreateUnconfirmed extends Error {
  constructor(
    readonly mutationId: string,
    cause?: unknown,
  ) {
    super('点位创建结果待确认，草稿已保留，可继续添加其他点位。【请勿刷新或关闭页面】', { cause })
  }
}

interface CreateOptions {
  userId?: number
  previousIds?: number[]
  restored?: MarkerCommand
  onLateResult?: (command: MarkerCommand) => void
}

async function requestId(draft: MarkerVo) {
  try {
    const { data } = await Apis.marker.createMarker({ data: draft })
    if (!isEntityId(data)) throw new Error('服务器未返回新点位 ID')
    return { id: data }
  } catch (cause) {
    return { cause }
  }
}

export async function sendMarkerCreate(
  sync: Pick<MapEntitySync, 'assertCurrent' | 'reportError'>,
  session: ReturnType<MapEntitySync['current']>,
  form: MarkerVo,
  options: CreateOptions = {},
) {
  const body = jsonKey(form)
  // 上传重试可能返回不同的图片 URL，持续跟踪同一份点位草稿。
  const keyData = new TextEncoder().encode(jsonKey({ ...form, picture: undefined }))
  const key = new Uint8Array(await crypto.subtle.digest('SHA-256', keyData)).reduce(
    (hex, value) => hex + value.toString(16).padStart(2, '0'),
    '',
  )
  const table = db.mapMarkerCommand
  const command = await db.transaction('rw', table, async () => {
    sync.assertCurrent(session)
    const { restored } = options
    // 用户仅打开或取消恢复表单时保留草稿，直到再次点击提交才替换。
    const original = restored && (await table.get([session.scope, restored.key]))
    if (restored) {
      if (
        restored.scope !== session.scope
        || original?.mutationId !== restored.mutationId
        || !canDismissMarkerCreate(original, Date.now())
      )
        throw new Error('草稿状态已变更，请重新核对点位')
    }
    const previous = await table.get([session.scope, key])
    if (previous && previous.status !== 'failed' && previous.mutationId !== restored?.mutationId)
      return { record: previous, send: false }
    const record: MarkerCommand = {
      scope: session.scope,
      key,
      mutationId: crypto.randomUUID(),
      status: 'sending',
      createdAt: Date.now(),
      draft: JSON.parse(body) as MarkerVo,
      userId: options.userId,
      previousIds: options.previousIds,
    }
    if (restored && restored.key !== key) await table.delete([session.scope, restored.key])
    await table.put(record)
    sync.assertCurrent(session)
    return { record, send: true, original }
  })
  const { record } = command
  if (!command.send) {
    if (record.markerId) return record
    throw new MarkerCreateUnconfirmed(record.mutationId)
  }

  // 同一草稿可能已被推送核对、人工处理或重新提交，迟到的响应不能覆盖新命令。
  const save = (next?: MarkerCommand) =>
    db
      .transaction('rw', table, async () => {
        const current = await table.get([record.scope, key])
        if (current && current.mutationId !== record.mutationId) return false
        if (!current && next?.status !== 'failed') return false
        if (next)
          await table.put({ ...next, previousIds: current?.previousIds ?? next.previousIds })
        else {
          await table.delete([record.scope, key])
          // 恢复后立即被拒绝，表单仍开着。还原旧回执，允许修改或取消后再恢复。
          const { original } = command
          if (original && !(await table.get([record.scope, original.key])))
            await table.put(original)
        }
        return true
      })
      .catch(cause => {
        sync.reportError(session, cause)
        return true
      })
  try {
    sync.assertCurrent(session)
  } catch (cause) {
    await save()
    throw cause
  }
  const settle = async (result: Awaited<ReturnType<typeof requestId>>, late: boolean) => {
    let next: MarkerCommand
    if (result.id) {
      next = { ...record, markerId: result.id, status: 'accepted' }
    } else {
      const { cause } = result
      if (
        cause instanceof ApiResponseError
        && (cause.business || [400, 401, 403, 404, 409, 422].includes(cause.status))
      ) {
        if (!late) {
          await save()
          throw cause
        }
        next = { ...record, status: 'failed', error: cause.message }
      } else {
        next = { ...record, status: 'unknown' }
        await save(next)
        if (!late) throw new MarkerCreateUnconfirmed(record.mutationId, cause)
        return next
      }
    }
    const saved = await save(next)
    if (late && (saved || next.markerId)) options.onLateResult?.(next)
    return next
  }

  // 从已落盘且开始发送时计时。等待结束只释放表单，后台继续接收同一次请求。
  const response = requestId(record.draft)
  const deadline = Promise.withResolvers<void>()
  const timer = setTimeout(() => deadline.resolve(), MARKER_CREATE_WAIT_MS)
  const result = await Promise.race([response, deadline.promise])
  clearTimeout(timer)
  if (!result) {
    void response
      .then(value => settle(value, true))
      .catch(cause => sync.reportError(session, cause))
    throw new MarkerCreateUnconfirmed(record.mutationId)
  }
  return settle(result, false)
}
