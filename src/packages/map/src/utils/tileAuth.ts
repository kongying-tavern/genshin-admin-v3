/**
 * 底图服务器鉴权失效（HTTP 401）的旁路信号。
 *
 * 地图包不感知登录态：收到 401 时只置位并通知订阅者，
 * 由应用层决定是否继续渲染 Deck 场景。
 */
type TileAuthListener = () => void

const listeners = new Set<TileAuthListener>()
let lost = false

/** 是否已收到瓦片 401，重新登录后由应用层复位。 */
export const isTileAuthLost = () => lost

/** 收到瓦片 401 时置位；重复上报只通知一次，避免每张瓦片都触发一次退场。 */
export const reportTileAuthLost = () => {
  if (lost) return
  lost = true
  listeners.forEach(listener => listener())
}

export const resetTileAuthLost = () => {
  lost = false
}

export const onTileAuthLost = (listener: TileAuthListener) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
