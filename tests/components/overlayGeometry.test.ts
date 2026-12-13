import { describe, expect, it } from 'vitest'
import {
  fitOverlay,
  locateOverlay,
  visibleMapRect,
} from '@/components/MapOverlayController/overlayGeometry'

const rect = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
})
const viewport = rect(100, 50, 500, 250)

describe('避让叠层控制器', () => {
  it('按可用面积选择窗口左、右或下侧，保留侧栏偏移', () => {
    expect(visibleMapRect(viewport, rect(380, 40, 520, 200))).toEqual(rect(100, 50, 380, 250))
    expect(visibleMapRect(viewport, rect(20, 70, 230, 220))).toEqual(rect(230, 50, 500, 250))
    expect(visibleMapRect(viewport, rect(190, 40, 320, 110))).toEqual(rect(100, 110, 500, 250))
  })

  it('控制器隐藏、位于视口外或仅剩狭窄间隙时使用整个可用视口', () => {
    expect(visibleMapRect(viewport)).toEqual(viewport)
    expect(visibleMapRect(viewport, rect(120, 60, 120, 100))).toEqual(viewport)
    expect(visibleMapRect(viewport, rect(600, 0, 800, 200))).toEqual(viewport)
    expect(visibleMapRect(viewport, rect(120, 60, 450, 200))).toEqual(viewport)
  })
})

describe('叠层连线与方向标记', () => {
  it('地图悬停连接实际像素，控制器悬停连接可见部分中心，贴边不提示越界', () => {
    const parts = [rect(100, 50, 120, 80), rect(200, 100, 500, 200)]
    expect(locateOverlay(parts, viewport)?.anchor).toEqual([350, 150])
    expect(locateOverlay(parts, viewport, [105, 62])).toEqual({ anchor: [105, 62] })
  })

  it('分片中心在视口内但右侧越界，连线和导航各有独立锚点', () => {
    const parts = [rect(300, 100, 600, 200)]
    expect(locateOverlay(parts, viewport)).toEqual({
      anchor: [400, 150],
      edge: { point: [500, 150], angle: 0 },
    })
  })

  it('多个分片不相连时，按可见面积选锚点，按最大越界距离选方向', () => {
    const parts = [rect(0, 80, 110, 220), rect(160, 100, 240, 150), rect(280, 600, 320, 700)]
    expect(locateOverlay(parts, viewport)).toEqual({
      anchor: [200, 125],
      edge: { point: [300, 250], angle: 90 },
    })
  })

  it('分片完全不可见时将连线引向边缘标记，方向相对可用视口中心计算', () => {
    const result = locateOverlay([rect(-20, -170, 20, -130)], viewport)
    expect(result).toEqual({ anchor: [200, 50], edge: { point: [200, 50], angle: -135 } })
  })

  it('大图与视口同心且完全遮盖视口时仍能导航', () => {
    const result = locateOverlay([rect(-100, -30, 700, 330)], viewport)
    expect(result?.anchor).toEqual([300, 150])
    expect(result?.edge).toEqual({ point: [500, 150], angle: 0 })
  })
})

describe('叠层导航', () => {
  it('可容纳全部分片时只移动镜头并避开控制器', () => {
    expect(fitOverlay([rect(-100, 0, 0, 100)], viewport, [400, 200], 1, -4)).toEqual({
      center: [50, 100],
      zoom: 1,
    })
  })

  it('按整个楼层外包框缩小，并将控制器带来的偏移换算回缩放前的屏幕坐标', () => {
    const parts = [rect(-100, 40, 200, 120), rect(560, 80, 700, 240)]
    expect(fitOverlay(parts, viewport, [400, 200], 1, -4)).toEqual({
      center: [500, 240],
      zoom: 0,
    })
  })

  it('按实际可达到的最小缩放计算居中位置', () => {
    expect(fitOverlay([rect(200, -300, 400, 500)], viewport, [400, 200], -3, -4)).toEqual({
      center: [500, 200],
      zoom: -4,
    })
  })

  it('忽略零面积和无效投影，空窗口无导航目标', () => {
    const invalid = rect(30, 0, 30, 100)
    const parts = [invalid, rect(0, 0, Infinity, 100)]
    expect(locateOverlay(parts, viewport, [100, 100])).toBeUndefined()
    expect(fitOverlay(parts, viewport, [400, 200], 1, -4)).toBeUndefined()
    expect(locateOverlay([viewport], invalid)).toBeUndefined()
    expect(fitOverlay([viewport], invalid, [400, 200], 1, -4)).toBeUndefined()
  })
})
