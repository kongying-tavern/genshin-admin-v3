import { describe, expect, it } from 'vitest'
import {
  boundImage,
  boundSelection,
  getCropLayout,
} from '@/components/AppImageCropper/utils/geometry'

const viewport = { width: 240, height: 240 }
const output = { width: 64, height: 64 }

describe('图片裁切边界', () => {
  it('固定视口居中短边，可调选框允许短边移到边缘，两者都限制长边不露底', () => {
    const image = { width: 80, height: 320 }
    const position = { x: -100, y: 360 }
    expect(boundImage(position, image, viewport, false)).toEqual({ x: 120, y: 160 })
    expect(boundImage(position, image, viewport, true)).toEqual({ x: 40, y: 160 })
  })

  it('选框遵守最小边长和视口边界，重新锁定比例时收敛为正方形', () => {
    const box = { x: 220, y: -2, width: 72, height: 20 }
    const free = boundSelection(box, viewport, 32, false)
    expect(free).toEqual({ x: 168, y: 0, width: 72, height: 32 })
    expect(boundSelection(free, viewport, 32, true)).toEqual({
      x: 168,
      y: 0,
      width: 32,
      height: 32,
    })
  })

  it('贴边选区按取整后的宽高限制位置', () => {
    const box = { x: 207.5, y: 207.5, width: 32.5, height: 32.5 }
    expect(boundSelection(box, viewport, 32, true)).toEqual({
      x: 207,
      y: 207,
      width: 33,
      height: 33,
    })
  })

  it('矩形选区等比居中放入固定画布，原始尺寸按缩放比例还原像素', () => {
    const selection = { width: 120, height: 60 }
    expect(getCropLayout(selection, 0.5, output, false)).toEqual({
      ...output,
      dx: 0,
      dy: 16,
      dw: 64,
      dh: 32,
    })
    expect(getCropLayout(selection, 0.5, output, true)).toEqual({
      width: 240,
      height: 120,
      dx: 0,
      dy: 0,
      dw: 240,
      dh: 120,
    })
  })

  it('大倍率缩放时原始尺寸的输出边长至少为一个像素', () => {
    expect(getCropLayout(output, 200, output, true)).toMatchObject({ width: 1, height: 1 })
  })
})
