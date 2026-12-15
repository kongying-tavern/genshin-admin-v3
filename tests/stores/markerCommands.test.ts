import type { MarkerCommand } from '@/stores/mapEntitySync/model'
import { MARKER_CREATE_WAIT_MS } from '@/stores/mapEntitySync/model'
import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiResponseError } from '@/api/alova'
import { MarkerCreateUnconfirmed, sendMarkerCreate } from '@/stores/mapEntitySync/markerCommands'

const mocks = vi.hoisted(() => ({
  records: new Map<string, MarkerCommand>(),
  create: vi.fn(),
}))

vi.mock('@/api/alova', () => ({
  default: { marker: { createMarker: mocks.create } },
  ApiResponseError: class extends Error {
    constructor(
      message: string,
      readonly status: number,
      readonly business = false,
    ) {
      super(message)
    }
  },
}))

vi.mock('@/database', () => ({
  default: {
    transaction: async (_mode: string, _table: unknown, work: () => Promise<unknown>) => work(),
    mapMarkerCommand: {
      get: async (key: [string, string]) => mocks.records.get(key.join('/')),
      put: async (record: MarkerCommand) =>
        mocks.records.set([record.scope, record.key].join('/'), record),
      delete: async (key: [string, string]) => mocks.records.delete(key.join('/')),
    },
  },
}))

const sync = {
  assertCurrent: () => undefined,
  reportError: () => undefined,
}
const session = { scope: 'user-scope', tail: Promise.resolve() }
const draft = { markerTitle: '点位', position: '1,2' }

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  mocks.create.mockReset()
  mocks.records.clear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function waitInBackground() {
  vi.useFakeTimers()
  const response = Promise.withResolvers<{ data: number }>()
  const started = Promise.withResolvers<void>()
  mocks.create.mockImplementationOnce(() => {
    started.resolve()
    return response.promise
  })
  const onLateResult = vi.fn()
  const result = sendMarkerCreate(sync, session, draft, {
    previousIds: [1],
    userId: 7,
    onLateResult,
  })
  await started.promise
  const check = expect(result).rejects.toBeInstanceOf(MarkerCreateUnconfirmed)
  await vi.advanceTimersByTimeAsync(MARKER_CREATE_WAIT_MS)
  await check
  expect([...mocks.records.values()][0]).toMatchObject({
    draft,
    status: 'sending',
    previousIds: [1],
    userId: 7,
  })
  return { response, onLateResult }
}

describe('点位创建持久回执', () => {
  it('请求超时后保留草稿并拦截对同一草稿的再次发送', async () => {
    mocks.create.mockRejectedValueOnce(new TypeError('网络错误'))
    await expect(
      sendMarkerCreate(sync, session, { ...draft, picture: 'first' }),
    ).rejects.toBeInstanceOf(MarkerCreateUnconfirmed)
    await expect(
      sendMarkerCreate(sync, session, { ...draft, picture: 'retry' }),
    ).rejects.toBeInstanceOf(MarkerCreateUnconfirmed)
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect([...mocks.records.values()][0]).toMatchObject({ status: 'unknown', draft })
  })

  it('保留已确认的服务端 ID，后续恢复使用原回执', async () => {
    mocks.create.mockResolvedValueOnce({ data: 44 })
    const accepted = await sendMarkerCreate(sync, session, draft)
    expect(accepted).toMatchObject({ markerId: 44, status: 'accepted' })
    expect(await sendMarkerCreate(sync, session, draft)).toEqual(accepted)
    expect(mocks.create).toHaveBeenCalledTimes(1)
  })

  it('服务端明确拒绝时允许修改后再次提交', async () => {
    mocks.create.mockRejectedValueOnce(new ApiResponseError('服务端明确拒绝', 422))
    await expect(sendMarkerCreate(sync, session, draft)).rejects.toThrow('服务端明确拒绝')
    expect(mocks.records.size).toBe(0)
    mocks.create.mockResolvedValueOnce({ data: 45 })
    expect((await sendMarkerCreate(sync, session, draft)).markerId).toBe(45)
  })

  it('超过前台期限后继续接收同一次请求返回的 ID', async () => {
    const { response, onLateResult } = await waitInBackground()
    await expect(sendMarkerCreate(sync, session, draft)).rejects.toBeInstanceOf(
      MarkerCreateUnconfirmed,
    )
    response.resolve({ data: 42 })
    await vi.advanceTimersByTimeAsync(0)
    expect(onLateResult).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        status: 'accepted',
        markerId: 42,
      }),
    )
    expect((await sendMarkerCreate(sync, session, draft)).markerId).toBe(42)
    expect(mocks.create).toHaveBeenCalledTimes(1)
  })

  it('迟到的明确拒绝保存可恢复草稿，恢复后可改动再提交', async () => {
    const { response, onLateResult } = await waitInBackground()
    response.reject(new ApiResponseError('物品不存在', 200, true))
    await vi.advanceTimersByTimeAsync(0)
    const [restored] = mocks.records.values()
    expect(restored).toMatchObject({ status: 'failed', error: '物品不存在', draft })
    expect(onLateResult).toHaveBeenCalledExactlyOnceWith(restored)
    const edited = { ...draft, markerTitle: '已修改' }
    mocks.create.mockRejectedValueOnce(new ApiResponseError('仍未通过校验', 422))
    await expect(sendMarkerCreate(sync, session, edited, { restored })).rejects.toThrow(
      '仍未通过校验',
    )
    expect([...mocks.records.values()]).toEqual([restored])
    mocks.create.mockResolvedValueOnce({ data: 48 })
    const accepted = await sendMarkerCreate(sync, session, edited, { restored })
    expect(accepted).toMatchObject({ status: 'accepted', markerId: 48, draft: edited })
    expect([...mocks.records.values()]).toEqual([accepted])
  })

  it('网关超时和无效 ID 都保留待核对记录，不能判为明确拒绝', async () => {
    mocks.create
      .mockRejectedValueOnce(new ApiResponseError('网关超时', 504))
      .mockResolvedValueOnce({ data: 0 })
    for (const position of ['1,2', '2,3']) {
      await expect(sendMarkerCreate(sync, session, { ...draft, position })).rejects.toBeInstanceOf(
        MarkerCreateUnconfirmed,
      )
    }
    expect([...mocks.records.values()].map(row => row.status)).toEqual(['unknown', 'unknown'])
    expect(mocks.create).toHaveBeenCalledTimes(2)
  })

  it('迟到的网络错误不能重建已核对的记录，也不能覆盖新提交', async () => {
    const { response, onLateResult } = await waitInBackground()
    const [old] = mocks.records.values()
    mocks.records.clear()
    await expect(sendMarkerCreate(sync, session, draft, { restored: old })).rejects.toThrow(
      '草稿状态已变更',
    )
    mocks.create.mockResolvedValueOnce({ data: 49 })
    const next = await sendMarkerCreate(sync, session, draft)
    response.reject(new TypeError('网络中断'))
    await vi.advanceTimersByTimeAsync(0)
    expect([...mocks.records.values()]).toEqual([next])
    expect(onLateResult).not.toHaveBeenCalled()
  })
})
