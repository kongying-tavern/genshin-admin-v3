import type { LogInfo } from '@/utils/logger'
import type { WorkerInput, WorkerOutput } from '@/worker/tagSpriteRenderer/renderer.worker'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const iconSprite = {
  get: vi.fn<() => Promise<DBType.IconSprite | undefined>>(),
  clear: vi.fn(async () => {}),
  put: vi.fn(async (_sprite: DBType.IconSprite) => {}),
}
vi.mock('@/database/db/cache', () => ({
  CacheDexie: class {
    iconSprite = iconSprite
  },
}))
vi.mock('@/utils/getDigest', () => ({ getDigest: async () => 'test-digest' }))

let handleMessage: (event: Pick<MessageEvent<WorkerInput>, 'data' | 'ports'>) => Promise<void>
const fetchImage = vi.fn<typeof fetch>()
const decode = vi.fn(async () => ({ width: 64, height: 64, close: vi.fn() }))

beforeAll(async () => {
  const listen = vi.spyOn(globalThis, 'addEventListener').mockImplementation(() => {})
  try {
    await import('@/worker/tagSpriteRenderer/renderer.worker')
    handleMessage = listen.mock.calls.find(
      ([name]) => name === 'message',
    )?.[1] as unknown as typeof handleMessage
  } finally {
    listen.mockRestore()
  }
})

beforeEach(() => {
  for (const mock of Object.values(iconSprite)) mock.mockReset()
  fetchImage.mockReset().mockImplementation(async () => new Response('图片'))
  decode.mockReset()
  vi.stubGlobal('fetch', fetchImage)
  vi.stubGlobal('createImageBitmap', decode)
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { drawImage: vi.fn() }
      }
      async convertToBlob() {
        return new Response('图集')
      }
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

const render = async (iconList: WorkerInput['iconList']) => {
  const send = vi.fn<(output: WorkerOutput) => void>()
  const log = vi.fn<(info: LogInfo) => void>()
  await handleMessage({
    data: { iconList, maxRequests: 1 },
    ports: [{ postMessage: send }, { postMessage: log }] as unknown as MessagePort[],
  })
  expect(send).toHaveBeenCalledOnce()
  return { output: send.mock.calls[0][0], logs: log.mock.calls.map(([info]) => info) }
}

describe('图标图集渲染线程', () => {
  it('按原因汇总失败的图标，共用占位图且不会缓存或记录敏感地址', async () => {
    const signed = 'https://example.test/icons/1.png?signature=private'
    fetchImage
      .mockResolvedValueOnce(new Response('备用图标'))
      .mockRejectedValueOnce(new TypeError(signed))
      .mockResolvedValueOnce(new Response('错误页', { status: 404 }))
      .mockResolvedValueOnce(new Response('无法解码'))
    decode
      .mockResolvedValueOnce({ width: 64, height: 64, close: vi.fn() })
      .mockRejectedValueOnce(new Error(signed))
    const { output, logs } = await render([
      ...Array.from({ length: 8 }, (_, i) => ({ id: i + 1, src: signed })),
      { id: 9, src: '/icons/missing.png' },
      { id: 10, src: '/icons/broken.png' },
      { id: 11, src: '/icons/ok.png' },
    ])
    expect(fetchImage).toHaveBeenCalledTimes(5)
    expect(decode).toHaveBeenCalledTimes(3)
    expect(output).toMatchObject({
      positionList: [{ ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }, { ids: [11] }],
    })
    expect(iconSprite.put).not.toHaveBeenCalled()
    expect(JSON.stringify(logs)).not.toMatch(/example\.test|signature|private|\/icons\//)
    const warnings = logs.filter(log => log.type === 'warn')
    expect(warnings).toHaveLength(1)
    expect(warnings[0].args.at(-1)).toEqual([
      { reason: expect.stringContaining('网络'), count: 8, ids: [1, 2, 3, 4, 5] },
      { reason: 'HTTP 404', count: 1, ids: [9] },
      { reason: '图片解码失败', count: 1, ids: [10] },
    ])
  })

  it('忽略旧版占位图集，失败后下次渲染重试，成功后复用缓存', async () => {
    const list = [{ id: 1, src: '/icons/1.png' }]
    iconSprite.get.mockResolvedValueOnce({
      version: 1,
      digest: 'test-digest',
      positionList: [{ ids: [1], pos: [2, 2] }],
      texture: new ArrayBuffer(1),
    })
    fetchImage.mockResolvedValueOnce(new Response('备用图标')).mockRejectedValueOnce(new Error())
    await render(list)
    expect(iconSprite.clear).toHaveBeenCalledOnce()
    expect(iconSprite.put).not.toHaveBeenCalled()

    const { output } = await render(list)
    expect(output).toMatchObject({ positionList: [{ ids: [] }, { ids: [1] }] })
    expect(iconSprite.put).toHaveBeenCalledOnce()
    const [[saved]] = iconSprite.put.mock.calls
    iconSprite.get.mockResolvedValueOnce(saved)
    fetchImage.mockClear()
    expect((await render(list)).output).toEqual(saved)
    expect(fetchImage).not.toHaveBeenCalled()
  })

  it('读取正文中断与图片解码失败分开记录', async () => {
    const interrupted = new Response('部分图片')
    vi.spyOn(interrupted, 'blob').mockRejectedValue(new Error('敏感异常'))
    fetchImage.mockResolvedValueOnce(new Response('备用图标')).mockResolvedValueOnce(interrupted)
    const { logs } = await render([{ id: 4, src: '/icons/4.png' }])
    expect(logs.find(log => log.type === 'warn')?.args.at(-1)).toEqual([
      { reason: '图片传输中断', count: 1, ids: [4] },
    ])
    expect(decode).toHaveBeenCalledOnce()
    expect(iconSprite.put).not.toHaveBeenCalled()
  })

  it('备用图标也无法加载时把明确原因发回调用方', async () => {
    fetchImage.mockResolvedValueOnce(new Response(null, { status: 503 }))
    const { output } = await render([{ id: 1, src: '/icons/1.png' }])
    expect(output).toBe('备用图标加载失败（HTTP 503）')
    expect(iconSprite.put).not.toHaveBeenCalled()
  })

  it('写入缓存失败时仍将渲染好的图集发回页面', async () => {
    iconSprite.put.mockRejectedValueOnce(new DOMException('空间不足', 'QuotaExceededError'))
    const { output, logs } = await render([{ id: 1, src: '/icons/1.png' }])
    expect(output).toMatchObject({ positionList: [{ ids: [] }, { ids: [1] }] })
    expect(logs.some(log => log.type === 'warn')).toBe(true)
  })
})
