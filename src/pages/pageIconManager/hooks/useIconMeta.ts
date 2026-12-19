import type { IconVo } from '@/api/alova/globals'
import { iconUrl } from '@/utils/assetUrl'
import { loadIconImage } from '@/utils/loadIconImage'

/** 预览和尺寸检查始终读取当前图标的同一个变体。 */
export const useIconMeta = (icon: Ref<IconVo | null | undefined>, variant?: Ref<string>) => {
  const src = computed(() => iconUrl(icon.value, variant?.value))
  const meta = shallowRef<{ dimensions: string; byteLength: number }>()
  const error = ref('')
  const isLoading = computed(() => !!src.value && !meta.value && !error.value)

  watch(
    src,
    async (url, _, onCleanup) => {
      meta.value = undefined
      error.value = ''
      if (!url) return
      const controller = new AbortController()
      const { signal } = controller
      onCleanup(() => controller.abort())

      const { image, byteLength, reason } = await loadIconImage(url, signal)
      if (!image) {
        if (!signal.aborted) error.value = reason
        return
      }
      const dimensions = `${image.width} x ${image.height}`
      image.close()
      if (!signal.aborted) meta.value = { dimensions, byteLength }
    },
    { immediate: true },
  )

  return { src, meta, error, isLoading }
}
