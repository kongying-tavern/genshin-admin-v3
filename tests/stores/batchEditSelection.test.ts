import type { MarkerVo } from '@/api/alova/globals'
import { expect, it, vi } from 'vitest'
import { effectScope, reactive, ref } from 'vue'
import { useMarkers } from '@/stores/mapState/hooks/useMarkers'

const session = reactive({ scope: '账号一' })
vi.mock('@/stores/mapEntitySync', () => ({ useMapEntitySync: () => session }))
vi.mock('@/stores/mapState/hooks', () => ({
  useMarkerFilter: () => ({ markerFilterType: ref('basic') }),
  useMarkerAdvancedFilter: () => ({}),
}))
vi.mock('@/stores', () => ({}))
vi.mock('@/stores/utils', () => import('@/stores/utils/createRenderMarkers'))
vi.mock('@/utils', () => import('@/utils/pickMainItem'))

it('批量选集按 ID 读取最新可见记录，筛选与底图只影响地图展示', ({ onTestFinished }) => {
  const rows = reactive(
    new Map<number, MarkerVo>([
      [1, { id: 1, markerTitle: '旧标题', itemList: [{ itemId: 1 }], position: '1,1' }],
      [2, { id: 2, markerTitle: '另一底图', itemList: [{ itemId: 2 }], position: '2,2' }],
    ]),
  )
  const getVisibleMarker = (id: number) => {
    const row = rows.get(id)
    return row?.hiddenFlag ? undefined : row
  }
  const preference = reactive({ 'markerFilter.state.itemIds': [1, 2] })
  const tileStore = reactive({
    currentTileCode: 'A',
    mergedTileConfigs: {
      areaA: { tile: { code: 'A', center: [0, 0] } },
      areaB: { tile: { code: 'B', center: [100, 100] } },
    },
  })
  const scope = effectScope()
  onTestFinished(() => scope.stop())
  const state = scope.run(() =>
    useMarkers({
      archiveStore: { preference },
      markerStore: {
        getVisibleMarker,
        get markerList() {
          return Array.from(rows.values()).filter(row => !row.hiddenFlag)
        },
      },
      tileStore,
      areaStore: {
        areaIdMap: new Map([
          [1, { id: 1, code: 'areaA' }],
          [2, { id: 2, code: 'areaB' }],
        ]),
      },
      itemStore: {
        itemIdMap: new Map([
          [1, { id: 1, areaId: 1 }],
          [2, { id: 2, areaId: 2 }],
        ]),
      },
      itemTypeStore: {},
    } as unknown as Parameters<typeof useMarkers>[0]),
  )!

  state.setBatchEditMarkerIds(new Set([2, 1]))
  expect(state.batchEditMarkers.value.map(row => row.id)).toEqual([1, 2])
  expect(state.batchEditMarkerIds.value).toEqual(new Set([1, 2]))
  expect(state.currentMarkerIds.value).toEqual([1])
  expect(state.tempMarkers.value).toEqual([])
  const snapshot = { ...state.batchEditMarkers.value[0], __gs_isSnapshot: true }
  state.setTempMarkers('focus', [snapshot])
  preference['markerFilter.state.itemIds'] = []
  rows.set(1, { ...rows.get(1), markerTitle: '在线更新' })
  expect(state.currentLayerMarkers.value).toEqual([])
  expect(state.currentMarkers.value.map(row => row.markerTitle)).toEqual(['在线更新'])
  expect(state.batchEditMarkers.value.map(row => row.markerTitle)).toEqual(['在线更新', '另一底图'])
  state.setTempMarkers('focus', [])
  tileStore.currentTileCode = 'B'
  expect(state.currentMarkerIds.value).toEqual([2])
  expect(state.batchEditMarkersOnTile.value.map(row => row.id)).toEqual([2])
  expect(state.batchEditMarkerIds.value).toEqual(new Set([1, 2]))

  rows.delete(1)
  rows.set(2, { ...rows.get(2), hiddenFlag: 1 })
  expect(state.batchEditMarkerIds.value.size).toBe(0)
  expect(state.currentMarkerIds.value).toEqual([])
  session.scope = '账号二'
  rows.set(2, { ...rows.get(2), hiddenFlag: 0 })
  expect(state.batchEditMarkerIds.value.size).toBe(0)
})
