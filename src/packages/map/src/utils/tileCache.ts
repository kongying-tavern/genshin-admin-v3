import { md5 } from 'js-md5'
import type { TileCacheScope } from './tileCacheScope'
import { normalizeTileBase, parseTileUrl } from './tileUrl'

const ROOT_DIRECTORY = 'map-tiles'
const SCOPED_DIRECTORY = 'scoped-v1'
const MAP_PREFIX = 'tiles_'
const SCOPE_MARKER = 'scope.json'
const OWNER_ACCESS_MARKER = 'last-used'
const USER_MAX_IDLE_MS = 24 * 60 * 60 * 1000
const OWNER_ACCESS_REFRESH_MS = 60 * 1000
const MAX_LEVEL_HANDLES = 64
const digestName = /^[0-9a-f]{32}$/
const legacyCacheV3 = /^n=tiles-([A-Za-z0-9]+)&v=3&t=image&m=(?:cors|no-cors|same-origin)$/
const legacyCacheV2 = /^tiles-([A-Za-z0-9]+)->\[2,(?:cors|no-cors|same-origin)\]$/

export interface TileCacheEntry {
  sourceKey: string
  source?: string
  owner: string
  version: string
  code: string
}

type CacheSelection = Omit<TileCacheEntry, 'source'>

interface TileCacheRequest {
  base: string
  code: string
  level: number
  url: string
  scope: TileCacheScope
}

interface ScopeMarker {
  version: string
  generation: string
}

interface VersionHandles {
  owner: FileSystemDirectoryHandle
  directory: FileSystemDirectoryHandle
  marker: ScopeMarker
}

const tileSourceKey = (base: string) => md5(base)
const mapDirectoryName = (code: string) => MAP_PREFIX + encodeURIComponent(code)
const isUserOwner = (owner: string) => owner.startsWith('user-') && owner.length > 'user-'.length
const versionPath = ({ sourceKey, owner, version }: Omit<CacheSelection, 'code'>) =>
  `${sourceKey}/${encodeURIComponent(owner)}/${version}`

const decodeName = (name: string) => {
  try {
    return decodeURIComponent(name)
  } catch {
    return undefined
  }
}

const isMissing = (error: unknown) =>
  error instanceof DOMException && error.name === 'NotFoundError'

const readIfPresent = async <T>(read: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await read()
  } catch (error) {
    if (!isMissing(error)) throw error
  }
}

let rootHandle: Promise<FileSystemDirectoryHandle> | undefined
let storageEpoch = 0
let pendingMutations = 0
let localLock = Promise.resolve()
let currentVersion: { path: string; handles: VersionHandles } | undefined
const levelHandles = new Map<
  string,
  { opening: Promise<FileSystemDirectoryHandle>; creates: boolean }
>()
const recentOwnerAccess = new Map<
  string,
  { generation: string; time: number; write: Promise<void> }
>()

const getRoot = async (create = false) => {
  if (!navigator.storage?.getDirectory) return
  rootHandle ??= navigator.storage.getDirectory().catch(error => {
    rootHandle = undefined
    throw error
  })
  return await (await rootHandle).getDirectoryHandle(ROOT_DIRECTORY, { create })
}

const withStorageLock = <T>(mode: LockMode, run: () => Promise<T>) => {
  if (navigator.locks) return navigator.locks.request(ROOT_DIRECTORY, { mode }, run)
  const result = localLock.then(run)
  localLock = result.then(
    () => {},
    () => {},
  )
  return result
}

const mutateStorage = async (run: () => Promise<void>) => {
  storageEpoch++
  pendingMutations++
  try {
    await withStorageLock('exclusive', () => {
      currentVersion = undefined
      levelHandles.clear()
      return run()
    })
  } finally {
    pendingMutations--
  }
}

const readText = (directory: FileSystemDirectoryHandle, name: string) =>
  readIfPresent(async () => (await (await directory.getFileHandle(name)).getFile()).text())

const writeFile = async (
  directory: FileSystemDirectoryHandle,
  name: string,
  blob: Blob,
  allow = () => true,
) => {
  const file = await directory.getFileHandle(name, { create: true })
  if (!allow()) return
  const stream = await file.createWritable()
  let committed = false
  try {
    if (!allow()) return
    await stream.write(blob)
    if (!allow()) return
    await stream.close()
    committed = true
  } finally {
    if (!committed) await stream.abort().catch(() => {})
  }
}

const writeText = (directory: FileSystemDirectoryHandle, name: string, value: string) =>
  writeFile(directory, name, new Blob([value]))

