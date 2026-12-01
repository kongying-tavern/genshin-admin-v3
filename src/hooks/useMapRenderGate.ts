import { isTileAuthLost, onTileAuthLost, resetTileAuthLost } from '@/packages/map'
import { useUserStore } from '@/stores'

/**
 * 地图渲染门禁：仅在登录完成且瓦片鉴权可用时挂载 Deck 场景。
 *
 * 底图服务器启用鉴权后，未登录或凭据失效时瓦片只会返回 401，
 * 继续渲染只会产生无效请求和空白底图，因此这两种状态下停止挂载 Deck。
 * 重新登录后复位，允许再次渲染。
 */
export const useMapRenderGate = () => {
  const userStore = useUserStore()
  const tileAuthLost = ref(isTileAuthLost())

  tryOnUnmounted(
    onTileAuthLost(() => {
      tileAuthLost.value = true
    }),
  )

  watch(
    [() => userStore.isLogin, () => userStore.info?.id, () => userStore.info?.roleId],
    ([isLogin]) => {
      if (!isLogin) return
      tileAuthLost.value = false
      resetTileAuthLost()
    },
    { flush: 'sync' },
  )

  const renderable = computed(() => userStore.isLogin && !tileAuthLost.value)

  return { renderable, tileAuthLost }
}
