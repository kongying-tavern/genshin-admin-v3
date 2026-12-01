import type { DiagnosticRecord, DiagnosticStep } from '@/database/websocket/types'
import { flushPromises, mount } from '@vue/test-utils'
import { Dexie } from 'dexie'
import { describe, expect, it, vi } from 'vitest'
import NetworkDiagnostics from '@/components/AppSettings/modules/network/NetworkDiagnostics.vue'
import { latestDiagnosticIssue, recentDiagnostics } from '@/database/websocket/diagnostics'

const getRecord = vi.hoisted(() => vi.fn<(id: string) => Promise<DiagnosticRecord | undefined>>())

vi.mock('dexie', async importOriginal => ({
  ...(await importOriginal<typeof import('dexie')>()),
  liveQuery: <T>(query: () => T | Promise<T>) => ({
    subscribe: ({ next }: { next: (value: T) => void }) => {
      void Promise.resolve(query()).then(next)
      return { unsubscribe: vi.fn() }
    },
  }),
}))

vi.mock('@/stores', () => ({
  useSocketStore: () => ({
    context: { accountId: 'test-account', id: 'test-page', status: 'OPEN' },
  }),
}))

vi.mock('@/database/websocket', () => ({ wsdb: { diagnostics: { get: getRecord } } }))

vi.mock('@/database/websocket/diagnostics', async importOriginal => ({
  ...(await importOriginal<typeof import('@/database/websocket/diagnostics')>()),
  latestDiagnosticIssue: vi.fn(),
  latestDiagnosticMeasurement: vi.fn(),
  latestSuccessfulMeasurement: vi.fn(),
  recentDiagnostics: vi.fn(),
}))

describe('通信诊断的最近往来', () => {
  it('只读取最近 100 条，将更早的选中异常留在详情，并允许直接选择列表后部的记录', async () => {
    const start = Date.UTC(2026, 11, 1)
    const records = Array.from({ length: 102 }, (_, index): DiagnosticRecord => ({
      id: `diagnostic-${index}`,
      accountId: 'test-account',
      kind: 'push',
      startedAt: start - index * 1000,
      steps: [],
      finished: true,
      completed: 1,
      exceptional: 0,
    }))
    const olderRecord = records[101]
    const issue: DiagnosticStep = {
      code: 'push-invalid',
      from: 'worker',
      state: 'failed',
      time: olderRecord.startedAt,
      order: olderRecord.startedAt,
    }
    const olderIssue: DiagnosticRecord = {
      ...olderRecord,
      steps: [issue],
      firstIssue: issue,
      exceptional: 1,
    }
    records[101] = olderIssue

    vi.mocked(latestDiagnosticIssue).mockResolvedValue(olderIssue)
    vi.mocked(recentDiagnostics).mockImplementation((_, limit) =>
      Dexie.Promise.resolve(records.slice(0, limit)),
    )
    getRecord.mockImplementation(async id => records.find(record => record.id === id))

    const wrapper = mount(NetworkDiagnostics, { global: { stubs: { ElIcon: true } } })

    try {
      await flushPromises()
      expect(recentDiagnostics).toHaveBeenCalledExactlyOnceWith('test-account', 1)
      await wrapper.get('button[aria-label="展开通信诊断"]').trigger('click')
      await flushPromises()

      expect(vi.mocked(recentDiagnostics).mock.calls).toEqual([
        ['test-account', 1],
        ['test-account', 100],
      ])
      const history = wrapper.get('section[aria-label="最近往来"]')
      expect(history.findAll('time').map(time => time.attributes('datetime'))).toEqual(
        records.slice(0, 100).map(record => new Date(record.startedAt).toISOString()),
      )
      expect(history.text()).not.toContain('查看更早记录')

      const timeline = wrapper.get('section[aria-label="通信步骤"]')
      expect(timeline.get('time').attributes('datetime')).toBe(
        new Date(olderIssue.startedAt).toISOString(),
      )
      const lastRecord = history.findAll('button').at(-1)!
      await lastRecord.trigger('click')
      await flushPromises()
      expect(lastRecord.attributes('aria-pressed')).toBe('true')
      expect(timeline.get('time').attributes('datetime')).toBe(
        new Date(records[99].startedAt).toISOString(),
      )
    } finally {
      wrapper.unmount()
    }
  })
})
