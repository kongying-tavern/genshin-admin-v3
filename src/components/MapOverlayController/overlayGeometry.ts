/** 分片、指针和可用视口均使用画布内的 CSS 像素坐标。 */
export type Point = [number, number]
export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

const valid = ({ left, top, right, bottom }: Rect) =>
  right > left && bottom > top && Number.isFinite(right - left) && Number.isFinite(bottom - top)

const center = (rect: Rect): Point => [(rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2]

/** 从控制器四周选最大的可用矩形，避免定位后楼层落在窗口背后。 */
export function visibleMapRect(screen: Rect, panel?: Rect) {
  if (!panel || !valid(panel)) return screen
  const regions = [
    { ...screen, right: Math.min(screen.right, panel.left) },
    { ...screen, left: Math.max(screen.left, panel.right) },
    { ...screen, bottom: Math.min(screen.bottom, panel.top) },
    { ...screen, top: Math.max(screen.top, panel.bottom) },
  ]
  const area = (r: Rect) => (r.right - r.left) * (r.bottom - r.top)
  return (
    regions
      .filter(r => r.right - r.left > 100 && r.bottom - r.top > 100)
      .sort((a, b) => area(b) - area(a))[0] ?? screen
  )
}

/** 地图拾取优先连接实际命中点，控制器悬停则连接可见面积最大的分片。 */
export function locateOverlay(parts: Rect[], viewport: Rect, pointer?: Point) {
  if (!valid(viewport)) return
  const { left, top, right, bottom } = viewport
  const [cx, cy] = center(viewport)
  let anchor: Point | undefined
  let area = 0
  let edge: { point: Point; angle: number } | undefined
  // 忽略缩放后投影到边界时的浮点误差。
  let overflow = 1e-6

  for (const part of parts) {
    if (!valid(part)) continue
    const visible = {
      left: Math.max(left, part.left),
      top: Math.max(top, part.top),
      right: Math.min(right, part.right),
      bottom: Math.min(bottom, part.bottom),
    }
    const size = (visible.right - visible.left) * (visible.bottom - visible.top)
    if (valid(visible) && size > area) {
      anchor = center(visible)
      area = size
    }

    // 多个分片越界时，指向伸出最远的分片，避免外包框中心落在分片之间的空地。
    const amount = Math.max(
      left - part.left,
      part.right - right,
      top - part.top,
      part.bottom - bottom,
    )
    if (amount <= overflow) continue
    overflow = amount
    let [x, y] = center(part)
    // 分片中心仍在屏内时（包括大图覆盖整个视口），改指向越界最远的边。
    if (x >= left && x <= right && y >= top && y <= bottom) {
      if (amount === part.right - right) x = part.right
      else if (amount === left - part.left) x = part.left
      else if (amount === part.bottom - bottom) y = part.bottom
      else y = part.top
    }
    const dx = x - cx
    const dy = y - cy
    const scale = Math.max(Math.abs(dx) / (right - cx), Math.abs(dy) / (bottom - cy))
    edge = {
      point: [cx + dx / scale, cy + dy / scale],
      angle: (Math.atan2(dy, dx) * 180) / Math.PI,
    }
  }

  anchor ??= edge?.point
  if (!anchor) return
  return { anchor: pointer ?? anchor, edge }
}

/** 将整个楼层移到可用视口中心，放不下时才缩小。返回当前视口下可供 unproject 的屏幕点。 */
export function fitOverlay(
  parts: Rect[],
  viewport: Rect,
  screenCenter: Point,
  zoom: number,
  minZoom: number,
) {
  if (!valid(viewport)) return
  const bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
  for (const part of parts) {
    if (!valid(part)) continue
    bounds.left = Math.min(bounds.left, part.left)
    bounds.top = Math.min(bounds.top, part.top)
    bounds.right = Math.max(bounds.right, part.right)
    bounds.bottom = Math.max(bounds.bottom, part.bottom)
  }
  if (!valid(bounds)) return

  const ratio = Math.min(
    1,
    (viewport.right - viewport.left) / (bounds.right - bounds.left),
    (viewport.bottom - viewport.top) / (bounds.bottom - bounds.top),
  )
  const nextZoom = Math.max(minZoom, zoom + Math.log2(ratio))
  const [x, y] = center(bounds)
  const [cx, cy] = center(viewport)
  // 可用视口可能被控制器挤偏。把缩放后的偏移量换算到旧视口里。
  const scale = 2 ** (zoom - nextZoom)
  const target: Point = [x + (screenCenter[0] - cx) * scale, y + (screenCenter[1] - cy) * scale]
  return { center: target, zoom: nextZoom }
}
