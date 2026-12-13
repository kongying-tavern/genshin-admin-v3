import type { GSOverlayerProps, OverlayChunk } from '@/packages/map/src/types'
import { BitmapLayer, Layer, OrthographicView } from 'deck.gl'
import { describe, expect, it } from 'vitest'
import { GSOverlayer } from '@/packages/map/src/core/gsOverlayer'

const chunk = (
  id: string,
  itemId: string,
  x: number,
  role: DTO.OverlayRole = 'default',
): OverlayChunk => ({
  id,
  label: id,
  url: `${id}.png`,
  areaCodes: new Set(),
  bounds: [
    [x, 0],
    [x + 10, 10],
  ],
  item: { id: itemId, name: itemId },
  group: {
    id: 'cave',
    name: '洞窟',
    mask: true,
    role,
    multiple: false,
    areaCodes: new Set(),
    areaIndexes: new Map(),
  },
})

const chunks = [
  chunk('tile', 'floor', 0, 'tile'),
  chunk('left', 'floor', 0),
  chunk('right', 'floor', 10),
  chunk('other', 'other-floor', 0),
]
const props: GSOverlayerProps = {
  bounds: [0, 0, 100, 100],
  chunkMap: new Map(chunks.map(value => [value.id, value])),
  images: new Map(chunks.map(value => [value.url, new Image()])),
  normalChunks: ['left', 'right', 'other'],
  tileLikeChunks: ['tile'],
  showOverlayMask: true,
  pickable: true,
}
const render = (overrides?: Partial<GSOverlayerProps>) => {
  const overlay = new GSOverlayer({ ...props, ...overrides })
  const layers = overlay
    .renderLayers()
    .flat()
    .filter(layer => layer instanceof Layer)
  return { overlay, layers }
}

describe('GSOverlayer 悬停拾取', () => {
  it('普通分片只参与悬停拾取，并在正交缩放后剔除光标以外的分片', () => {
    const { overlay, layers } = render()
    const viewport = new OrthographicView().makeViewport({
      width: 200,
      height: 200,
      viewState: { target: [50, 50], zoom: 1 },
    })!
    const visible = (renderPass: string) =>
      layers
        .filter(layer =>
          overlay.filterSubLayer({
            layer,
            viewport,
            isPicking: renderPass.startsWith('picking:'),
            renderPass,
            cullRect: { x: 15, y: 15, width: 1, height: 1 },
          }),
        )
        .map(layer => layer.id)

    expect(visible('screen')).toEqual(['tile', 'genshin-overlay-mask', 'left', 'right', 'other'])
    expect(visible('picking:hover')).toEqual(['left', 'other'])
    expect(visible('picking:query')).toEqual([])
    expect(render({ pickable: false }).layers.every(layer => !layer.props.pickable)).toBe(true)
  })

  it('按命中子层返回原分片，离开时清空对象', () => {
    const { overlay, layers } = render()
    const sourceLayer = layers.find(layer => layer.id === 'right')!
    const pick = (picked: boolean) =>
      overlay.getPickingInfo({
        mode: 'hover',
        sourceLayer,
        info: {
          picked,
          layer: overlay,
          x: 15,
          y: 5,
          index: picked ? 0 : -1,
          color: null,
          pixelRatio: 1,
        },
      })
    expect(pick(true).object).toBe(props.chunkMap.get('right'))
    expect(pick(false).object).toBeUndefined()
  })

  it('整项分片原位高亮，保持图片和着色器扩展稳定，排除底图和其他项', () => {
    const idle = render().layers.filter(layer => layer instanceof BitmapLayer)
    const hovered = render({ hoveredItemId: 'floor' }).layers.filter(
      layer => layer instanceof BitmapLayer,
    )
    expect(hovered.map(layer => layer.id)).toEqual(idle.map(layer => layer.id))
    for (const [index, layer] of hovered.entries()) {
      const matched = layer.id === 'left' || layer.id === 'right'
      expect(layer.props.image).toBe(idle[index].props.image)
      expect(layer.props.extensions[0]).toBe(idle[index].props.extensions[0])
      expect(idle[index].props.highlightColor).toEqual([0, 0, 0, 0])
      expect(layer.props.highlightColor).toEqual(matched ? [255, 220, 128, 77] : [0, 0, 0, 0])
    }
  })
})
