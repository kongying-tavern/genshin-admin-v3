import type { AppImageCropperProps } from '../types'
import Konva from 'konva'
import { clamp } from 'lodash'
import { getObjectFitSize } from '@/utils/getObjectFitSize'
import { boundImage } from '../utils'
import { createSelection } from './createSelection'

export const createCropLayer = (
  stage: Konva.Stage,
  bitmap: ImageBitmap,
  props: AppImageCropperProps,
  keepRatio: Ref<boolean>,
  render: (image: Konva.Image, box: Konva.Rect | undefined, finished: boolean) => void,
) => {
  const { adjustable, fit } = props
  const size = stage.size()
  const layer = new Konva.Layer()
  stage.add(layer)
  const center = { x: size.width / 2, y: size.height / 2 }
  const image: Konva.Image = new Konva.Image({
    image: bitmap,
    offset: { x: bitmap.width / 2, y: bitmap.height / 2 },
    draggable: true,
    dragBoundFunc: pos => boundImage(pos, image.getClientRect(), size, !!adjustable),
  })
  layer.add(image)

  const minScale = () => {
    const rotated = image.rotation() % 180 !== 0
    const width = rotated ? bitmap.height : bitmap.width
    const height = rotated ? bitmap.width : bitmap.height
    if (adjustable) return Math.max(props.minZoom ?? 0, 8 / Math.max(width, height))
    const { radio } = getObjectFitSize(fit ?? 'cover', size.width, size.height, width, height)
    return Math.max(radio, props.minZoom ?? 0)
  }
  const reset = () => {
    // 可调选区保留小图原尺寸，固定视口按 fit 铺放。
    const scale = adjustable
      ? Math.min(1, size.width / bitmap.width, size.height / bitmap.height)
      : minScale()
    image.position(center).scale({ x: scale, y: scale })
  }
  reset()
  const selection = adjustable ? createSelection(layer, image, keepRatio) : undefined

  const draw = (finished = false) => {
    selection?.outline.setAttrs(image.getClientRect())
    render(image, selection?.rect, finished)
  }
  const change = () => draw(true)
  image.on('dragmove', () => draw())
  image.on('dragend', change)
  selection?.rect.on('dragmove transform', () => draw())
  selection?.rect.on('dragend transformend', change)

  const wheel = (event: WheelEvent) => {
    if (!stage.listening()) return
    const previous = image.scaleX()
    const min = minScale()
    const max = props.maxZoom ?? (adjustable ? Infinity : 1)
    const scale = clamp(previous * (1 - event.deltaY / 1000), min, Math.max(min, 2 ** max))
    if (scale === previous) return
    image.scale({ x: scale, y: scale })
    const position = {
      x: center.x + ((image.x() - center.x) * scale) / previous,
      y: center.y + ((image.y() - center.y) * scale) / previous,
    }
    image.position(boundImage(position, image.getClientRect(), size, !!adjustable))
    change()
  }
  const div = stage.container()
  div.addEventListener('wheel', wheel, { passive: true })
  image.on('click', () => {
    if (!props.allowRotate || !stage.listening()) return
    image.rotate(90)
    reset()
    change()
  })

  const autoFit = () => {
    if (!stage.listening()) return
    if (selection) {
      const side = Math.min(props.outputSize ?? size.width, size.width, size.height)
      const scale = side / Math.max(bitmap.width, bitmap.height)
      image.position(center).scale({ x: scale, y: scale })
      selection.setBox({
        x: Math.round(center.x - side / 2),
        y: Math.round(center.y - side / 2),
        width: side,
        height: side,
      })
    } else reset()
    change()
  }

  const setEditable = (enabled: boolean) => {
    stage.listening(enabled)
    selection?.transformer.visible(enabled)
  }

  const setKeepRatio = (keep: boolean) => {
    if (!selection) return
    selection.transformer.keepRatio(keep)
    if (keep) selection.normalize()
    change()
  }

  const destroy = () => {
    div.removeEventListener('wheel', wheel)
    div.style.cursor = ''
    layer.destroy()
  }

  return { draw, autoFit, setEditable, setKeepRatio, destroy }
}
