import type { MarkerVo } from '@/api/alova/globals'
import type { MapEntitySync } from '@/stores/mapEntitySync'
import type { MarkerCommand } from '@/stores/mapEntitySync/model'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import { now } from '@/shared/now'
import { MARKER_CREATE_WAIT_MS } from '@/stores/mapEntitySync/model'
import { useMarkerCreateRecovery } from '@/stores/mapEntitySync/useMarkerCreateRecovery'

const mocks = vi.hoisted(() => ({
  get: vi.fn<(key: [string, string]) => Promise<MarkerCommand | undefined>>(),
  remove: vi.fn(async () => {}),
  success: vi.fn(),
}))

vi.mock('@/database', () => ({
  default: {
    transaction: async (_mode: string, _table: unknown, work: () => Promise<unknown>) => work(),
    mapMarkerCommand: { get: mocks.get, delete: mocks.remove },
  },
}))
vi.mock('element-plus', () => ({ ElMessage: { success: mocks.success } }))
vi.mock('@/shared/now', async () => ({ now: (await import('vue')).ref(0) }))

const command: MarkerCommand = {
  scope: 'first',
  mutationId: 'create-1',
  key: 'draft-1',
  status: 'unknown',
  createdAt: Date.parse('2026-12-15T02:00:00Z'),
  previousIds: [],
  userId: 7,
  draft: {
    position: '1,2',
    markerTitle: '宝箱',
    content: '树下',
    itemList: [{ itemId: 5, count: 2 }],
  },
}
const second = { ...command, mutationId: 'create-2', key: 'draft-2' }
const marker: MarkerVo = {
  ...command.draft,
  id: 42,
  creatorId: 7,
  createTime: '2026-12-15T02:00:01Z',
}

let scope: ReturnType<typeof effectScope>
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(command.createdAt)
  now.value = Date.now()
  vi.clearAllMocks()
  mocks.get.mockResolvedValue(command)
  scope = effectScope()
  return () => {
    scope.stop()
    vi.useRealTimers()
  }
})

function setup(records = [command], rows: MarkerVo[] = []) {
  const commands = shallowRef(records)
  const markers = shallowRef(rows)
  const session = shallowRef({ scope: command.scope })
  const sync = {
    get scope() {
      return session.value.scope
    },
    online: true,
    current: () => session.value,
    isCurrent: (expected: unknown) => session.value === expected,
    reportError: vi.fn(),
  }
  const update = vi.fn(async () => {})
  const candidates = scope.run(() =>
    useMarkerCreateRecovery(sync as unknown as MapEntitySync, commands, markers, update),
  )!
  return { commands, markers, session, sync, update, candidates }
}

