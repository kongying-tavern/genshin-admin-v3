import type { MarkerVo } from '@/api/alova/globals'
import type { GSLinkLayerProps, MarkerLinkMission } from '@/packages/map'
import type { LinkActionEnum } from '@/shared'
import { useSubscription } from '@vueuse/rxjs'
import { filter } from 'rxjs'
import { GSLinkLayer, GSMarkerLayer } from '@/packages/map'
import { LINK_CONFIG_MAP, MapSubject } from '@/shared'
import { useMapStateStore, useMarkerLinkStore, useMarkerStore, useTileStore } from '@/stores'

const isSameSet = <T>(a: Set<T>, b: Set<T>): boolean => {
  return a.size === b.size && a.isSubsetOf(b)
}

export const useLinkLayer = () => {
  const markerStore = useMarkerStore()
  const markerLinkStore = useMarkerLinkStore()
  const mapStateStore = useMapStateStore()
  const tileStore = useTileStore()

  const { data: rewritePositions } = mapStateStore.subscribeMission(
    'markerDragging',
    () => new Map(),
  )
  const { isProcessing: isLinking, data: missionLinks } = mapStateStore.subscribeMission(
    'markerLink',
    () => [],
  )
  const { isProcessing: isMultiSelecting } = mapStateStore.subscribeMission(
    'markerMultiSelect',
    () => '',
  )

  // 点位关联 focus 逻辑
  useSubscription(
    MapSubject.click
      .pipe(filter(({ event }) => [!isMultiSelecting.value, event.leftButton].every(Boolean)))
      .subscribe(({ info }) => {
        if (!info.object || !(info.layer instanceof GSLinkLayer)) {
          mapStateStore.interaction.removeFocus(GSLinkLayer.layerName)
          return
        }
        const linkInfo = info.object as GSLinkLayerProps['data'][number]
        const oldHover = mapStateStore.interaction.focusElements.get(GSLinkLayer.layerName) as
          | Set<string>
          | undefined
        if (oldHover?.has(linkInfo.id)) return
        mapStateStore.interaction.setFocus(GSLinkLayer.layerName, new Set([linkInfo.id]))
      }),
  )

  // 关联 hover
  useSubscription(
    MapSubject.hover.subscribe(({ info }) => {
      if (!(info.layer instanceof GSLinkLayer) || !info.object) {
        mapStateStore.interaction.removeHover(GSLinkLayer.layerName)
        mapStateStore.interaction.removeHover(GSMarkerLayer.layerName)
        return
      }
      const linkInfo = info.object as GSLinkLayerProps['data'][number]
      if (!linkInfo.id) return
      const oldHover = mapStateStore.interaction.hoverElements.get(GSLinkLayer.layerName) as
        | Set<string>
        | undefined
      if (oldHover?.has(linkInfo.id!)) return
      mapStateStore.interaction.setHover(GSLinkLayer.layerName, new Set([linkInfo.id!]))
      if (linkInfo.id.startsWith('temp')) return
      const linkId = Number(linkInfo.id)
      if (Number.isNaN(linkId)) return
      const link = markerLinkStore.idMap.get(linkId)
      if (!link) return
      mapStateStore.interaction.setHover(
        GSMarkerLayer.layerName,
        new Set([link.fromId!, link.toId!]),
      )
    }),
  )

  /** 用于渲染的真实关联组 id */
  const renderRealLinkGroupIds = computed<string[]>((oldGroupIds = []) => {
    const oldGroupIdSet = new Set(oldGroupIds)
    const newGroupIdSet = new Set<string>()
    const focusMarkerIds = mapStateStore.interaction.focusElements.get(GSMarkerLayer.layerName) as
      | Set<number>
      | undefined
    focusMarkerIds?.forEach(markerId => {
      if (!markerStore.getVisibleMarker(markerId)) return
      const group = markerLinkStore.groupIdByMarker.get(markerId)
      if (group) newGroupIdSet.add(group)
    })
    return isSameSet(oldGroupIdSet, newGroupIdSet) ? oldGroupIds : [...newGroupIdSet]
  })

  const renderLinks = computed<MarkerLinkMission[]>(() => {
    if (isMultiSelecting.value) return []
    // 编辑任务已经合并原组并剔除待删除项，提交回读期间继续显示这份预览。
    if (isLinking.value) return missionLinks.value
    return renderRealLinkGroupIds.value.flatMap(group =>
      (markerLinkStore.groupIdMap.get(group) ?? []).map(link => ({
        ...link,
        meta: { key: String(link.id) },
      })),
    )
  })

  // 渲染被关联带出的点位
  watch(
    [renderLinks, () => markerStore.revision],
    () => {
      if (!renderLinks.value?.length) {
        mapStateStore.setTempMarkers('markerLink', [])
        return
      }
      const result = renderLinks.value.reduce((result, link) => {
        const markerFrom = markerStore.getVisibleMarker(link.fromId!)
        markerFrom && result.push(markerFrom)
        const markerTo = markerStore.getVisibleMarker(link.toId!)
        markerTo && result.push(markerTo)
        return result
      }, [] as MarkerVo[])
      mapStateStore.setTempMarkers('markerLink', result)
    },
    { immediate: true },
  )

  /** 关联图层建立 */
  const linkLayer = computed<GSLinkLayer | undefined>(() => {
    if (!renderLinks.value.length) return

    const positionCache = new Map<number, DTO.Coordinate2D>()
    const position = (id: number) => {
      const cached = positionCache.get(id)
      if (cached) return cached
      const marker = markerStore.getVisibleMarker(id)
      if (!marker?.position) return
      const [x, y] = marker.position.split(',').map(Number)
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      const point = rewritePositions.value.get(id) ?? tileStore.toMapCoordinate([x, y])
      positionCache.set(id, point)
      return point
    }

    const data = renderLinks.value.reduce(
      (result, { fromId, toId, linkAction, meta }) => {
        const from = position(fromId!)
        const to = position(toId!)
        if (!from || !to) return result
        const color = LINK_CONFIG_MAP.get(linkAction as LinkActionEnum)?.lineColor
        if (!color) return result
        result.push({
          id: meta.key,
          from,
          to,
          color,
        })
        return result
      },
      [] as {
        id: string
        from: DTO.Coordinate2D
        to: DTO.Coordinate2D
        color: [r: number, g: number, b: number]
      }[],
    )

    if (!data.length) return
    const focusIds = mapStateStore.interaction.focusElements.get(GSLinkLayer.layerName) as
      | Set<string>
      | undefined

    return new GSLinkLayer({
      id: 'genshin-link',
      focusIds,
      hoverIds: mapStateStore.interaction.hoverElements.get(GSLinkLayer.layerName) as
        | Set<string>
        | undefined,
      data,
    })
  })

  return {
    linkLayer,
  }
}
