import { clamp } from 'lodash'
import { getObjectFitSize } from '@/utils/getObjectFitSize'

interface Size {
  width: number
  height: number
}

interface Point {
  x: number
  y: number
}

/** 图片以中心为锚点。固定视口不露底，可调选框允许在画布内移动小图。 */
export const boundImage = (position: Point, image: Size, viewport: Size, adjustable: boolean) => {
  const bound = (value: number, edge: number, limit: number) => {
    if (edge < limit && !adjustable) return limit / 2
    const half = edge / 2
    return clamp(value, Math.min(half, limit - half), Math.max(half, limit - half))
  }
  return {
    x: bound(position.x, image.width, viewport.width),
    y: bound(position.y, image.height, viewport.height),
  }
}

/** 选区限制在视口内，锁定比例时收敛为正方形。 */
export const boundSelection = (
  box: Point & Size,
  viewport: Size,
  minSide: number,
  keepRatio: boolean,
) => {
  const min = Math.max(1, Math.min(minSide, viewport.width, viewport.height))
  let width = Math.round(clamp(box.width, min, viewport.width))
  let height = Math.round(clamp(box.height, min, viewport.height))
  if (keepRatio) width = height = Math.min(width, height)
  return {
    x: Math.round(clamp(box.x, 0, viewport.width - width)),
    y: Math.round(clamp(box.y, 0, viewport.height - height)),
    width,
    height,
  }
}

/** 原始尺寸按图片缩放比例反算选区像素，否则等比放入输出画布。 */
export const getCropLayout = (selection: Size, scale: number, output: Size, rawSize: boolean) => {
  const width = Math.max(1, Math.round(rawSize ? selection.width / scale : output.width))
  const height = Math.max(1, Math.round(rawSize ? selection.height / scale : output.height))
  const { dx, dy, dw, dh } = getObjectFitSize(
    'contain',
    width,
    height,
    selection.width,
    selection.height,
  )
  return { width, height, dx, dy, dw, dh }
}
