import type { DiagnosticMessage, DiagnosticStep } from '@/database/websocket/types'
import type { DetailReadObserver } from '@/stores/mapEntitySync/model'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'
import { parseSocketEvent } from '@/api/ws/events'
import { startMapEntitySync } from '@/stores/mapEntitySync/start'
import { RECHECK_INTERVAL } from '@/stores/mapEntitySync/useEntityManager'
import { useSocketStore } from '@/stores/socket'

const user = reactive({
  auth: { userId: 1, accessToken: 'first' },
  info: { id: 1 },
  refreshUserInfo: vi.fn<() => Promise<void>>(),
})
const open = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined)
const close = vi.fn(async () => {})
const updateItems = vi.fn(async (_options: { isFull: boolean }) => {})
const trackLinkChange = vi.fn(async () => {})
const readLinkChange = vi.fn(
  async (_session: object, change: WebSocketAPI.WSMarkerLinkData, observer: DetailReadObserver) => {
    observer.start()
    observer.received()
    return { markers: change.markers.map(id => ({ id })), user: { id: 1 } }
  },
)
const readMarkers = vi.fn<
  (
    _session: object,
    ids: number[],
    observer: DetailReadObserver,
  ) => Promise<{
    markers: { id: number }[]
    users: Record<number, object>
  }>
>()
const recordPageStep =
  vi.fn<(metadata: DiagnosticMessage | undefined, step: DiagnosticStep) => void>()
const emit = vi.fn()
type PushListener = (
  metadata: DiagnosticMessage,
  data: number | WebSocketAPI.WSMarkerLinkData,
) => void
const listeners = new Map<string, PushListener>()
const session = { scope: 'test' }

vi.mock('@/stores', () => ({ useArchiveStore: () => ({}), useUserStore: () => user }))
vi.mock('@/stores/user', () => ({ useUserStore: () => user }))
vi.mock('@/stores/mapEntitySync', () => ({
  useMapEntitySync: () => ({
    scope: session.scope,
    online: true,
    current: () => session,
    isCurrent: (active: unknown) => active === session,
    refresh: async () => ({ state: { resources: {} } }),
    invalidate: async () => {},
    enqueue: (_session: object, work: () => Promise<void>) => Promise.resolve().then(work),
    reportError: vi.fn(),
  }),
}))
vi.mock('@/stores/item', () => ({ useItemStore: () => ({ update: updateItems }) }))
vi.mock('@/stores/marker', () => ({
  useMarkerStore: () => ({ update: async () => {}, readMarkers }),
}))
vi.mock('@/stores/markerLink', () => ({
  useMarkerLinkStore: () => ({ update: async () => {}, trackLinkChange, readLinkChange }),
}))
vi.mock('@/stores/socket/hooks', () => ({
  useSocket: () => ({
    context: ref({ status: 'OPEN' }),
    ipc: {
      onWithMetadata: (event: string, listener: PushListener) => {
        listeners.set(event, listener)
      },
    },
    open,
    close,
    recordPageStep,
  }),
  useAppEvent: () => ({ event: { on: vi.fn(), emit } }),
  useMessageList: () => ({}),
}))
vi.mock('@/api/alova', () => ({ default: {} }))