describe('点位创建后台核对', () => {
  it('推送先于回执到达，等前台超时才使用已同步的点位核对', async () => {
    const sending = { ...command, status: 'sending' as const }
    mocks.get.mockResolvedValue(sending)
    const { commands, markers, update } = setup([sending])
    markers.value = [marker]
    await vi.advanceTimersByTimeAsync(MARKER_CREATE_WAIT_MS - 1)
    now.value = Date.now()
    await nextTick()
    expect(mocks.get).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    now.value = Date.now()
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith([command.scope, command.key])
    expect(mocks.success).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('#42'))
    commands.value = []
    await vi.advanceTimersByTimeAsync(3000)
    expect(update).not.toHaveBeenCalled()
  })

  it('后续同步从无结果到部分匹配只更新候选，完整匹配后才清除草稿', async () => {
    const { markers, candidates } = setup()
    expect(candidates.value.get(command.mutationId)).toEqual([])
    markers.value = [{ ...marker, content: '另一个描述' }]
    await nextTick()
    expect(candidates.value.get(command.mutationId)).toEqual([42])
    expect(mocks.remove).not.toHaveBeenCalled()

    markers.value = [marker]
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith([command.scope, command.key])
    expect(mocks.success).toHaveBeenCalledTimes(1)
  })

  it('同一 ID 关联多份待核对草稿时保留所有候选', async () => {
    const other = { ...second, draft: { ...second.draft, content: '树上' } }
    const { candidates } = setup([command, other], [marker])
    await vi.advanceTimersByTimeAsync(0)
    expect(candidates.value.get(command.mutationId)).toEqual([42])
    expect(candidates.value.get(other.mutationId)).toEqual([42])
    expect(mocks.remove).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('仍在发送的另一份草稿及其明确回执优先保留对应的 ID', async () => {
    const sending = { ...second, status: 'sending' as const }
    const { commands, candidates } = setup([command, sending], [marker])
    await vi.advanceTimersByTimeAsync(0)
    expect(candidates.value.get(command.mutationId)).toEqual([])
    commands.value = [command, { ...second, status: 'accepted', markerId: marker.id }]
    await vi.advanceTimersByTimeAsync(0)
    expect(candidates.value.get(command.mutationId)).toEqual([])
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it('三秒内多条新草稿共用一次差异更新，重复读取未决记录不再次请求', async () => {
    const { commands, update } = setup()
    await vi.advanceTimersByTimeAsync(2000)
    commands.value = [command, second]
    await vi.advanceTimersByTimeAsync(999)
    expect(update).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(update).toHaveBeenCalledTimes(1)
    commands.value = [{ ...command }, { ...second }]
    await vi.advanceTimersByTimeAsync(6000)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('切换账号后取消上一批核对，当前账号的草稿独立计时', async () => {
    const { commands, session, update } = setup()
    await vi.advanceTimersByTimeAsync(1000)
    session.value = { scope: 'second' }
    commands.value = []
    await nextTick()
    commands.value = [{ ...second, scope: session.value.scope }]
    await vi.advanceTimersByTimeAsync(2000)
    expect(update).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it.each(['离线', '卸载'])('%s后不再发起延迟更新', async state => {
    const { sync, update } = setup()
    if (state === '卸载') scope.stop()
    else sync.online = false
    await vi.advanceTimersByTimeAsync(3000)
    expect(update).not.toHaveBeenCalled()
  })

  it.each([
    { ...command, mutationId: 'replaced' },
    { ...command, status: 'accepted' as const, markerId: 99 },
  ])('等待数据库时同键记录已替换或收到回执，保留新记录 $mutationId / $status', async current => {
    const read = Promise.withResolvers<MarkerCommand>()
    mocks.get.mockReturnValueOnce(read.promise)
    setup([command], [marker])
    expect(mocks.get).toHaveBeenCalledWith([command.scope, command.key])
    read.resolve(current)
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.remove).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it.each(['切换账号', '卸载', '新增候选'])('数据库等待期间%s，放弃旧匹配结果', async change => {
    const read = Promise.withResolvers<MarkerCommand>()
    mocks.get.mockReturnValueOnce(read.promise)
    const { session, markers } = setup([command], [marker])
    expect(mocks.get).toHaveBeenCalledTimes(1)
    if (change === '切换账号') session.value = { scope: 'second' }
    else if (change === '卸载') scope.stop()
    else markers.value = [marker, { ...marker, id: 43 }]
    await nextTick()
    read.resolve(command)
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.remove).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('卸载后才完成的清理不再展示匹配通知', async () => {
    const deletion = Promise.withResolvers<void>()
    mocks.remove.mockReturnValueOnce(deletion.promise)
    setup([command], [marker])
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.remove).toHaveBeenCalledTimes(1)
    scope.stop()
    deletion.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('数据库和延迟更新失败时报告当前会话错误，不提示已匹配', async () => {
    const readError = new Error('读取失败')
    const updateError = new Error('网络错误')
    mocks.get.mockRejectedValueOnce(readError)
    const { sync, session, update } = setup([command], [marker])
    update.mockRejectedValueOnce(updateError)
    await vi.advanceTimersByTimeAsync(3000)
    expect(sync.reportError).toHaveBeenCalledWith(session.value, readError)
    expect(sync.reportError).toHaveBeenCalledWith(session.value, updateError)
    expect(mocks.remove).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })
})
