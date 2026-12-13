import type { OverlayChunk } from '@/packages/map'
import type { OverlayCache } from '@/stores/overlayResources/cache'
import { BitmapLayer, SolidPolygonLayer } from 'deck.gl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GSOverlayer } from '@/packages/map/src/core/gsOverlayer'
import { overlayResourceKey } from '@/stores/overlayResources/cache'
import { createOverlayManager } from '@/stores/overlayResources/manager'

const base = 'https://tiles.example/d/underground/'
const url = base + '枫丹.png'
const first = overlayResourceKey(url)
const catalog = (...urls: string[]) =>
  new Map(
    urls.map((url, i) => {
      const id = String(i)
      const areaCodes = new Set(['area-' + id])
      const chunk: OverlayChunk = {
        id,
        url,
        areaCodes,
        label: '一层',
        bounds: [
          [0, 0],
          [10, 20],
        ],
        item: { id, name: '一层' },
        group: {
          id,
          name: '高塔',
          areaCodes,
          areaIndexes: new Map(),
          role: 'default',
          multiple: false,
          mask: false,
        },
      }
      return [id, chunk]
    }),
  )

const response = (body = 'png', status = 200, directives = 'public') =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': directives },
  })

const fetchImage = vi.fn<typeof fetch>()
const decode = vi.fn<() => Promise<void>>()
const revoke = vi.fn()
const disk = new Map<string, Blob>()
const cache = {
  list: vi.fn(
    async () => new Map([...disk].map(([key, blob]) => [key, { size: blob.size, storedAt: 10 }])),
  ),
  read: vi.fn(async (key: string) => disk.get(key)),
  write: vi.fn(async (key: string, blob: Blob) => {
    disk.set(key, blob)
  }),
  remove: vi.fn(async (key: string) => {
    disk.delete(key)
  }),
  clear: vi.fn(async () => disk.clear()),
} satisfies OverlayCache
let manager: ReturnType<typeof createOverlayManager>
const tick = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.clearAllMocks()
  disk.clear()
  let seq = 0
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = () => 'blob:test-' + ++seq
      static override revokeObjectURL = revoke
    },
  )
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 10
      naturalHeight = 20
      decode = decode
      removeAttribute() {}
    },
  )
  decode.mockReset().mockResolvedValue(undefined)
  fetchImage.mockReset().mockImplementation(async () => response())
  vi.stubGlobal('fetch', fetchImage)
  manager = createOverlayManager()
})

