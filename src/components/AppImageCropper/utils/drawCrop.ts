import type Konva from 'konva'
import type { IRect } from 'konva/lib/types'
import { getCropLayout } from './geometry'

/** 复用底图变换矩阵绘制原图，排除虚线、选区手柄和悬停底色。 */
export const drawCrop = (
  canvas: HTMLCanvasElement,
  image: Konva.Image,
  box: IRect,
  output: { width: number; height: number },
  rawSize: boolean,
  clipCircle: boolean,
) => {
  const layout = getCropLayout(box, image.scaleX(), output, rawSize)
  const { width, height, dx, dy, dw, dh } = layout
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  // 矩形选区等比缩放后的留白始终透明，圆形遮罩仅进一步缩小可见区域。
  ctx.beginPath()
  ctx.rect(dx, dy, dw, dh)
  ctx.clip()
  if (clipCircle) {
    ctx.beginPath()
    ctx.arc(width / 2, height / 2, Math.max(width, height) / 2, 0, 2 * Math.PI)
    ctx.clip()
  }
  ctx.translate(dx, dy)
  ctx.scale(dw / box.width, dh / box.height)
  ctx.translate(-box.x, -box.y)
  const [a, b, c, d, e, f] = image.getTransform().getMatrix()
  ctx.transform(a, b, c, d, e, f)
  ctx.drawImage(image.image()!, 0, 0)
  ctx.restore()
  return layout
}
