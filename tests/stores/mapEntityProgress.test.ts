import type { TestContext } from 'vitest'
import type { MapEntitySync } from '@/stores/mapEntitySync'
import type { MapResource } from '@/stores/mapEntitySync/model'
import { describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useReconciliationProgress } from '@/stores/mapEntitySync/reconciliationProgress'
import { useEntityManager } from '@/stores/mapEntitySync/useEntityManager'

function setup({ onTestFinished }: TestContext) {
  const scope = effectScope()
  onTestFinished(() => scope.stop())

  const reconciliation = useReconciliationProgress()
  const session = { scope: 'test', tail: Promise.resolve<unknown>(undefined) }
  const sync = {
    scope: session.scope,
    current: () => session,
    isCurrent: () => true,
    assertCurrent: vi.fn(),
    refresh: async () => {},
    commit: async () => ({ counts: { updated: 0, deleted: 0 }, conflict: false }),
    reportError: vi.fn(),
    enqueue<T>(expected: typeof session, work: () => Promise<T>) {
      const job = expected.tail.then(work)
      expected.tail = job
      return job
    },
    trackReconciliation: reconciliation.track,
  }
  const createManager = (resource: MapResource, fetch: Parameters<typeof useEntityManager>[2]) =>
    scope.run(() => useEntityManager(sync as unknown as MapEntitySync, resource, fetch))!

  return { createManager, progress: reconciliation.progress, session }
}

describe('地图数据核对进度', () => {
  it('计入等待执行的点位核对，并保留本轮已完成的物品进度', async context => {
    const { createManager, progress } = setup(context)
    const itemStarted = Promise.withResolvers<void>()
    const finishItem = Promise.withResolvers<void>()
    const markerStarted = Promise.withResolvers<void>()
    const finishMarker = Promise.withResolvers<void>()
    const item = createManager('item', async (_session, _full, task) => {
      task.report({ loaded: 1, total: 4 })
      itemStarted.resolve()
      await finishItem.promise
      return { input: { batches: {} } }
    })
    const marker = createManager('marker', async (_session, _full, task) => {
      task.report({ loaded: 1, total: 2 })
      markerStarted.resolve()
      await finishMarker.promise
      return { input: { batches: {} } }
    })

    const itemJob = item.update()
    const markerJob = marker.update()
    expect(progress.value).toEqual({ active: true, percentage: 0 })
    await itemStarted.promise
    expect(progress.value.percentage).toBe(item.progress.percentage / 2)

    finishItem.resolve()
    await markerStarted.promise
    expect(progress.value).toEqual({
      active: true,
      percentage: (100 + marker.progress.percentage) / 2,
    })

    finishMarker.resolve()
    await Promise.all([itemJob, markerJob])
    expect(progress.value).toEqual({ active: false, percentage: 100 })
  })

  it('新任务从实际进度开始，排队时不继承上次的 100%', async context => {
    const { createManager, progress, session } = setup(context)
    const fetch = vi.fn().mockResolvedValueOnce({ input: { batches: {} } })
    fetch.mockRejectedValueOnce(new Error('核对失败'))
    const marker = createManager('marker', fetch)
    await marker.update()

    const unblock = Promise.withResolvers<void>()
    session.tail = unblock.promise
    const update = marker.update()
    expect(marker.update({ isFull: true })).toBe(update)
    expect(marker.progress.percentage).toBe(100)
    expect(progress.value).toEqual({ active: true, percentage: 0 })

    unblock.resolve()
    await update
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1][1]).toBe(true)
    expect(progress.value).toEqual({ active: false, percentage: marker.progress.percentage })
    expect(progress.value.percentage).toBeLessThan(100)
  })
})
