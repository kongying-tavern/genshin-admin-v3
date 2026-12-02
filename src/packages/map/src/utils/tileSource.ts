import type { TileSession } from './tileCacheScope'
import { md5 } from 'js-md5'
import { reportTileAuthLost } from './tileAuth'
import { isCacheableTileResponse, openTileCache } from './tileCache'
import { tileCacheAllowed, tileCacheEpoch, waitForTileWorker } from './tileServiceWorker'
import { isCacheableTileResource, normalizeTileBase, tileUrl } from './tileUrl'

const ZOOM_MAPPING = 13

interface TileIndex {
  x: number
  y: number
  z: number
}

export interface TileData {
  byteLength: number
  image: ImageBitmap
  url: string
}

const finishTile = (tile: TileData | null, usable: () => boolean) => {
  if (usable()) return tile
  tile?.image.close()
  return null
}

const decodeTile = async (url: string, blob: Blob, active: () => boolean) => {
  if (!blob.size || !active()) return null
  try {
    const image = await createImageBitmap(blob)
    return finishTile({ url, image, byteLength: blob.size }, active)
  } catch {
    return null
  }
}

export const createTileSource = (
  assetsBase: string,
  proxyBase?: string,
  fixedProxyCookie = false,
) => {
  const usesFixedCookie = Boolean(proxyBase && fixedProxyCookie)
  let base: string | undefined

  return async (
    code: string,
    extension: string | undefined,
    { x, y, z }: TileIndex,
    session: TileSession,
    signal?: AbortSignal,
  ): Promise<TileData | null> => {
    if (session.signal.aborted || signal?.aborted) return null
    const request = new AbortController()
    const abort = () => request.abort()
    session.signal.addEventListener('abort', abort, { once: true })
    signal?.addEventListener('abort', abort, { once: true })

    try {
      if (!(await waitForTileWorker(request.signal))) return null
      const epoch = tileCacheEpoch()
      const active = () =>
        !request.signal.aborted && tileCacheAllowed() && tileCacheEpoch() === epoch
      if (!active()) return null

      base ??= normalizeTileBase(assetsBase)
      const level = z + ZOOM_MAPPING
      const fileExtension = extension ?? 'png'
      // 图层使用规范化的资源 URL；代理地址和 HTTP 缓存版本仅用于网络请求。
      const url = tileUrl(base, code, level, x, y, fileExtension)
      const scope =
        !usesFixedCookie && isCacheableTileResource(code, fileExtension) ? session.scope : null
      const cache = scope ? openTileCache({ base, code, level, url, scope }) : null

      if (cache) {
        const local = await cache.read()
        if (local) {
          const tile = await decodeTile(url, local, () => active() && cache.current())
          if (tile) return tile
        }
      }

      if (!active()) return null
      const requestUrl = proxyBase ? tileUrl(proxyBase, code, level, x, y, fileExtension) : url
      const publicVersion = !session.private && scope?.owner === 'public' ? md5(scope.version) : ''
      const response = await fetch(
        publicVersion ? `${requestUrl}?tileVersion=${publicVersion}` : requestUrl,
        {
          mode: 'cors',
          credentials: session.private ? 'include' : 'omit',
          signal: request.signal,
          cache: publicVersion ? 'default' : 'no-store',
        },
      )
      if (!active()) return null
      // 凭据失效时不再解码错误页，交由应用层停止渲染地图。
      if (response.status === 401) {
        reportTileAuthLost()
        return null
      }
      if (!response.ok) return null
      const blob = await response.blob()
      const tile = await decodeTile(url, blob, active)
      if (tile && cache && isCacheableTileResponse(response)) {
        await cache.write(blob, active)
      }
      return finishTile(tile, active)
    } catch {
      return null
    } finally {
      session.signal.removeEventListener('abort', abort)
      signal?.removeEventListener('abort', abort)
    }
  }
}

export const loadTile = createTileSource(
  import.meta.env.VITE_ASSETS_BASE,
  import.meta.env.TILE_PROXY_BASE,
  import.meta.env.TILE_PROXY_FIXED_COOKIE,
)
