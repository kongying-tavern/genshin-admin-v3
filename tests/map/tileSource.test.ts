import type { TileCacheScope, TileSession } from '@/packages/map/src/utils/tileCacheScope'
import type { createTileSource } from '@/packages/map/src/utils/tileSource'
import { md5 } from 'js-md5'
import { Blob as NodeBlob } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const gate = vi.hoisted(() => ({ allowed: true, epoch: 0 }))
vi.mock('@/packages/map/src/utils/tileServiceWorker', () => ({
  tileCacheAllowed: () => gate.allowed,
  tileCacheEpoch: () => gate.epoch,
  waitForTileWorker: async () => gate.allowed,
}))

const base = 'https://oss.example.test/assets'
const index = { x: -1, y: 2, z: -3 }
const url = `${base}/tiles_twt/10/-1_2.png`
const legacyKey = 'n=tiles-twt&v=3&t=image&m=cors'
const response = (body = 'image', type = 'image/png', status = 200) =>
  new Response(body, { status, headers: { 'Content-Type': type } })
const publicScope = { owner: 'public', version: JSON.stringify(['twt']) }

const makeSession = (
  scope: TileCacheScope | null = publicScope,
  controller = new AbortController(),
  isPrivate = scope?.owner.startsWith('user-') ?? false,
): TileSession => ({
  key: scope?.owner ?? 'uncached',
  private: isPrivate,
  scope,
  signal: controller.signal,
})

const missing = () => new DOMException('文件不存在', 'NotFoundError')

class TestDirectory {
  kind = 'directory'
  directories = new Map<string, TestDirectory>()
  files = new Map<string, Blob>()

  constructor(
    readonly name: string,
    readonly beforeWrite: () => Promise<void>,
    readonly abort: () => void,
  ) {}

  getDirectoryHandle = vi.fn(async (name: string, { create = false } = {}) => {
    let entry = this.directories.get(name)
    if (!entry) {
      if (!create) throw missing()
      entry = new TestDirectory(name, this.beforeWrite, this.abort)
      this.directories.set(name, entry)
    }
    return entry
  })

  async getFileHandle(name: string, { create = false } = {}) {
    if (!this.files.has(name)) {
      if (!create) throw missing()
      this.files.set(name, new Blob())
    }
    return {
      getFile: async () => this.files.get(name),
      createWritable: async () => {
        let written: Blob
        return {
          write: async (blob: Blob) => {
            if (blob.type.startsWith('image/')) await this.beforeWrite()
            written = blob
          },
          close: async () => this.files.set(name, written),
          abort: async () => this.abort(),
        }
      },
    }
  }

  async removeEntry(name: string) {
    if (!this.directories.delete(name) && !this.files.delete(name)) throw missing()
  }

  async *values() {
    yield* this.directories.values()
  }
}

const makeCacheStorage = () => {
  const sources = new Map<string, Map<string, Response>>()
  const get = (name: string) => {
    const cache = sources.get(name) ?? new Map<string, Response>()
    sources.set(name, cache)
    return cache
  }
  const storage = {
    keys: async () => [...sources.keys()],
    delete: async (name: string) => sources.delete(name),
    match: vi.fn(async (url: string, { cacheName }: CacheQueryOptions & { cacheName: string }) =>
      sources.get(cacheName)?.get(url)?.clone(),
    ),
    open: async (name: string) => ({
      keys: async () => [...get(name).keys()].map(url => new Request(url)),
      delete: async (key: string | Request) =>
        get(name).delete(typeof key === 'string' ? key : key.url),
    }),
  }
  return { storage, get }
}

