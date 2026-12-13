import type { LayersList } from 'deck.gl'
import type { GSMarkerInfo, GSOverlayerProps } from '@/packages/map'
import { LineLayer } from 'deck.gl'
import { GSOverlayer, GSTileLayer } from '@/packages/map'
import { TempLayerIndex } from '@/shared'
import { useMapStateStore, useOverlayStore, useTileStore } from '@/stores'
import { useOverlayResourcesStore } from '@/stores/overlayResources'
import { useTileSessionStore } from '@/stores/tileSession'
import { useLinkLayer } from './useLinkLayer'
import { useMarkerLayer } from './useMarkerLayer'
import { useTagLayer } from './useTagLayer'

/** 每个 Deck 实例独立持有图层，底图和当前楼层使用同一份地图配置。 */
export const useTerrainLayers = (
  hover?: () => Pick<GSOverlayerProps, 'pickable' | 'hoveredItemId'>,
) => {
  const tileStore = useTileStore()
  const tileSession = useTileSessionStore()
  const overlayStore = useOverlayStore()
  const overlayResources = useOverlayResourcesStore()

  // ============================== 底图图层 ==============================
  const tileLayer = computed(() => {
    const tile = tileStore.currentTileConfig?.tile
    const session = tileSession.session
    if (!tile || !session) return
    return new GSTileLayer({
      session,
      code: tile.code,
      size: tile.size,
      extension: tile.extension,
      tilesOffset: tile.tilesOffset,
    })
  })

  // ============================== 附加图层 ==============================
  const overlayer = computed(() => {
    if (!tileStore.currentTileConfig) return
    const [w, h] = tileStore.currentTileConfig.tile.size
    const [ox, oy] = tileStore.currentTileConfig.tile.tilesOffset
    const xmin = ox
    const ymin = oy
    const xmax = w + ox
    const ymax = h + oy
    return new GSOverlayer({
      ...hover?.(),
      bounds: [xmin, ymin, xmax, ymax],
      showOverlayMask: overlayStore.showMask,
      chunkMap: overlayStore.chunkMap,
      images: overlayResources.images,
      normalChunks: overlayStore.visibleChunks.default,
      tileLikeChunks: overlayStore.visibleChunks.tile,
    })
  })

  return computed<LayersList>(() => [tileLayer.value, overlayer.value])
}

export const useMapLayers = (
  hideAreaTags = () => false,
  hover?: Parameters<typeof useTerrainLayers>[0],
) => {
  const terrainLayers = useTerrainLayers(hover)
  const mapStateStore = useMapStateStore()
  const { data: markerDraggingMission } = mapStateStore.subscribeMission(
    'markerDragging',
    () => new Map(),
  )

  // ============================== 标签图层 ==============================
  const { tagLayer } = useTagLayer()

  // ============================== 拖拽指示 ==============================
  const markerDraggingLineLayer = computed(() => {
    if (!markerDraggingMission.value.size) return
    const markers: GSMarkerInfo[] = []
    markerDraggingMission.value.forEach((_, markerId) => {
      const marker = mapStateStore.currentMarkerIdMap.get(markerId)
      marker && markers.push(marker)
    })
    return new LineLayer<GSMarkerInfo>({
      id: 'marker-dragging-line',
      data: markers,
      getColor: [255, 255, 0, 255],
      getWidth: 2,
      getSourcePosition: ({ render }) => {
        return render.position
      },
      getTargetPosition: ({ id, render }) => {
        return markerDraggingMission.value.get(id!) ?? render.position
      },
    })
  })

  // ============================== 关联图层 ==============================
  const { linkLayer } = useLinkLayer()

  // ============================== 点位图层 ==============================
  const { markerLayer } = useMarkerLayer()

  // ============================== 图层汇总 ==============================
  const layers = computed<LayersList>(() => {
    const res = [
      ...terrainLayers.value,

      hideAreaTags() ? undefined : tagLayer.value,

      linkLayer.value,

      ...mapStateStore.tempLayer.toLayers(TempLayerIndex.BeforeMarkerDraggingLine),
      markerDraggingLineLayer.value,
      ...mapStateStore.tempLayer.toLayers(TempLayerIndex.AfterMarkerDraggingLine),

      ...mapStateStore.tempLayer.toLayers(TempLayerIndex.BeforeMarker),
      markerLayer.value,
      ...mapStateStore.tempLayer.toLayers(TempLayerIndex.AfterMarker),
    ]
    return res
  })

  return {
    layers,
  }
}
