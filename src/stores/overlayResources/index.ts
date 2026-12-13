import { md5 } from 'js-md5'
import { defineStore } from 'pinia'
import { computed, onScopeDispose, watch } from 'vue'
import { useAccessStore } from '../access'
import { useOverlayStore } from '../overlay'
import { useUserStore } from '../user'
import { openOverlayCache } from './cache'
import { createOverlayManager } from './manager'

export type { OverlayResource } from './manager'

export const useOverlayResourcesStore = defineStore('overlay-resources', () => {
  const user = useUserStore()
  const access = useAccessStore()
  const overlay = useOverlayStore()
  const { reset, setOnline, setVisible, ...resources } = createOverlayManager()
  const scope = computed(() => {
    if (!user.isLogin || !user.info) return
    return md5(
      JSON.stringify([
        import.meta.env.VITE_API_BASE,
        user.info.id,
        user.info.roleId,
        access.hasBeta,
      ]),
    )
  })

  const syncVisible = () => {
    const { tile, default: normal } = overlay.visibleChunks
    setVisible([...tile, ...normal])
  }
  watch(
    [scope, () => overlay.chunkMap],
    ([owner, catalog]) => {
      reset(owner ? openOverlayCache(owner) : undefined, catalog)
      if (owner) syncVisible()
    },
    { immediate: true, flush: 'sync' },
  )
  watch(() => overlay.visibleChunks, syncVisible)

  const syncNetwork = () => setOnline(navigator.onLine !== false)
  window.addEventListener('online', syncNetwork)
  window.addEventListener('offline', syncNetwork)
  onScopeDispose(() => {
    window.removeEventListener('online', syncNetwork)
    window.removeEventListener('offline', syncNetwork)
    reset()
  })
  return resources
})