const makeBitmap = () => ({ close: vi.fn() }) as unknown as ImageBitmap
const fetchTile = vi.fn<typeof fetch>()
const createBitmap = vi.fn<(blob: Blob) => Promise<ImageBitmap>>()
const beforeWrite = vi.fn<() => Promise<void>>()
const abortWrite = vi.fn()
let root: TestDirectory
let cacheStorage: ReturnType<typeof makeCacheStorage>
let load: ReturnType<typeof createTileSource>
let makeSource: typeof createTileSource
let listCaches: typeof import('@/packages/map/src/utils/tileCache').listStorageCaches
let clear: typeof import('@/packages/map/src/utils/tileCache').clearTileCache
let maintain: typeof import('@/packages/map/src/utils/tileCache').maintainTileCache
let session: TileSession

beforeEach(async () => {
  vi.resetModules()
  fetchTile.mockReset().mockImplementation(async () => response())
  createBitmap.mockReset().mockImplementation(async () => makeBitmap())
  beforeWrite.mockReset().mockResolvedValue(undefined)
  abortWrite.mockReset()
  root = new TestDirectory('root', beforeWrite, abortWrite)
  cacheStorage = makeCacheStorage()
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } })
  vi.stubGlobal('caches', cacheStorage.storage)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('fetch', fetchTile)
  vi.stubGlobal('createImageBitmap', createBitmap)
  gate.allowed = true
  gate.epoch = 0
  const source = await import('@/packages/map/src/utils/tileSource')
  const cache = await import('@/packages/map/src/utils/tileCache')
  makeSource = source.createTileSource
  load = makeSource(base)
  listCaches = cache.listStorageCaches
  clear = cache.clearTileCache
  maintain = cache.maintainTileCache
  session = makeSession()
  await maintain(base, publicScope)
})

afterEach(() => vi.unstubAllGlobals())

