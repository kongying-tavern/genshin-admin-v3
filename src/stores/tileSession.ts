import type { TileCacheScope, TileSession } from '@/packages/map/src/utils/tileCacheScope'
import { defineStore } from 'pinia'
import { maintainTileCache } from '@/packages/map/src/utils/tileCache'
import { onTileWorkerReady } from '@/packages/map/src/utils/tileServiceWorker'
import { useAccessStore } from './access'
import { useDadianStore } from './dadian'
import { useUserStore } from './user'

/** 主地图和选址小地图共享瓦片会话，各自持有自己的位图。 */
export const useTileSessionStore = defineStore('tile-session', () => {
  const user = useUserStore()
  const access = useAccessStore()
  const config = useDadianStore()
  const session = shallowRef<TileSession | null>(null)
  const userId = computed(() => (user.isLogin ? user.info?.id : undefined))
  const isPrivate = computed(
    () =>
      userId.value !== undefined
      && access.hasBeta
      && Object.keys(config.raw.tilesBeta ?? {}).length > 0,
  )
  const publicCode = computed(() => config.tileVersions.formal?.trim())
  const betaCode = computed(() => (isPrivate.value ? config.tileVersions.beta?.trim() : undefined))
  let previousOwner: string | undefined
  let queue = Promise.resolve()
  let controller = new AbortController()
  let generation = 0

  const publish = (scope: TileCacheScope | null) => {
    session.value = {
      key: String(++generation),
      private: isPrivate.value,
      scope,
      signal: controller.signal,
    }
  }

  watch(
    [userId, isPrivate, publicCode, betaCode],
    ([id, privateTiles, formal, testing]) => {
      controller.abort()
      controller = new AbortController()
      const { signal } = controller
      session.value = null

      const owner = privateTiles ? `user-${id}` : 'public'
      const retired = previousOwner !== owner ? previousOwner : undefined
      previousOwner = privateTiles ? owner : undefined
      const versions = privateTiles ? [formal, testing] : [formal]
      const scope =
        id !== undefined && versions.every(Boolean) && !import.meta.env.TILE_PROXY_FIXED_COOKIE
          ? { owner, version: JSON.stringify(versions) }
          : null

      // 串行完成上一用户的清理。快速切回同一账号时，旧清理不会删掉刚启用的目录。
      queue = queue.then(async () => {
        let usable = scope
        try {
          await maintainTileCache(
            import.meta.env.VITE_ASSETS_BASE,
            signal.aborted ? null : scope,
            retired,
          )
        } catch {
          // OPFS 或清理不可用时仍可在线查看，旧目录留待下次维护。
          usable = null
        }
        if (!signal.aborted && id !== undefined) publish(usable)
      })
    },
    { immediate: true, flush: 'sync' },
  )

  const unsubscribe = onTileWorkerReady(() => {
    const current = session.value
    if (!current) return
    controller.abort()
    controller = new AbortController()
    publish(current.scope)
  })
  onScopeDispose(() => {
    controller.abort()
    unsubscribe()
  })
  return { session }
})
