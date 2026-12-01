import { Blob as NodeBlob } from 'node:buffer'
import { md5 } from 'js-md5'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TileCacheScope } from '@/packages/map/src/utils/tileCacheScope'

const base = 'https://tiles.example.test/tiles'
const otherBase = 'https://other.example.test/tiles'
const code = 'a'
const tilePath = '/tiles_a/10/1_2.png'
const userA = { owner: 'user-1', version: '["one","two"]' }
const userB = { owner: 'user-2', version: '["one","two"]' }
const publicScope = { owner: 'public', version: '["one","two"]' }
const missing = () => new DOMException('文件不存在', 'NotFoundError')
const hours = (amount: number) => amount * 60 * 60 * 1000

class TestDirectory {
  readonly kind = 'directory'
  readonly directories = new Map<string, TestDirectory>()
  readonly files = new Map<string, Blob>()

  constructor(readonly name: string) {}

  async getDirectoryHandle(name: string, { create = false } = {}) {
    let directory = this.directories.get(name)
    if (!directory) {
      if (!create) throw missing()
      directory = new TestDirectory(name)
      this.directories.set(name, directory)
    }
    return directory
  }

  async getFileHandle(name: string, { create = false } = {}) {
    if (!this.files.has(name)) {
      if (!create) throw missing()
      this.files.set(name, new Blob())
    }
    return {
      getFile: async () => {
        const file = this.files.get(name)
        if (file) return file
        throw missing()
      },
      createWritable: async () => {
        let blob = new Blob()
        return {
          write: async (data: Blob) => {
            blob = data
          },
          close: async () => {
            this.files.set(name, blob)
          },
          abort: async () => {},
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

let root: TestDirectory
let tileCache: typeof import('@/packages/map/src/utils/tileCache')
let cacheStorage: Map<string, Set<string>>

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-02T00:00:00.000Z'))
  root = new TestDirectory('root')
  cacheStorage = new Map()
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } })
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('caches', {
    keys: async () => [...cacheStorage.keys()],
    open: async (name: string) => ({
      keys: async () => [...(cacheStorage.get(name) ?? [])].map(url => new Request(url)),
      delete: async (request: Request) => cacheStorage.get(name)?.delete(request.url),
    }),
    delete: async (name: string) => cacheStorage.delete(name),
  })
  tileCache = await import('@/packages/map/src/utils/tileCache')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const request = (scope: TileCacheScope, source = base) => ({
  base: source,
  code,
  level: 10,
  url: source + tilePath,
  scope,
})

const writeTile = async (scope: TileCacheScope, content: string, source = base) => {
  await tileCache.openTileCache(request(scope, source)).write(new Blob([content]), () => true)
}

const readTile = async (scope: TileCacheScope, source = base) => {
  const file = await tileCache.openTileCache(request(scope, source)).read()
  return file?.text()
}

describe('瓦片缓存隔离与清理', () => {
  it('识别并清理旧瓦片，不读取或迁移没有账号范围的内容', async () => {
    const oldRoot = await root.getDirectoryHandle('map-tiles', { create: true })
    const legacy = await oldRoot.getDirectoryHandle(md5(base), { create: true })
    const onlyTiles = await oldRoot.getDirectoryHandle(md5(otherBase), { create: true })
    await legacy.getDirectoryHandle('tiles_a', { create: true })
    await legacy.getDirectoryHandle('other-data', { create: true })
    await onlyTiles.getDirectoryHandle('tiles_a', { create: true })
    const oldTile = 'n=tiles-a&v=3&t=image&m=cors'
    const mixed = 'tiles-b->[2,cors]'
    const fonts = 'n=fonts&v=3&t=font&m=cors'
    const unrelated = 'n=tiles-a&v=3&t=font&m=cors'
    const other = base + '/other.png'
    cacheStorage.set(oldTile, new Set([base + tilePath]))
    cacheStorage.set(mixed, new Set([base + '/tiles_b/10/1_2.png', other]))
    cacheStorage.set(fonts, new Set(['https://assets.example.test/font.woff2']))
    cacheStorage.set(unrelated, new Set([base + tilePath]))

    await tileCache.maintainTileCache(base, null)

    expect([...legacy.directories.keys()]).toEqual(['other-data'])
    expect([...oldRoot.directories.keys()]).toEqual([md5(base)])
    expect(cacheStorage.has(oldTile)).toBe(false)
    expect([...cacheStorage.get(mixed)!]).toEqual([other])
    expect(cacheStorage.has(fonts)).toBe(true)
    expect(cacheStorage.has(unrelated)).toBe(true)
    await tileCache.maintainTileCache(base, userA)
    expect(await readTile(userA)).toBeUndefined()
  })

  it('按图源、账号和版本区分同一坐标的瓦片，切换会清理旧用户和过时版本', async () => {
    await tileCache.maintainTileCache(base, userA)
    await writeTile(userA, 'A')
    await tileCache.maintainTileCache(base, publicScope)
    await writeTile(publicScope, '公共')
    await tileCache.maintainTileCache(otherBase, userA)
    await writeTile(userA, 'A 的另一图源', otherBase)
    await tileCache.maintainTileCache(base, userB, userA.owner)

    expect(await readTile(userB)).toBeUndefined()
    expect(await readTile(userA)).toBeUndefined()
    expect(await readTile(publicScope)).toBe('公共')
    expect(await readTile(userA, otherBase)).toBe('A 的另一图源')

    await writeTile(userB, 'B')
    const { tileCaches } = await tileCache.listStorageCaches()
    expect(tileCaches).toHaveLength(3)
    const selected = tileCaches.find(tile => tile.owner === userB.owner)!
    await tileCache.clearTileCache(selected)
    expect(await readTile(userB)).toBeUndefined()
    expect(await readTile(publicScope)).toBe('公共')

    const newVersion = { ...publicScope, version: '["one/two","版本"]' }
    await tileCache.maintainTileCache(base, newVersion)
    expect(await readTile(publicScope)).toBeUndefined()
    expect(await readTile(newVersion)).toBeUndefined()
    await writeTile(newVersion, '更新后的公共图')
    expect(await readTile(newVersion)).toBe('更新后的公共图')
  })

  it('用实际访问续期，清理多个图源闲置超过一天的用户缓存并保留公共图', async () => {
    const start = Date.now()
    await tileCache.maintainTileCache(base, userA)
    await writeTile(userA, 'A')
    await tileCache.maintainTileCache(otherBase, userB)
    await writeTile(userB, 'B', otherBase)
    await tileCache.maintainTileCache(base, publicScope)
    await writeTile(publicScope, '公共')

    vi.setSystemTime(start + hours(23))
    expect(await readTile(userA)).toBe('A')
    vi.setSystemTime(start + hours(25))
    await tileCache.maintainTileCache(base, null)

    expect(await readTile(userB, otherBase)).toBeUndefined()
    expect(await readTile(userA)).toBe('A')
    expect(await readTile(publicScope)).toBe('公共')
  })

  it('读取同一底图同层级的相邻瓦片时复用已打开的目录', async () => {
    await tileCache.maintainTileCache(base, userA)
    const first = request(userA)
    const second = { ...first, url: first.url.replace('/1_2.png', '/2_2.png') }
    await tileCache.openTileCache(first).write(new Blob(['第一片']), () => true)
    await tileCache.openTileCache(second).write(new Blob(['第二片']), () => true)

    vi.resetModules()
    const otherTab = await import('@/packages/map/src/utils/tileCache')
    const openDirectory = vi.spyOn(TestDirectory.prototype, 'getDirectoryHandle')
    try {
      expect(await (await otherTab.openTileCache(first).read())?.text()).toBe('第一片')
      expect(openDirectory).toHaveBeenCalled()
      openDirectory.mockClear()

      const neighbor = await otherTab.openTileCache(second).read()
      expect(await neighbor?.text()).toBe('第二片')
      expect(openDirectory).not.toHaveBeenCalled()
    } finally {
      openDirectory.mockRestore()
    }
  })

  it('另一页面删掉并重建相同范围后，旧请求不能复活原内容', async () => {
    await tileCache.maintainTileCache(base, userA)
    const pending = tileCache.openTileCache(request(userA))
    expect(await pending.read()).toBeNull()
    vi.resetModules()
    const otherTab = await import('@/packages/map/src/utils/tileCache')
    await otherTab.maintainTileCache(base, null, userA.owner)
    await otherTab.maintainTileCache(base, userA)
    await pending.write(new Blob(['旧内容']), () => true)
    expect(await readTile(userA)).toBeUndefined()

    await writeTile(userA, 'A')
    const late = tileCache.openTileCache(request(userA))
    expect(await (await late.read())?.text()).toBe('A')
    const { tileCaches } = await otherTab.listStorageCaches()
    await otherTab.clearTileCache(tileCaches[0])
    await late.write(new Blob(['旧内容']), () => true)
    expect(await readTile(userA)).toBeUndefined()
  })
})