afterEach(() => {
  manager.reset()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('叠层资源调度', () => {
  it('两类分片仅在解码完成后交给 Deck，沿用原始位置、顺序和遮罩', async () => {
    const chunks = catalog(url, base + 'other.png')
    const render = () =>
      new GSOverlayer({
        bounds: [0, 0, 100, 100],
        chunkMap: chunks,
        normalChunks: ['1'],
        tileLikeChunks: ['0'],
        showOverlayMask: true,
        images: manager.images.value,
      })
        .renderLayers()
        .flat()
        .filter(Boolean)
    manager.reset(cache, chunks)
    manager.setVisible(['0', '1'])
    expect(render()).toHaveLength(1)
    await tick()
    const [tile, mask, normal] = render()
    expect(mask).toBeInstanceOf(SolidPolygonLayer)
    for (const [id, layer] of [
      ['0', tile],
      ['1', normal],
    ] as const) {
      if (!(layer instanceof BitmapLayer)) throw new Error('缺少位图')
      expect(layer.id).toBe(id)
      expect(layer.props.bounds).toEqual([0, 20, 10, 0])
      expect(layer.props.image).toBe(manager.images.value.get(chunks.get(id)!.url))
    }
  })

  it('合并解码后相同的配置 URL，按可见性共享图片并回收对象地址，重进直接读本地', async () => {
    const alias = encodeURI(url)
    manager.reset(cache, catalog(url, alias))
    await tick()
    expect(fetchImage).not.toHaveBeenCalled()
    manager.setVisible(['0', '1'])
    await tick()
    expect(manager.resources.value).toMatchObject([
      {
        name: '高塔 / 一层',
        filename: '枫丹.png',
        areas: ['area-0', 'area-1'],
        status: 'ready',
        cached: true,
      },
    ])
    expect(fetchImage).toHaveBeenCalledExactlyOnceWith(
      alias,
      expect.objectContaining({
        cache: 'no-store',
        credentials: 'omit',
        mode: 'cors',
      }),
    )
    expect(manager.images.value.get(url)).toBe(manager.images.value.get(alias))
    expect(manager.images.value.get(url)?.src).toBe('blob:test-1')
    manager.setVisible(['1'])
    expect(revoke).not.toHaveBeenCalled()
    manager.setVisible([])
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:test-1')
    expect(manager.images.value.size).toBe(0)
    manager.setVisible(['0'])
    await tick()
    expect(fetchImage).toHaveBeenCalledTimes(1)
    expect(manager.images.value.get(url)?.src).toBe('blob:test-2')
    expect(manager.cachedBytes.value).toBe(3)
  })

  it('200 后断流、解码失败、临时服务失败持续退避，只写入最终解码成功的正文', async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.error(new TypeError('签名信息不应展示'))
      },
    })
    fetchImage
      .mockResolvedValueOnce(new Response(stream, { headers: { 'Content-Type': 'image/png' } }))
      .mockResolvedValueOnce(response('broken'))
      .mockResolvedValueOnce(response('busy', 503))
    decode.mockRejectedValueOnce(new Error('无法解码'))
    manager.reset(cache, catalog(url))
    manager.setVisible(['0'])
    await tick()
    const item = manager.resources.value[0]
    expect(item).toMatchObject({
      attempts: 1,
      error: '图片传输中断',
      status: 'retrying',
      retryAt: Date.now() + 2000,
    })
    expect(manager.images.value.size).toBe(0)
    await vi.advanceTimersByTimeAsync(2000)
    expect(item).toMatchObject({ attempts: 2, error: '图片解码失败', retryAt: Date.now() + 4000 })
    expect(revoke).toHaveBeenCalledWith('blob:test-1')
    await vi.advanceTimersByTimeAsync(4000)
    expect(item).toMatchObject({ attempts: 3, error: 'HTTP 503', retryAt: Date.now() + 8000 })
    expect(cache.write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(8000)
    expect(item).toMatchObject({ attempts: 4, error: '', status: 'ready', cached: true })
    expect(cache.write).toHaveBeenCalledTimes(1)
    expect(new Set(fetchImage.mock.calls.map(([address]) => address))).toEqual(
      new Set([encodeURI(url)]),
    )
  })

  it('超时后释放并发，永久 HTTP 错误等待手动恢复，地址不合法时不发请求', async () => {
    fetchImage
      .mockImplementationOnce(
        (_, init) =>
          new Promise((_, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new TypeError()))
          }),
      )
      .mockResolvedValueOnce(response('no', 403))
    manager.reset(cache, catalog(url, '', 'javascript:alert(1)'))
    manager.setVisible(['0', '1', '2'])
    await tick()
    const [item, ...invalid] = manager.resources.value
    expect(invalid.every(entry => entry.status === 'invalid')).toBe(true)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(item).toMatchObject({ status: 'retrying', error: '图片加载超时' })
    await vi.advanceTimersByTimeAsync(90_000)
    manager.setOnline(false)
    manager.setOnline(true)
    await tick()
    expect(item).toMatchObject({ status: 'failed', error: 'HTTP 403' })
    expect(fetchImage).toHaveBeenCalledTimes(2)
    manager.retryFailed()
    await tick()
    expect(item.status).toBe('ready')
  })

  it('离线批量操作只解码本地资源，联网后按后台并发上限继续', async () => {
    disk.set(first, new Blob(['image']))
    manager.setOnline(false)
    manager.reset(cache, catalog(url, ...Array.from({ length: 500 }, (_, i) => base + i + '.png')))
    manager.setVisible(['0'])
    manager.preloadAll()
    await tick()
    expect(manager.images.value.size).toBe(1)
    expect(manager.resources.value.filter(item => item.status === 'retrying')).toHaveLength(500)
    expect(fetchImage).not.toHaveBeenCalled()
    fetchImage.mockImplementation(() => new Promise(() => {}))
    manager.setOnline(true)
    expect(fetchImage).toHaveBeenCalledTimes(2)
  })

  it('后台预加载限流，可见分片优先且复用在途任务，支持单项和后台暂停', async () => {
    const jobs = Array.from({ length: 8 }, () => Promise.withResolvers<Response>())
    let i = 0
    fetchImage.mockImplementation(() => jobs[i++].promise)
    manager.reset(cache, catalog(...jobs.map((_, index) => base + index + '.png')))
    await tick()
    manager.preloadAll()
    expect(fetchImage).toHaveBeenCalledTimes(2)
    manager.setVisible(['0', '7'])
    expect(fetchImage.mock.calls[2][0]).toBe(base + '7.png')
    expect(fetchImage).toHaveBeenCalledTimes(4)
    manager.setBackgroundPaused(true)
    expect(fetchImage.mock.calls[0][1]?.signal?.aborted).toBe(false)
    expect(fetchImage.mock.calls[1][1]?.signal?.aborted).toBe(true)
    const item = manager.resources.value[7]
    manager.pause(item.key)
    jobs[2].resolve(response())
    await tick()
    expect(item.status).toBe('paused')
    expect(cache.write).not.toHaveBeenCalled()
    manager.load(item.key)
    jobs[4].resolve(response())
    await tick()
    expect(item.status).toBe('ready')
    manager.setBackgroundPaused(false)
    expect(fetchImage).toHaveBeenCalledTimes(7)
  })

  it('失效缓存删除后只回源一次，刷新期间保留旧图，替换后释放旧图', async () => {
    disk.set(first, new Blob(['broken']))
    decode.mockRejectedValueOnce(new Error())
    manager.reset(cache, catalog(url))
    manager.setVisible(['0'])
    await tick()
    expect(cache.remove).toHaveBeenCalledWith(first)
    expect(manager.images.value.get(url)?.src).toBe('blob:test-2')
    const refresh = Promise.withResolvers<Response>()
    fetchImage.mockReturnValueOnce(refresh.promise)
    manager.refresh(first)
    expect(manager.images.value.get(url)?.src).toBe('blob:test-2')
    refresh.resolve(response('new image'))
    await tick()
    expect(manager.images.value.get(url)?.src).toBe('blob:test-3')
    expect(revoke).toHaveBeenCalledWith('blob:test-2')
    expect(manager.cachedBytes.value).toBe(9)
  })

  it('手动刷新遇到断网，切换楼层后恢复旧缓存，重连成功后替换', async () => {
    disk.set(first, new Blob(['old']))
    manager.reset(cache, catalog(url))
    manager.setVisible(['0'])
    await tick()
    fetchImage.mockRejectedValueOnce(new TypeError('offline'))
    manager.refresh(first)
    await tick()
    expect(manager.resources.value[0].status).toBe('retrying')
    manager.setVisible([])
    manager.setOnline(false)
    manager.setVisible(['0'])
    await tick()
    expect(manager.images.value.get(url)?.src).toBe('blob:test-2')
    expect(fetchImage).toHaveBeenCalledTimes(1)
    manager.setOnline(true)
    await tick()
    expect(manager.images.value.get(url)?.src).toBe('blob:test-3')
    expect(manager.resources.value[0].status).toBe('ready')
  })

  it('清空包括历史缓存，已显示的图片保持可用，迟到的后台请求不会回填', async () => {
    disk.set('old', new Blob(['old']))
    manager.reset(cache, catalog(url, base + 'a.png'))
    manager.setVisible(['0'])
    await tick()
    expect(manager.cachedCount.value).toBe(2)
    const later = Promise.withResolvers<Response>()
    fetchImage.mockReturnValueOnce(later.promise)
    manager.preloadAll()
    expect(await manager.clearCache()).toBe(true)
    later.resolve(response())
    await tick()
    expect(manager.cachedCount.value).toBe(0)
    expect(disk.size).toBe(0)
    expect(manager.images.value.get(url)?.src).toBe('blob:test-1')
    expect(manager.resources.value[1].status).toBe('idle')
    manager.setVisible([])
    manager.setVisible(['0'])
    await tick()
    expect(manager.cachedCount.value).toBe(1)
  })

  it('单项清理等待已登记的写入，清理失败保留原有记录', async () => {
    const gate = Promise.withResolvers<void>()
    cache.write.mockImplementationOnce(async (key, blob) => {
      await gate.promise
      disk.set(key, blob)
    })
    manager.reset(cache, catalog(url))
    manager.preloadAll()
    await tick()
    const clear = manager.clearCache(first)
    expect(manager.clearing.value).toBe(true)
    expect(cache.remove).not.toHaveBeenCalled()
    gate.resolve()
    expect(await clear).toBe(true)
    expect(disk.has(first)).toBe(false)
    manager.load(first)
    await tick()
    cache.remove.mockRejectedValueOnce(new Error('blocked'))
    expect(await manager.clearCache(first)).toBe(false)
    expect(manager.cachedCount.value).toBe(1)
  })

  it('身份或配置变化会取消之前的任务，迟到的解码只释放对象 URL', async () => {
    const slow = Promise.withResolvers<void>()
    decode.mockReturnValueOnce(slow.promise)
    manager.reset(cache, catalog(url))
    manager.setVisible(['0'])
    await tick()
    const previous = manager.resources.value
    manager.reset(cache, catalog(base + 'other.png'))
    slow.resolve()
    await tick()
    expect(fetchImage.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(manager.resources.value).not.toBe(previous)
    expect(manager.images.value.size).toBe(0)
    expect(cache.write).not.toHaveBeenCalled()
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:test-1')
  })

  it('禁存响应和存储异常不阻断当前显示，后台不会虚报缓存成功', async () => {
    cache.list.mockRejectedValueOnce(new Error('blocked'))
    cache.write.mockRejectedValueOnce(new Error('quota'))
    fetchImage
      .mockResolvedValueOnce(response())
      .mockResolvedValueOnce(response('abc', 200, 'no-store'))
    manager.reset(cache, catalog(url, base + 'b.png'))
    manager.setVisible(['0'])
    manager.preloadAll()
    await tick()
    expect(manager.cacheError.value).toBe(true)
    expect(manager.images.value.size).toBe(1)
    expect(manager.resources.value[0]).toMatchObject({ status: 'ready', cached: false })
    expect(manager.resources.value[1]).toMatchObject({
      status: 'failed',
      error: '图源不允许持久缓存',
    })
    expect(manager.cachedBytes.value).toBe(0)
    expect(cache.write).toHaveBeenCalledTimes(1)
  })
})
