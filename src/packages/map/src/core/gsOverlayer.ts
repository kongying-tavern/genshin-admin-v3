import type { LayersList } from 'deck.gl'
import type { GSOverlayerProps } from '../types'

import { BitmapLayer, CompositeLayer, SolidPolygonLayer } from 'deck.gl'

/** 叠层只消费主应用发布的图片，避免 Deck 按 URL 再次发起请求。 */
export class GSOverlayer extends CompositeLayer<GSOverlayerProps> {
  static layerName = 'GenshinOverlayer'

  constructor(props: GSOverlayerProps) {
    super({
      id: 'genshin-overlayer',
      ...props,
    })
  }

  renderLayers = (): LayersList => {
    const { bounds, showOverlayMask, chunkMap, normalChunks, tileLikeChunks, images } = this.props

    const [xmin, ymin, xmax, ymax] = bounds
    const bitmap = (chunkId: string) => {
      const chunk = chunkMap.get(chunkId)
      if (!chunk) return null
      const image = images.get(chunk.url)
      if (!image) return null
      const [[left, top], [right, bottom]] = chunk.bounds
      return new BitmapLayer({
        pickable: this.props.pickable,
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
