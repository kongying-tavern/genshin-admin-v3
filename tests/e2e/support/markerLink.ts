import { createPinia, defineStore, setActivePinia } from 'pinia'
import { effectScope, nextTick, watchEffect } from 'vue'
import { useLinkLayer } from '@/hooks/useMapLayers/useLinkLayer'
import { GenshinMap, GSMarkerLayer } from '@/packages/map'
import {
  useArchiveStore,
  useAreaStore,
  useItemStore,
  useItemTypeStore,
  useMapStateStore,
  useMarkerLinkStore,
  useSocketStore,
  useTileStore,
  useUserStore,
} from '@/stores'
import { useMapEntitySync } from '@/stores/mapEntitySync'

export async function openLinkMap(canvas: HTMLCanvasElement) {
  const pinia = createPinia()
  setActivePinia(pinia)
  // 离线提供账号和底图，保留真实的 IndexedDB、点位、关联、聚焦和绘制流程。
  defineStore(useUserStore.$id, () => ({
    info: { id: 1, role: { code: 'ADMIN', mask: 5 } },
    auth: { userId: 1, accessToken: 'test' },
    isTokenValid: () => true,
    onBeforeLogout() {},
  }))(pinia)
  defineStore(useSocketStore.$id, () => ({ appEvent: { on() {} } }))(pinia)
  defineStore(useArchiveStore.$id, () => ({ preference: { 'markerFilter.state.itemIds': [1] } }))(
    pinia,
  )
  defineStore(useAreaStore.$id, () => ({ areaIdMap: new Map([[1, { id: 1, code: 'A' }]]) }))(pinia)
  defineStore(useItemStore.$id, () => ({
    itemIdMap: new Map([1, 2].map(id => [id, { id, areaId: 1 }])),
  }))(pinia)
  defineStore(useItemTypeStore.$id, () => ({}))(pinia)
  defineStore(useTileStore.$id, () => ({
    currentTileCode: 'A',
    mergedTileConfigs: { A: { tile: { code: 'A', center: [0, 0] } } },
    toMapCoordinate: (position: number[]) => position,
  }))(pinia)
  const sync = useMapEntitySync()
  const session = sync.current()
  const markers = [1, 2].map(id => ({
    id,
    version: 1,
    position: id === 1 ? '32,64' : '288,64',
    itemList: [{ itemId: id }],
  }))
  await sync.commit(session, {
    batches: {
      marker: { updates: markers, state: { baseline: true } },
      markerLink: { state: { baseline: true } },
    },
  })
  const state = useMapStateStore()
  const links = useMarkerLinkStore()
  const scope = effectScope()
  const map = new GenshinMap(canvas, {
    width: 320,
    height: 128,
    initialViewState: { target: [160, 64], zoom: 0 },
  })
  const { linkLayer } = scope.run(() => {
    const layer = useLinkLayer()
    watchEffect(() => map.setProps({ layers: [layer.linkLayer.value] }))
    return layer
  })!
  return {
    async focus(id: number) {
      state.interaction.setFocus(GSMarkerLayer.layerName, new Set([id]))
      await nextTick()
      return linkLayer.value?.props.data.map(link => link.id) ?? []
    },
    visible: () => state.currentMarkerIds,
    pick: () => map.pickObject({ x: 72, y: 64 })?.object?.id,
    create: () => links.linkMarker([{ fromId: 1, toId: 2, linkAction: 'TRIGGER' }]),
    remove: () => links.deleteMarkerLinkage([42]),
    trackDeletion: () =>
      links.trackLinkChange(session, { groups: ['group-1'], markers: [1, 2], deleted: [42] }),
    canMerge: () => links.isPreviewReady([{ fromId: 1, toId: 2 }]),
    async refresh() {
      await links.update({ isFull: true })
      if (links.managerError) throw new Error(links.managerError)
    },
    staleSnapshot: () => sync.commit(session, { batches: { marker: { updates: markers } } }),
    close() {
      scope.stop()
      map.finalize()
    },
  }
}
