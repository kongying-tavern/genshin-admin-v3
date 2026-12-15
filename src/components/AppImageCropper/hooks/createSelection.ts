import Konva from 'konva'
import { boundSelection } from '../utils'

/** 只有可调选区才需要图片边界、选框和变换手柄。 */
export const createSelection = (
  layer: Konva.Layer,
  image: Konva.Image,
  keepRatio: Ref<boolean>,
) => {
  const color = '#00CCFF'
  const outline = new Konva.Rect({
    stroke: color,
    strokeWidth: 1,
    dash: [4, 4],
    listening: false,
  })
  const { x, y, width, height } = image.getClientRect()
  const side = Math.min(width, height)
  const rect: Konva.Rect = new Konva.Rect({
    x,
    y,
    width: side,
    height: side,
    draggable: true,
    dragBoundFunc(position) {
      return boundSelection({ ...rect.size(), ...position }, layer.size(), 0, false)
    },
  })
  const transformer = new Konva.Transformer({
    nodes: [rect],
    rotateEnabled: false,
    flipEnabled: false,
    keepRatio: keepRatio.value,
    borderStroke: color,
    anchorFill: '#FFF',
    anchorStroke: color,
    anchorSize: 6,
    boundBoxFunc: (_, box) => ({
      ...boundSelection(box, layer.size(), Math.min(32, side), keepRatio.value),
      rotation: 0,
    }),
  })
  const container = layer.getStage()!.container()
  rect.on('mouseover', () => {
    rect.fill('#00CCFF20')
    container.style.cursor = 'move'
  })
  rect.on('mouseout', () => {
    rect.fill('transparent')
    container.style.cursor = ''
  })

  const setBox = (box: ReturnType<typeof boundSelection>) => {
    rect.setAttrs({ ...box, scaleX: 1, scaleY: 1 })
    transformer.forceUpdate()
  }
  const normalize = () => {
    setBox(boundSelection(rect.getClientRect(), layer.size(), 0, keepRatio.value))
  }
  rect.on('transformend', normalize)
  layer.add(outline, rect, transformer)

  return { outline, rect, transformer, setBox, normalize }
}
