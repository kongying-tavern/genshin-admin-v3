import type { ShallowRef } from 'vue'
import type { MarkerVo } from '@/api/alova/globals'
import { useFetchHook } from '@/hooks'
import { assetUrl } from '@/utils/assetUrl'

export const useSkeletonPicture = (markerInfo: ShallowRef<MarkerVo | null>) => {
  const {
    data: image,
    refresh,
    loading,
    ...rest
  } = useFetchHook({
    onRequest: async () => {
      const { picture } = toValue(markerInfo) ?? {}
      if (!picture) return
      const now = Date.now()
      const data = await fetch(assetUrl(picture), { mode: 'cors' })
      if (!data.ok) throw new Error(`点位图片请求失败（HTTP ${data.status}）`)
      const rest = Date.now() - now
      if (rest < 200) await new Promise(resolve => window.setTimeout(resolve, 200 - rest))
      return data.blob()
    },
  })

  const pictureUrl = useObjectUrl(image)

  watch(() => markerInfo.value?.picture, refresh)

  return { pictureUrl, loading, ...rest }
}