const readScopeMarker = async (
  directory: FileSystemDirectoryHandle,
): Promise<ScopeMarker | null> => {
  const text = await readText(directory, SCOPE_MARKER)
  if (!text) return null
  try {
    const marker: unknown = JSON.parse(text)
    if (
      marker
      && typeof marker === 'object'
      && 'version' in marker
      && typeof marker.version === 'string'
      && 'generation' in marker
      && typeof marker.generation === 'string'
    ) {
      return { version: marker.version, generation: marker.generation }
    }
  } catch {
    // 损坏的标记不能作为有效缓存使用。
  }
  return null
}

const writeScopeMarker = async (directory: FileSystemDirectoryHandle, version: string) => {
  const marker = { version, generation: crypto.randomUUID() }
  await writeText(directory, SCOPE_MARKER, JSON.stringify(marker))
  return marker
}

const touchOwner = (
  directory: FileSystemDirectoryHandle,
  { sourceKey, owner }: Pick<CacheSelection, 'sourceKey' | 'owner'>,
  generation: string,
  force = false,
) => {
  const key = `${sourceKey}/${owner}`
  const time = Date.now()
  const current = recentOwnerAccess.get(key)
  // 同一地图通常同时读取多张瓦片，合并同一代账号目录的访问时间写入。
  if (
    !force
    && current?.generation === generation
    && time >= current.time
    && time - current.time < OWNER_ACCESS_REFRESH_MS
  ) {
    return current.write
  }
  const write = writeText(directory, OWNER_ACCESS_MARKER, String(time)).catch(error => {
    if (recentOwnerAccess.get(key)?.write === write) recentOwnerAccess.delete(key)
    throw error
  })
  recentOwnerAccess.set(key, { generation, time, write })
  return write
}

const openVersion = async (entry: CacheSelection): Promise<VersionHandles | undefined> => {
  const root = await getRoot()
  if (!root) return
  const scoped = await root.getDirectoryHandle(SCOPED_DIRECTORY)
  const source = await scoped.getDirectoryHandle(entry.sourceKey)
  const owner = await source.getDirectoryHandle(encodeURIComponent(entry.owner))
  const directory = await owner.getDirectoryHandle(entry.version)
  const marker = await readScopeMarker(directory)
  if (marker) return { owner, directory, marker }
}

const getVersionHandles = async (entry: CacheSelection) => {
  if (!navigator.storage?.getDirectory) return
  const path = versionPath(entry)
  const cached = currentVersion
  if (cached?.path === path) {
    // 缓存目录句柄仍须读取持久世代，防止另一标签页已经清理目录。
    const marker = await readIfPresent(() => readScopeMarker(cached.handles.directory))
    if (
      marker?.generation === cached.handles.marker.generation
      && marker.version === cached.handles.marker.version
    ) {
      return cached.handles
    }
    if (currentVersion === cached) currentVersion = undefined
    const prefix = `${path}/${cached.handles.marker.generation}/`
    for (const key of levelHandles.keys()) {
      if (key.startsWith(prefix)) levelHandles.delete(key)
    }
  }

  const handles = await readIfPresent(() => openVersion(entry))
  if (handles) currentVersion = { path, handles }
  return handles
}

const getLevelDirectory = async (
  key: string,
  version: FileSystemDirectoryHandle,
  mapName: string,
  level: number,
  create: boolean,
): Promise<FileSystemDirectoryHandle> => {
  const cached = levelHandles.get(key)
  const handle = cached ?? {
    opening: (async () => {
      const map = await version.getDirectoryHandle(mapName, { create })
      return map.getDirectoryHandle(String(level), { create })
    })(),
    creates: create,
  }
  levelHandles.delete(key)
  levelHandles.set(key, handle)
  if (levelHandles.size > MAX_LEVEL_HANDLES) {
    const oldest = levelHandles.keys().next().value
    if (oldest !== undefined) levelHandles.delete(oldest)
  }
  try {
    return await handle.opening
  } catch (error) {
    if (levelHandles.get(key) === handle) levelHandles.delete(key)
    if (create && !handle.creates && isMissing(error)) {
      return getLevelDirectory(key, version, mapName, level, true)
    }
    throw error
  }
}

export const isCacheableTileResponse = (response: Response) =>
  response.status === 200
  && !response.headers.has('Content-Range')
  && /^image\/[\w.+-]+(?:\s*;|\s*$)/i.test(response.headers.get('Content-Type') ?? '')

