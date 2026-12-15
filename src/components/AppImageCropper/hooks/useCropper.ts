import type { AppImageCropperProps } from '../types'
import Konva from 'konva'
import { toBlob } from '@/utils/toBlob'
import { drawCrop } from '../utils'
import { createCropLayer } from './createCropLayer'

interface CropperOptions {
  container: Ref<HTMLDivElement | undefined>
  canvas: HTMLCanvasElement
  props: AppImageCropperProps
  keepRatio: Ref<boolean>
  clipCircle: Ref<boolean>
  rawSize: Ref<boolean>
  onCrop: (blob: Blob) => void
  onChange: (canvas: HTMLCanvasElement) => void
  onError: (err: Error) => void
}

export const useCropper = (options: CropperOptions) => {
  const { container, canvas, props, keepRatio, clipCircle, rawSize, onCrop, onChange, onError } =
    options
  const source = shallowRef<{ bitmap: ImageBitmap; original: boolean }>()
  const editable = computed(() => !!source.value && !source.value.original && !props.disabled)
  const output = shallowRef({ w: 0, h: 0 })
  const viewport = shallowRef({ width: 0, height: 0 })
  let stage: Konva.Stage
  let controller: AbortController | undefined
  let layer: ReturnType<typeof createCropLayer> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let revision = 0

  const cancelCrop = () => {
    clearTimeout(timer)
    revision++
  }

  const crop = async () => {
    if (!editable.value || !output.value.w) return
    cancelCrop()
    const current = revision
    try {
      const blob = await toBlob(canvas)
      if (current !== revision || !editable.value) return
      onCrop(blob)
      return blob
    } catch (err) {
      if (current === revision) onError(err as Error)
    }
  }

  const scheduleCrop = () => {
    cancelCrop()
    if (editable.value) timer = setTimeout(crop, props.autoCropDebounce ?? 200)
  }

  const load = async (src?: string | Blob, original = false) => {
    controller?.abort()
    cancelCrop()
    if (!src || original || props.image) source.value = undefined
    if (!src) return
    controller = new AbortController()
    const { signal } = controller
    try {
      const blob =
        typeof src === 'string' ? await fetch(src, { signal }).then(res => res.blob()) : src
      const bitmap = await createImageBitmap(blob)
      // 解码不支持 AbortSignal，换图或卸载后直接释放过期结果。
      if (signal.aborted) {
        bitmap.close()
        return
      }
      source.value = { bitmap, original }
    } catch (err) {
      if (!signal.aborted) onError(err as Error)
    }
  }

  watch(
    [() => props.image || props.original, () => !props.image],
    ([src, original]) => {
      void load(src, original)
    },
    { immediate: true },
  )

  watch(source, (value, _, onCleanup) => {
    if (value) onCleanup(() => value.bitmap.close())
  })

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = container.value!
    // 隐藏的页签保留选区与待上传画布。
    if (!width || !height || (width === viewport.value.width && height === viewport.value.height))
      return
    stage.size({ width, height })
    viewport.value = { width, height }
  }

  onMounted(() => {
    stage = new Konva.Stage({ container: container.value! })
    resize()
  })
  useResizeObserver(container, resize)
  onBeforeUnmount(() => {
    controller?.abort()
    cancelCrop()
    layer?.destroy()
    stage.destroy()
  })

  watch(
    [source, viewport, () => props.adjustable, () => props.fit],
    ([value, size], [previous, oldSize]) => {
      cancelCrop()
      layer?.destroy()
      layer = undefined
      output.value = { w: 0, h: 0 }
      if (!value || !size.width) return
      const { bitmap, original } = value
      layer = createCropLayer(stage, bitmap, props, keepRatio, (image, rect, finished) => {
        if (original) return
        const box = rect?.getClientRect() ?? { x: 0, y: 0, ...size }
        const ratio = props.cropRatio ?? 1
        const { dw, dh } = drawCrop(
          canvas,
          image,
          box,
          {
            width: props.outputSize ?? size.width * ratio,
            height: props.outputSize ?? size.height * ratio,
          },
          rawSize.value,
          clipCircle.value,
        )
        if (output.value.w !== dw || output.value.h !== dh) output.value = { w: dw, h: dh }
        if (finished && props.autoCrop) scheduleCrop()
      })
      layer.setEditable(editable.value)
      layer.draw()
      if (original) return
      if (value !== previous || !oldSize.width) {
        onChange(canvas)
        if (props.autoCropOnImageLoaded) scheduleCrop()
      } else if (props.autoCrop) scheduleCrop()
    },
  )

  watch(editable, enabled => {
    layer?.setEditable(enabled)
    if (!enabled) cancelCrop()
  })
  watch(keepRatio, keep => layer?.setKeepRatio(keep))
  watch([rawSize, clipCircle, () => props.outputSize, () => props.cropRatio], () =>
    layer?.draw(true),
  )

  return { editable, output, crop, load, autoFit: () => layer?.autoFit() }
}