describe('底图瓦片来源', () => {
  it('公共瓦片以版本区分 HTTP 缓存，保留图层 URL 并省略 Cookie', async () => {
    await expect(load('twt', undefined, index, session)).resolves.toMatchObject({
      url,
      byteLength: 5,
    })
    await load('twt', 'webp', { x: 1, y: 0, z: 0 }, session)
    expect(fetchTile).toHaveBeenNthCalledWith(
      1,
      `${url}?tileVersion=${md5(publicScope.version)}`,
      expect.objectContaining({ mode: 'cors', credentials: 'omit', cache: 'default' }),
    )
    expect(fetchTile).toHaveBeenNthCalledWith(
      2,
      `${base}/tiles_twt/13/1_0.webp?tileVersion=${md5(publicScope.version)}`,
      expect.objectContaining({ mode: 'cors', credentials: 'omit', cache: 'default' }),
    )

    const updated = { owner: 'public', version: '["twt2"]' }
    await maintain(base, updated)
    await load('twt', undefined, index, makeSession(updated))
    expect(fetchTile).toHaveBeenLastCalledWith(
      `${url}?tileVersion=${md5(updated.version)}`,
      expect.objectContaining({ credentials: 'omit', cache: 'default' }),
    )
  })

  it('瓦片返回 401 时上报鉴权失效，不解码也不写入缓存', async () => {
    const { isTileAuthLost } = await import('@/packages/map/src/utils/tileAuth')
    fetchTile.mockImplementation(async () => response('<html>401</html>', 'text/html', 401))

    await expect(load('twt', undefined, index, session)).resolves.toBeNull()

    expect(isTileAuthLost()).toBe(true)
    expect(createBitmap).not.toHaveBeenCalled()
    expect(beforeWrite).not.toHaveBeenCalled()
  })

  it('使用同源代理回源时沿用资源服务器的缓存标识', async () => {
    const proxiedLoad = makeSource(base, '/__tile_proxy')
    const scope = { owner: 'user-1', version: '["twt","twt-beta"]' }
    const privateSession = makeSession(scope)
    await maintain(base, scope)

    await expect(proxiedLoad('twt', undefined, index, privateSession)).resolves.toMatchObject({
      url,
    })
    expect(fetchTile).toHaveBeenCalledWith(
      '/__tile_proxy/tiles_twt/10/-1_2.png',
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    )

    await expect(load('twt', undefined, index, privateSession)).resolves.toMatchObject({ url })
    expect(fetchTile).toHaveBeenCalledOnce()
  })

  it('固定代理 Cookie 跳过缓存，浏览器凭据仍由瓦片会话决定', async () => {
    await load('twt', undefined, index, session)
    const proxiedLoad = makeSource(base, '/__tile_proxy', true)
    fetchTile.mockClear().mockImplementation(async () => response('fresh'))
    beforeWrite.mockClear()

    await proxiedLoad('twt', undefined, index, session)
    await load('twt', undefined, index, makeSession(null, new AbortController(), true))
    await load('twt', undefined, index, makeSession(null))

    expect(fetchTile).toHaveBeenNthCalledWith(
      1,
      '/__tile_proxy/tiles_twt/10/-1_2.png',
      expect.objectContaining({ credentials: 'omit', cache: 'no-store' }),
    )
    expect(fetchTile).toHaveBeenNthCalledWith(
      2,
      url,
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    )
    expect(fetchTile).toHaveBeenNthCalledWith(
      3,
      url,
      expect.objectContaining({ credentials: 'omit', cache: 'no-store' }),
    )
    expect(beforeWrite).not.toHaveBeenCalled()
  })

  it('重建图层后继续从 OPFS 读取原始图片，并独立解码位图', async () => {
    const first = await load('twt', undefined, index, session)
    fetchTile.mockRejectedValue(new Error('断网'))
    const next = await makeSource(base)('twt', undefined, index, session)

    expect(first?.byteLength).toBe(5)
    expect(next?.byteLength).toBe(first?.byteLength)
    expect(next?.image).not.toBe(first?.image)
    expect(fetchTile).toHaveBeenCalledOnce()
  })

  it('坏文件跳过旧库，仅回源一次并覆盖坏文件', async () => {
    await load('twt', undefined, index, session)
    cacheStorage.get(legacyKey).set(url, response('旧图'))
    fetchTile.mockClear()
    createBitmap.mockRejectedValueOnce(new Error('坏文件'))

    await expect(load('twt', undefined, index, session)).resolves.toMatchObject({
      url,
      byteLength: 5,
    })
    expect(fetchTile).toHaveBeenCalledOnce()
    expect(cacheStorage.storage.match).not.toHaveBeenCalled()
    expect(cacheStorage.get(legacyKey).has(url)).toBe(true)
  })

  it('旧 Cache Storage 和无身份的 OPFS 条目残留时也不读取', async () => {
    cacheStorage.get(legacyKey).set(url, response('last-account'))
    const legacyRoot = await root.getDirectoryHandle('map-tiles', { create: true })
    const source = await legacyRoot.getDirectoryHandle(md5(base), { create: true })
    const map = await source.getDirectoryHandle('tiles_twt', { create: true })
    const level = await map.getDirectoryHandle('10', { create: true })
    level.files.set('-1_2.png', new Blob(['last-account']))

    await expect(load('twt', undefined, index, session)).resolves.toMatchObject({ byteLength: 5 })
    expect(fetchTile).toHaveBeenCalledOnce()
    expect(cacheStorage.storage.match).not.toHaveBeenCalled()
  })

  it('A 和 B 请求相同资源 URL 时分别读取各自账号的瓦片', async () => {
    const first = { owner: 'user-1', version: '["twt","twt-beta"]' }
    const second = { ...first, owner: 'user-2' }
    const firstSession = makeSession(first)
    const secondSession = makeSession(second)
    await maintain(base, first)
    fetchTile.mockResolvedValueOnce(response('A'))
    await expect(load('twt', undefined, index, firstSession)).resolves.toMatchObject({
      byteLength: 1,
    })
    await maintain(base, second)
    fetchTile.mockResolvedValueOnce(response('BBBB'))
    await expect(load('twt', undefined, index, secondSession)).resolves.toMatchObject({
      byteLength: 4,
    })

    fetchTile.mockRejectedValue(new Error('断网'))
    await expect(load('twt', undefined, index, secondSession)).resolves.toMatchObject({
      byteLength: 4,
    })
    expect(fetchTile).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['HTML', 'text/html', 200],
    ['部分响应', 'image/png', 206],
    ['错误响应', 'image/png', 404],
  ])('跳过 %s 的持久化', async (_, mime, status) => {
    fetchTile.mockImplementation(async () => response('响应', mime, status))
    if (mime === 'text/html') createBitmap.mockRejectedValueOnce(new Error('无效图片'))
    await load('twt', undefined, index, session)
    expect(beforeWrite).not.toHaveBeenCalled()
  })

  it('Beta 图片禁止 HTTP 缓存，但仍可从本人 OPFS 读取', async () => {
    const scope = { owner: 'user-1', version: '["twt","twt-beta"]' }
    const privateSession = makeSession(scope)
    await maintain(base, scope)
    fetchTile.mockImplementation(
      async () =>
        new Response('image', {
          headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' },
        }),
    )

    await expect(load('twt', undefined, index, privateSession)).resolves.toMatchObject({ url })
    fetchTile.mockRejectedValue(new Error('断网'))
    await expect(load('twt', undefined, index, privateSession)).resolves.toMatchObject({ url })
    expect(fetchTile).toHaveBeenCalledExactlyOnceWith(
      url,
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    )
    expect(beforeWrite).toHaveBeenCalledOnce()
  })

  it('扩展名含查询串的瓦片只回源，保留同路径的有效 Beta 缓存', async () => {
    const scope = { owner: 'user-1', version: 'beta' }
    const privateSession = makeSession(scope)
    await maintain(base, scope)
    await load('simulanka', 'png', index, privateSession)
    fetchTile.mockClear().mockResolvedValue(response('variant'))

    const variant = await load('simulanka', 'png?variant=1', index, privateSession)
    expect(variant?.byteLength).toBe(7)
    expect(fetchTile).toHaveBeenCalledExactlyOnceWith(
      `${base}/tiles_simulanka/10/-1_2.png?variant=1`,
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    )
    expect(beforeWrite).toHaveBeenCalledOnce()

    fetchTile.mockRejectedValue(new Error('断网'))
    await expect(load('simulanka', 'png?variant=1', index, privateSession)).resolves.toBeNull()
    await expect(load('simulanka', 'png', index, privateSession)).resolves.toMatchObject({
      byteLength: 5,
    })
  })

  it('OPFS 不可用和写盘失败都可返回网络图片', async () => {
    vi.stubGlobal('navigator', {})
    await expect(load('twt', undefined, index, session)).resolves.toMatchObject({ url })
    expect(beforeWrite).not.toHaveBeenCalled()

    vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } })
    beforeWrite.mockRejectedValueOnce(new Error('配额不足'))
    await expect(load('twt', undefined, index, session)).resolves.toMatchObject({ url })
    expect(abortWrite).toHaveBeenCalledOnce()
  })

  it('请求取消后释放位图，另一张地图仍可读同一片', async () => {
    const controller = new AbortController()
    const decoding = Promise.withResolvers<ImageBitmap>()
    const started = Promise.withResolvers<void>()
    const abortedBitmap = makeBitmap()
    createBitmap.mockImplementationOnce(() => {
      started.resolve()
      return decoding.promise
    })

    const abandoned = load('twt', undefined, index, session, controller.signal)
    await started.promise
    controller.abort()
    decoding.resolve(abortedBitmap)
    await expect(abandoned).resolves.toBeNull()
    expect(abortedBitmap.close).toHaveBeenCalledOnce()
    expect(beforeWrite).not.toHaveBeenCalled()
    await expect(load('twt', undefined, index, session, controller.signal)).resolves.toBeNull()
    await expect(load('twt', undefined, index, session)).resolves.toMatchObject({ url })
    expect(beforeWrite).toHaveBeenCalledOnce()
    expect(fetchTile).toHaveBeenCalledTimes(2)
  })

  it.each([200, 401])('A 会话作废后取消网络，丢弃迟到的 %s 响应', async status => {
    const { isTileAuthLost } = await import('@/packages/map/src/utils/tileAuth')
    const controller = new AbortController()
    const first = { owner: 'user-1', version: '["twt","twt-beta"]' }
    const firstSession = makeSession(first, controller)
    const pending = Promise.withResolvers<Response>()
    const started = Promise.withResolvers<AbortSignal>()
    await maintain(base, first)
    fetchTile.mockImplementationOnce((_url, options) => {
      started.resolve(options!.signal!)
      return pending.promise
    })

    const abandoned = load('twt', undefined, index, firstSession)
    const networkSignal = await started.promise
    controller.abort()
    expect(networkSignal.aborted).toBe(true)
    await expect(load('twt', undefined, index, session)).resolves.toMatchObject({ url })
    pending.resolve(response('A', 'image/png', status))

    await expect(abandoned).resolves.toBeNull()
    expect(isTileAuthLost()).toBe(false)
    expect(createBitmap).toHaveBeenCalledOnce()
    expect(beforeWrite).toHaveBeenCalledOnce()
  })

  it('控制器确认前禁止取图，控制器切换期间结束的响应不解码也不落盘', async () => {
    gate.allowed = false
    await expect(load('twt', undefined, index, session)).resolves.toBeNull()
    expect(fetchTile).not.toHaveBeenCalled()

    gate.allowed = true
    fetchTile.mockImplementationOnce(async () => {
      gate.epoch++
      return response()
    })
    await expect(load('twt', undefined, index, session)).resolves.toBeNull()
    expect(createBitmap).not.toHaveBeenCalled()
    expect(beforeWrite).not.toHaveBeenCalled()
  })
})