describe('地图实体恢复核对', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    listeners.clear()
    setActivePinia(createPinia())
    user.auth = { userId: 1, accessToken: 'first' }
    user.info = { id: 1 }
    user.refreshUserInfo.mockImplementation(async () => {
      user.info = { ...user.info }
    })
    return () => {
      useSocketStore().$dispose()
      vi.useRealTimers()
    }
  })

  it('待机定时核对和断线重连各触发一次物品全量更新', async ({ onTestFinished }) => {
    const socket = useSocketStore()
    const scope = effectScope()
    onTestFinished(() => scope.stop())
    scope.run(startMapEntitySync)
    await vi.advanceTimersByTimeAsync(0)
    expect(updateItems.mock.calls).toEqual([[{ isFull: false }]])
    updateItems.mockClear()

    await vi.advanceTimersByTimeAsync(RECHECK_INTERVAL + 35_000)
    expect(user.refreshUserInfo).toHaveBeenCalledTimes(1)
    expect(updateItems.mock.calls).toEqual([[{ isFull: true }]])
    expect(open).toHaveBeenCalledTimes(1)

    socket.context.status = 'CLOSED'
    await nextTick()
    socket.context.status = 'OPEN'
    await nextTick()
    await vi.advanceTimersByTimeAsync(35_000)
    expect(user.refreshUserInfo).toHaveBeenCalledTimes(2)
    expect(updateItems.mock.calls).toEqual([[{ isFull: true }], [{ isFull: true }]])
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('令牌轮换后重新握手，切换账号时忽略旧握手回执', async () => {
    const socket = useSocketStore()
    await vi.advanceTimersByTimeAsync(0)
    expect(socket.hasCurrentCredentials).toBe(true)

    const handshake = Promise.withResolvers<void>()
    open.mockReturnValueOnce(handshake.promise)
    user.auth.accessToken = 'second'
    expect(socket.hasCurrentCredentials).toBe(false)
    await nextTick()
    expect(open).toHaveBeenCalledTimes(2)

    user.auth.userId = 2
    await nextTick()
    expect(close).toHaveBeenCalledTimes(1)
    handshake.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(socket.hasCurrentCredentials).toBe(false)

    user.info = { id: 2 }
    await vi.advanceTimersByTimeAsync(0)
    expect(open).toHaveBeenLastCalledWith('2')
    expect(socket.hasCurrentCredentials).toBe(true)
  })

  it('识别删除关联推送并按组回读，和同时到达的新增通知分开处理', async ({ onTestFinished }) => {
    const scope = effectScope()
    onTestFinished(() => scope.stop())
    scope.run(startMapEntitySync)
    await vi.advanceTimersByTimeAsync(0)

    const deleted = { groups: ['old'], markers: [11, 12] }
    const added = { groups: ['new'], markers: [21, 22] }
    const event = 'MarkerLinkageDeleted'
    const metadata: DiagnosticMessage = {
      trace: { id: 'deleted', accountId: '1', kind: 'push', startedAt: 0, event },
      pageId: 'page',
      bindingId: 'current',
    }
    expect(parseSocketEvent(JSON.stringify({ event, data: deleted }))).toEqual({
      event,
      args: [deleted],
    })
    expect(() => parseSocketEvent(JSON.stringify({ event, data: { markers: [11] } }))).toThrow(
      'Invalid socket event data',
    )
    listeners.get(event)!(metadata, deleted)
    listeners.get('MarkerLinked')!(
      { ...metadata, trace: { ...metadata.trace, id: 'added', event: 'MarkerLinked' } },
      added,
    )
    await vi.advanceTimersByTimeAsync(0)

    expect(trackLinkChange).toHaveBeenCalledWith(session, { ...deleted, metadata })
    expect(readLinkChange.mock.calls.map(([, change]) => change)).toEqual([deleted, added])
    expect(emit.mock.calls).toEqual([
      [event, deleted],
      ['MarkerLinked', [{ id: 21 }, { id: 22 }], { id: 1 }],
    ])
    expect(recordPageStep).toHaveBeenCalledWith(
      metadata,
      expect.objectContaining({ code: 'push-dispatched', settles: 'processing' }),
    )
  })

  it('沿用点位批量回读并分别记录各条推送的结果', async ({ onTestFinished }) => {
    const scope = effectScope()
    onTestFinished(() => scope.stop())
    scope.run(startMapEntitySync)
    await vi.advanceTimersByTimeAsync(0)

    const metadata = (id: string): DiagnosticMessage => ({
      trace: { id, accountId: '1', kind: 'push', startedAt: 0, event: 'MarkerUpdated' },
      pageId: 'page',
      bindingId: 'current',
    })
    const fetched = metadata('fetched')
    const missing = metadata('missing')
    readMarkers.mockImplementationOnce(async (_session, _ids, observer) => {
      observer.start()
      observer.received([12])
      throw new Error('点位详情尚待核对')
    })
    const update = listeners.get('MarkerUpdated')!
    update(fetched, 11)
    update(missing, 12)
    await vi.advanceTimersByTimeAsync(0)

    expect(readMarkers).toHaveBeenCalledTimes(1)
    expect(readMarkers.mock.calls[0][1]).toEqual([11, 12])
    expect(emit).not.toHaveBeenCalled()
    expect(recordPageStep).toHaveBeenCalledWith(
      fetched,
      expect.objectContaining({
        code: 'lookup-result',
        state: 'success',
      }),
    )
    expect(recordPageStep).toHaveBeenCalledWith(
      fetched,
      expect.objectContaining({
        code: 'push-processing-failed',
        settles: 'processing',
      }),
    )
    expect(recordPageStep).toHaveBeenCalledWith(
      missing,
      expect.objectContaining({
        code: 'lookup-result',
        lookup: 'marker',
        reason: 'missing-data',
        settles: 'processing',
      }),
    )

    const delivered = metadata('delivered')
    readMarkers.mockImplementationOnce(async (_session, [id], observer) => {
      observer.start()
      observer.received()
      return { markers: [{ id }], users: {} }
    })
    update(delivered, 32)
    await vi.advanceTimersByTimeAsync(0)

    expect(emit).toHaveBeenCalledExactlyOnceWith('MarkerUpdated', { id: 32 }, { id: undefined })
    expect(recordPageStep).toHaveBeenCalledWith(
      delivered,
      expect.objectContaining({
        code: 'push-dispatched',
        settles: 'processing',
      }),
    )
  })
})