export const openTileCache = ({ base, code, level, url, scope }: TileCacheRequest) => {
  const entry = {
    sourceKey: tileSourceKey(base),
    owner: scope.owner,
    version: md5(scope.version),
    code,
  }
  const fileName = new URL(url).pathname.split('/').at(-1)!
  const mapName = mapDirectoryName(code)
  const getLevelKey = (version: VersionHandles) =>
    `${versionPath(entry)}/${version.marker.generation}/${mapName}/${level}`
  const epoch = storageEpoch
  const available = pendingMutations === 0
  const current = () => available && pendingMutations === 0 && storageEpoch === epoch
  let generation: string | null | undefined

  const getVersion = async () => {
    if (!current() || generation === null) return
    const version = await getVersionHandles(entry)
    if (generation === undefined) {
      generation = version?.marker.version === scope.version ? version.marker.generation : null
    }
    if (version?.marker.version === scope.version && version.marker.generation === generation) {
      return version
    }
  }

  const read = async () => {
    if (!current()) return null
    try {
      return await withStorageLock('shared', async () => {
        const version = await getVersion()
        if (!version) return null
        const key = getLevelKey(version)
        const directory = await readIfPresent(() =>
          getLevelDirectory(key, version.directory, mapName, level, false),
        )
        if (!directory) return null
        const handle = await readIfPresent(() => directory.getFileHandle(fileName))
        if (!handle) return null
        const file = await readIfPresent(() => handle.getFile())
        if (!file) levelHandles.delete(key)
        if (!current() || !file?.size) return null
        if (isUserOwner(entry.owner)) {
          await touchOwner(version.owner, entry, version.marker.generation).catch(() => {})
        }
        return current() ? file : null
      })
    } catch {
      return null
    }
  }

  const write = async (blob: Blob, allow: () => boolean) => {
    const canWrite = () => current() && allow()
    if (!canWrite()) return
    try {
      await withStorageLock('shared', async () => {
        const version = await getVersion()
        if (!version || !canWrite()) return
        const key = getLevelKey(version)
        const directory = await getLevelDirectory(key, version.directory, mapName, level, true)
        if (!canWrite()) return
        try {
          await writeFile(directory, fileName, blob, canWrite)
        } catch (error) {
          if (isMissing(error)) levelHandles.delete(key)
          throw error
        }
        if (isUserOwner(entry.owner) && canWrite()) {
          await touchOwner(version.owner, entry, version.marker.generation)
        }
      })
    } catch {
      // 存储不可用或写满时，图层仍可使用已解码的位图。
    }
  }

  return { current, read, write }
}

const clearLegacyOpfs = async (root: FileSystemDirectoryHandle) => {
  for await (const source of root.values()) {
    if (source.kind !== 'directory' || !digestName.test(source.name)) continue
    let hasOtherEntries = false
    for await (const map of source.values()) {
      if (map.kind === 'directory' && map.name.startsWith(MAP_PREFIX)) {
        await readIfPresent(() => source.removeEntry(map.name, { recursive: true }))
      } else {
        hasOtherEntries = true
      }
    }
    if (!hasOtherEntries) await readIfPresent(() => root.removeEntry(source.name))
  }
}

const clearLegacyCacheStorage = async () => {
  const storage = globalThis.caches
  if (!storage) return
  await Promise.all(
    (await storage.keys()).map(async name => {
      const code = (legacyCacheV3.exec(name) ?? legacyCacheV2.exec(name))?.[1]
      if (!code) return
      const cache = await storage.open(name)
      const requests = await cache.keys()
      const tiles = requests.filter(request => parseTileUrl(request.url)?.code === code)
      if (tiles.length === requests.length) {
        await storage.delete(name)
      } else {
        await Promise.all(tiles.map(request => cache.delete(request, { ignoreVary: true })))
      }
    }),
  )
}

const invalidateVersion = (version: FileSystemDirectoryHandle) =>
  readIfPresent(() => version.removeEntry(SCOPE_MARKER))

const expireOwners = async (
  scoped: FileSystemDirectoryHandle,
  sourceKey: string | undefined,
  previousOwnerToRemove?: string,
) => {
  const expiry = Date.now() - USER_MAX_IDLE_MS
  for await (const source of scoped.values()) {
    if (source.kind !== 'directory' || !digestName.test(source.name)) continue
    for await (const ownerDirectory of source.values()) {
      if (ownerDirectory.kind !== 'directory') continue
      const owner = decodeName(ownerDirectory.name)
      if (!owner || !isUserOwner(owner)) continue
      const time = await readText(ownerDirectory, OWNER_ACCESS_MARKER)
      const lastUsed = time ? Number(time) : NaN
      if (
        (source.name === sourceKey && owner === previousOwnerToRemove)
        || !Number.isFinite(lastUsed)
        || lastUsed < expiry
      ) {
        for await (const version of ownerDirectory.values()) {
          if (version.kind === 'directory' && digestName.test(version.name)) {
            await invalidateVersion(version)
          }
        }
        await readIfPresent(() => source.removeEntry(ownerDirectory.name, { recursive: true }))
      }
    }
  }
}