describe('按底图清理瓦片', () => {
  it('按作用域列出瓦片，清理目标时保留字体和其他图源', async () => {
    const anotherBase = 'https://oss.example.test/another'
    cacheStorage.get('n=fonts&v=3&t=font&m=cors')
    await maintain(anotherBase, publicScope)
    await load('twt', undefined, index, session)
    await makeSource(anotherBase)('twt', undefined, index, session)

    const { cacheKeys, tileCaches } = await listCaches()
    const first = tileCaches.find(tile => tile.sourceKey === md5(base))!
    expect(tileCaches).toHaveLength(2)
    expect(cacheKeys).toEqual(['n=fonts&v=3&t=font&m=cors'])
    expect(first).toMatchObject({ code: 'twt', owner: 'public', version: md5(publicScope.version) })
    await clear(first)

    expect((await listCaches()).tileCaches.map(tile => tile.sourceKey)).toEqual([md5(anotherBase)])
  })

  it('等待在途写入失效，只让选中的底图在清理后回源', async () => {
    await load('twt', undefined, index, session)
    await load('other', undefined, index, session)
    const { tileCaches } = await listCaches()
    const selected = tileCaches.find(entry => entry.code === 'twt')!
    const started = Promise.withResolvers<void>()
    const released = Promise.withResolvers<void>()
    beforeWrite.mockImplementationOnce(() => {
      started.resolve()
      return released.promise
    })

    const loading = load('twt', undefined, { ...index, x: 1 }, session)
    await started.promise
    const clearing = clear(selected)
    released.resolve()
    await Promise.all([loading, clearing])
    expect(abortWrite).toHaveBeenCalledOnce()

    fetchTile.mockClear()
    await load('other', undefined, index, session)
    await load('twt', undefined, index, session)
    expect(fetchTile).toHaveBeenCalledOnce()
    expect(fetchTile).toHaveBeenCalledWith(
      `${url}?tileVersion=${md5(publicScope.version)}`,
      expect.anything(),
    )
  })
})
