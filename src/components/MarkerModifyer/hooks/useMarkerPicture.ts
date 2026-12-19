import { useFetchHook } from '@/hooks'
import { assetUrl } from '@/utils/assetUrl'

export const useMarkerPicture = (picture: Ref<string | undefined>) => {
  const thumbImage = shallowRef<Blob>()
  const thumbImageUrl = useObjectUrl(thumbImage)

  const {
    loading: initLoading,
    refresh: initPicture,
    onSuccess: onInitSuccess,
  } = useFetchHook({
    shallow: true,
    initialValue: undefined,
    onRequest: async () => {
      thumbImage.value = undefined
      const pictureUrl = assetUrl(picture.value)
      if (!pictureUrl || pictureUrl.toLowerCase().startsWith('blob:')) return

      const { protocol, pathname } = new URL(pictureUrl, location.origin)

      if (!['http:', 'https:'].includes(protocol)) throw new Error(`协议 "${protocol}" 不支持`)

      const paths = pathname.split('/')

      const nameunits = paths.at(-1)!.split('.')
      if (!nameunits || nameunits.length < 2)
        throw new Error(`路径 "${pathname}" 未包含可解析的文件名`)

      // 加载缩略图
      const response = await fetch(pictureUrl, { mode: 'cors' })
      if (!response.ok) throw new Error(`点位图片请求失败（HTTP ${response.status}）`)
      return response.blob()
    },
  })

  onInitSuccess(thumb => {
    thumbImage.value = thumb
  })

  watch(picture, initPicture, { immediate: true })

  return {
    initPicture,
    initLoading,
    thumbImageUrl,
  }
}
