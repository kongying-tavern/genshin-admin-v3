/** 省略或 false 隐藏控件，true 启用，disabled 只展示。 */
type Control = boolean | 'disabled'

export interface CropperControls {
  select?: Control
  delete?: Control
  original?: boolean
  preview?: boolean
  circle?: Control
  rawSize?: Control
  keepRatio?: Control
  autoFit?: Control
}

export interface AppImageCropperProps {
  /** 待裁切图片 */
  image?: string | Blob
  /** 没有待裁切图片时展示的只读原图 */
  original?: string
  controls?: CropperControls
  disabled?: boolean
  allowDrop?: boolean
  /** 开启可调选框，默认裁切整个视口 */
  adjustable?: boolean
  /** 正方形视口边长，默认填满容器 */
  viewportSize?: number
  /** 正方形输出边长，默认使用视口尺寸乘以 cropRatio */
  outputSize?: number
  cropRatio?: number
  /** 图片放大上限为 2 的 maxZoom 次方，至少允许初始适应比例 */
  maxZoom?: number
  minZoom?: number
  fit?: 'cover' | 'contain'
  allowRotate?: boolean
  autoCrop?: boolean
  autoCropDebounce?: number
  autoCropOnImageLoaded?: boolean
}
