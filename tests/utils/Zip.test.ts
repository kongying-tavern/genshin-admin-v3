import { createHash, webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  asset: { id: 'test-wasm', sha256: '', byteLength: 0, url: '', mime: 'application/wasm' },
  get: vi.fn<(name: string) => Promise<DBType.FileCache | undefined>>(),
  put: vi.fn<(record: DBType.FileCache) => Promise<string>>(),
  fetch: vi.fn<typeof fetch>(),
  createWorker: vi.fn(),
}))

vi.mock('virtual:embedded-assets', () => ({ sevenZipWasm: mocks.asset }))
vi.mock('@/database', () => ({ cache: { file: { get: mocks.get, put: mocks.put } } }))
vi.mock('@/worker/zip.worker?worker', () => ({
  default: class {
    constructor() {
      mocks.createWorker()
    }
  },
}))

const wasm = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0).buffer
const differentWasm = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 1).buffer
const sha256 = createHash('sha256').update(new Uint8Array(wasm)).digest('hex')
const cacheKey = `embedded:${mocks.asset.id}:${sha256}`
const legacyKey = '7zz.wasm'
const assetUrl = '/app/assets/embedded/7zz.wasm'

describe('7-Zip WASM 缓存', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.resetAllMocks()
    vi.stubGlobal('crypto', webcrypto)
    vi.stubGlobal('fetch', mocks.fetch)
    Object.assign(mocks.asset, { sha256, byteLength: wasm.byteLength, url: assetUrl })
    mocks.get.mockResolvedValue(undefined)
    mocks.put.mockResolvedValue(cacheKey)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('预热、并发调用和后续读取共用同一份字节，且预热不创建 Worker', async () => {
    const { Zip } = await import('@/utils/Zip')
    mocks.fetch.mockResolvedValue(new Response(wasm))

    const preloading = Zip.preloadWasm()
    const firstRead = Zip.getWasmBinary()
    expect(Zip.getWasmBinary()).toBe(firstRead)
    const [, cachedBytes] = await Promise.all([preloading, firstRead])

    expect(cachedBytes).toEqual(wasm)
    expect(await Zip.getWasmBinary()).toBe(cachedBytes)
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(assetUrl)
    expect(mocks.put).toHaveBeenCalledExactlyOnceWith({ name: cacheKey, buffer: wasm })
    expect(mocks.createWorker).not.toHaveBeenCalled()
  })

  it('资源 URL 变化后仍按内容摘要复用有效字节', async () => {
    mocks.asset.url = '/other-deploy/assets/embedded/7zz.wasm'
    mocks.get.mockResolvedValueOnce({ name: cacheKey, buffer: wasm })
    const { Zip } = await import('@/utils/Zip')

    expect(await Zip.getWasmBinary()).toBe(wasm)
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith(cacheKey)
    expect(mocks.fetch).not.toHaveBeenCalled()
    expect(mocks.put).not.toHaveBeenCalled()
  })

  it('校验旧缓存摘要后迁移到版本化的键', async () => {
    mocks.get
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ name: legacyKey, buffer: wasm })
    const { Zip } = await import('@/utils/Zip')

    expect(await Zip.getWasmBinary()).toBe(wasm)
    expect(mocks.get.mock.calls).toEqual([[cacheKey], [legacyKey]])
    expect(mocks.put).toHaveBeenCalledExactlyOnceWith({ name: cacheKey, buffer: wasm })
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('缓存字节大小相同但摘要有误时重新下载', async () => {
    mocks.get
      .mockResolvedValueOnce({ name: cacheKey, buffer: differentWasm })
      .mockResolvedValueOnce({ name: legacyKey, buffer: differentWasm })
    mocks.fetch.mockResolvedValue(new Response(wasm))
    const { Zip } = await import('@/utils/Zip')

    expect(await Zip.getWasmBinary()).toEqual(wasm)
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(assetUrl)
    expect(mocks.put).toHaveBeenCalledExactlyOnceWith({ name: cacheKey, buffer: wasm })
  })

  it('读取和写入 IndexedDB 失败时仍返回已验证的网络字节', async () => {
    mocks.get.mockRejectedValue(new Error('无法读取 IndexedDB'))
    mocks.put.mockRejectedValue(new Error('无法写入 IndexedDB'))
    mocks.fetch.mockResolvedValue(new Response(wasm))
    const { Zip } = await import('@/utils/Zip')

    await Zip.preloadWasm()
    expect(await Zip.getWasmBinary()).toEqual(wasm)
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
  })

  it('IndexedDB 回填尚未结束时便可使用字节', async () => {
    const { promise, resolve } = Promise.withResolvers<string>()
    mocks.put.mockReturnValue(promise)
    mocks.fetch.mockResolvedValue(new Response(wasm))
    const { Zip } = await import('@/utils/Zip')

    try {
      expect(await Zip.getWasmBinary()).toEqual(wasm)
      expect(mocks.put).toHaveBeenCalledExactlyOnceWith({ name: cacheKey, buffer: wasm })
    } finally {
      resolve(cacheKey)
    }
  })

  it.each([
    ['HTTP 错误', () => new Response(null, { status: 404 }), false],
    ['部分响应', () => new Response(wasm, { status: 206 }), false],
    [
      '包含 Content-Range 的响应',
      () => new Response(wasm, { headers: { 'Content-Range': 'bytes 0-7/8' } }),
      false,
    ],
    ['错误长度', () => new Response(wasm.slice(0, 3)), true],
    ['错误摘要', () => new Response(differentWasm), true],
  ])('%s 不入库，后续读取可以重试', async (_label, invalidResponse, reload) => {
    mocks.fetch.mockResolvedValueOnce(invalidResponse()).mockResolvedValueOnce(new Response(wasm))
    const { Zip } = await import('@/utils/Zip')

    await expect(Zip.preloadWasm()).rejects.toThrow('7-Zip WASM')
    expect(mocks.put).not.toHaveBeenCalled()
    expect(await Zip.getWasmBinary()).toEqual(wasm)
    expect(mocks.fetch.mock.calls).toEqual([
      [assetUrl],
      reload ? [assetUrl, { cache: 'reload' }] : [assetUrl],
    ])
    expect(mocks.put).toHaveBeenCalledTimes(1)
  })

  it('损坏响应只改变下一次请求的 HTTP 缓存模式', async () => {
    mocks.fetch
      .mockResolvedValueOnce(new Response(differentWasm))
      .mockRejectedValueOnce(new Error('网络不可用'))
      .mockResolvedValueOnce(new Response(wasm))
    const { Zip } = await import('@/utils/Zip')

    await expect(Zip.preloadWasm()).rejects.toThrow('内容校验失败')
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    await expect(Zip.getWasmBinary()).rejects.toThrow('网络不可用')
    expect(await Zip.getWasmBinary()).toEqual(wasm)
    expect(mocks.fetch.mock.calls).toEqual([
      [assetUrl],
      [assetUrl, { cache: 'reload' }],
      [assetUrl],
    ])
  })
})
