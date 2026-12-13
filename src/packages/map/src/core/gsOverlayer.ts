import type { GetPickingInfoParams, LayersList, PickingInfo } from 'deck.gl'
import type { GSOverlayerProps, OverlayChunk } from '../types'
import { BitmapLayer, CompositeLayer, LayerExtension, SolidPolygonLayer } from 'deck.gl'

/** 在 Deck 用拾取色替换纹理颜色前丢弃透明片元，保留下方图层的拾取结果。 */
class OverlayHoverExtension extends LayerExtension {
  static extensionName = 'OverlayHoverExtension'

  getShaders() {
    return {
      inject: {
        'fs:DECKGL_FILTER_COLOR': /* glsl */ `
          if (bool(picking.isActive)) {
            if (color.a <= 0.0) discard;
          } else {
            color.rgb = mix(color.rgb, picking.highlightColor.rgb, picking.highlightColor.a);
          }
        `,
      },
    }
  }
}

const hoverExtensions = [new OverlayHoverExtension()]

/** 叠层只消费主应用发布的图片，避免 Deck 按 URL 再次发起请求。 */
export class GSOverlayer extends CompositeLayer<GSOverlayerProps> {
  static layerName = 'GenshinOverlayer'

  constructor(props: GSOverlayerProps) {
    super({
      id: 'genshin-overlayer',
      ...props,
    })
  }

  filterSubLayer({
    layer,
    isPicking,
    renderPass,
    viewport,
    cullRect,
  }: Parameters<CompositeLayer['filterSubLayer']>[0]) {
    if (!isPicking) return true
    if (renderPass !== 'picking:hover' || !layer.props.pickable) return false
    if (!cullRect) return true

    // Deck 单次拾取最多编码 255 个图层。正交视图下先剔除光标附近以外的分片。
    const chunk = this.props.chunkMap.get(layer.id)
    if (!chunk) return false
    const [x0, y0] = viewport.project(chunk.bounds[0])
    const [x1, y1] = viewport.project(chunk.bounds[1])
    const { x, y, width, height } = cullRect
    return (
      Math.min(x0, x1) <= x + width
      && Math.max(x0, x1) >= x - 1
      && Math.min(y0, y1) <= y + height
      && Math.max(y0, y1) >= y - 1
    )
  }

  getPickingInfo({ info, sourceLayer }: GetPickingInfoParams): PickingInfo<OverlayChunk> {
    const object = info.picked && sourceLayer ? this.props.chunkMap.get(sourceLayer.id) : undefined
    return { ...info, object }
  }

  renderLayers = (): LayersList => {
    const {
      bounds,
      showOverlayMask,
      chunkMap,
      normalChunks,
      tileLikeChunks,
      images,
      hoveredItemId,
    } = this.props

    const [xmin, ymin, xmax, ymax] = bounds
    const bitmap = (chunkId: string) => {
      const chunk = chunkMap.get(chunkId)
      if (!chunk) return null
      const image = images.get(chunk.url)
      if (!image) return null
      const [[left, top], [right, bottom]] = chunk.bounds
      const pickable = this.props.pickable && chunk.group.role === 'default'
      return new BitmapLayer({
        pickable,
        extensions: pickable ? hoverExtensions : [],
        // 复用 Deck 的高亮 uniform，只混合 RGB，保持透明孔洞和半透明边缘。
        highlightColor:
          pickable && chunk.item.id === hoveredItemId ? [255, 220, 128, 77] : [0, 0, 0, 0],
        id: chunk.id,
        bounds: [left, bottom, right, top],
        image,
      })
    }

    return [
      tileLikeChunks.map(bitmap),
      new SolidPolygonLayer({
        id: 'genshin-overlay-mask',
        data: [
          {
            polygon: [
              [xmin, ymin],
              [xmax, ymin],
              [xmax, ymax],
              [xmin, ymax],
            ],
          },
        ],
        getFillColor: () => [0, 0, 0, showOverlayMask ? 0.5 * 255 : 0],
        updateTriggers: {
          getFillColor: showOverlayMask,
        },
        transitions: {
          getFillColor: 100,
        },
      }),
      normalChunks.map(bitmap),
    ]
  }
}