const prepareScope = async (
  scoped: FileSystemDirectoryHandle,
  sourceKey: string,
  scope: TileCacheScope,
) => {
  const source = await scoped.getDirectoryHandle(sourceKey, { create: true })
  const owner = await source.getDirectoryHandle(encodeURIComponent(scope.owner), { create: true })
  const versionKey = md5(scope.version)
  for await (const directory of owner.values()) {
    if (directory.kind === 'directory' && directory.name !== versionKey) {
      await invalidateVersion(directory)
      await readIfPresent(() => owner.removeEntry(directory.name, { recursive: true }))
    }
  }

  let directory = await readIfPresent(() => owner.getDirectoryHandle(versionKey))
  let marker = directory && (await readScopeMarker(directory))
  if (!directory || marker?.version !== scope.version) {
    if (directory) {
      await invalidateVersion(directory)
      await owner.removeEntry(versionKey, { recursive: true })
    }
    directory = await owner.getDirectoryHandle(versionKey, { create: true })
    marker = await writeScopeMarker(directory, scope.version)
  }
  currentVersion = {
    path: versionPath({ sourceKey, owner: scope.owner, version: versionKey }),
    handles: { owner, directory, marker },
  }
  if (isUserOwner(scope.owner)) {
    await touchOwner(owner, { sourceKey, owner: scope.owner }, marker.generation, true)
  }
}

export const maintainTileCache = (
  base: string,
  scope: TileCacheScope | null,
  previousOwnerToRemove?: string,
): Promise<void> =>
  mutateStorage(async () => {
    recentOwnerAccess.clear()
    const sourceKey = base ? tileSourceKey(normalizeTileBase(base)) : undefined
    const maintainOpfs = async () => {
      const root = await readIfPresent(() => getRoot(Boolean(scope && sourceKey)))
      if (!root) {
        if (scope) throw new Error('无法打开瓦片缓存目录')
        return
      }
      await clearLegacyOpfs(root)
      const scoped = await readIfPresent(() =>
        root.getDirectoryHandle(SCOPED_DIRECTORY, { create: Boolean(scope && sourceKey) }),
      )
      if (scoped) await expireOwners(scoped, sourceKey, previousOwnerToRemove)
      if (scope) {
        if (!scoped || !sourceKey) throw new Error('无法识别瓦片缓存图源')
        await prepareScope(scoped, sourceKey, scope)
      }
    }

    const results = await Promise.allSettled([maintainOpfs(), clearLegacyCacheStorage()])
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason
    }
  })

export const clearTileCache = (entry: CacheSelection): Promise<void> =>
  mutateStorage(async () => {
    const version = await readIfPresent(() => openVersion(entry))
    if (!version) return
    // 手工清理也使其他标签页上等待写入的旧请求失效。
    await writeScopeMarker(version.directory, version.marker.version)
    await readIfPresent(() =>
      version.directory.removeEntry(mapDirectoryName(entry.code), { recursive: true }),
    )
  })

const currentSource = () => {
  try {
    return normalizeTileBase(import.meta.env.VITE_ASSETS_BASE)
  } catch {
    return undefined
  }
}

const listTileCaches = async () => {
  const items: TileCacheEntry[] = []
  try {
    await withStorageLock('shared', async () => {
      const root = await getRoot()
      if (!root) return
      const scoped = await root.getDirectoryHandle(SCOPED_DIRECTORY)
      const base = currentSource()
      const sourceKey = base && tileSourceKey(base)
      for await (const source of scoped.values()) {
        if (source.kind !== 'directory' || !digestName.test(source.name)) continue
        for await (const ownerDirectory of source.values()) {
          if (ownerDirectory.kind !== 'directory') continue
          const owner = decodeName(ownerDirectory.name)
          if (!owner || (owner !== 'public' && !isUserOwner(owner))) continue
          for await (const version of ownerDirectory.values()) {
            if (version.kind !== 'directory' || !digestName.test(version.name)) continue
            for await (const map of version.values()) {
              if (map.kind !== 'directory' || !map.name.startsWith(MAP_PREFIX)) continue
              const code = decodeName(map.name.slice(MAP_PREFIX.length))
              if (!code) continue
              items.push({
                sourceKey: source.name,
                source: source.name === sourceKey ? base : undefined,
                owner,
                version: version.name,
                code,
              })
            }
          }
        }
      }
    })
  } catch {
    // 浏览器可能只开放 Cache Storage，两个列表独立读取。
  }
  return items.sort(
    (a, b) =>
      a.code.localeCompare(b.code)
      || a.sourceKey.localeCompare(b.sourceKey)
      || a.owner.localeCompare(b.owner)
      || a.version.localeCompare(b.version),
  )
}

export const listStorageCaches = async () => {
  const [tileCaches, cacheKeys] = await Promise.all([
    listTileCaches(),
    globalThis.caches?.keys().catch(() => []) ?? [],
  ])
  return { tileCaches, cacheKeys }
}
