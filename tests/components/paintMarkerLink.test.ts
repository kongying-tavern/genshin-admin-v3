import { shallowMount } from '@vue/test-utils'
import { Subject } from 'rxjs'
import { expect, it, vi } from 'vitest'
import { nextTick, reactive, ref } from 'vue'
import PaintMarkerLink from '@/components/AppStateBar/components/PaintMarkerLink.vue'
import { GSMarkerLayer } from '@/packages/map'
import { MapSubject } from '@/shared'
import { useInteractionInfo } from '@/stores/mapState/hooks/useInteractionInfo'
import { useMapMission } from '@/stores/mapState/hooks/useMapMission'

vi.mock('@/hooks', () => import('@/hooks/useState'))
vi.mock('@/components', () => ({ AppWindowTeleporter: {} }))
vi.mock('@/packages/map', () => ({
  GSMarkerLayer: { layerName: 'GenshinMarkerLayer', isInstance: () => true },
  GSLinkLayer: class {
    static layerName = 'GSLinkLayer'
  },
}))
vi.mock('@/components/AppStateBar/components/MarkerLink', async () => ({
  ...(await import('@/components/AppStateBar/components/MarkerLink/shared')),
  LinkIndicator: {},
  LinkWindow: {},
  IconMarkerLink: {},
  MarkerIndicatorLayer: class {},
  useLinkCreate: () => ({ reset: vi.fn(), loading: ref(false) }),
  useLinkWindow: () => ({
    isOpen: ref(true),
    open: async () => {},
    dispose: vi.fn(),
    close$: new Subject(),
  }),
}))

const map = {
  ...useMapMission(),
  interaction: reactive(useInteractionInfo()),
  tempLayer: { set: vi.fn(), remove: vi.fn() },
  setTempMarkers: vi.fn(),
}
vi.mock('@/stores', () => ({
  useMapStateStore: () => map,
  useMarkerLinkStore: () => ({ groupIdByMarker: new Map(), groupIdMap: new Map() }),
}))

it('地图选点取消和确认都清除临时焦点，结束关联后恢复普通聚焦并停止悬浮监听', async () => {
  const layer = GSMarkerLayer.layerName
  const click = (id: number) =>
    MapSubject.click.next({
      info: { layer: {}, object: { id, render: { position: [id, id] } } },
      event: { leftButton: true },
    } as unknown as Parameters<typeof MapSubject.click.next>[0])
  const wrapper = shallowMount(PaintMarkerLink, { global: { stubs: { ElIcon: true } } })
  try {
    const mission = map.subscribeMission('markerLink', () => [])
    mission.update([])
    click(1)
    expect(map.interaction.isFocus(layer, 1)).toBe(true)
    click(1)
    expect(map.interaction.hasFocus(layer)).toBe(false)
    map.interaction.addFocus(layer, 42)
    expect(map.interaction.hasFocus(layer)).toBe(false)

    click(2)
    click(1)
    click(1)
    await nextTick()
    expect(mission.data.value).toMatchObject([{ fromId: 2, toId: 1, linkAction: 'TRIGGER' }])
    expect(map.interaction.hasFocus(layer)).toBe(false)
    expect(MapSubject.hover.observed).toBe(true)
    mission.clear()
    map.interaction.addFocus(layer, 42)
    await nextTick()
    expect(map.interaction.isFocus(layer, 42)).toBe(true)
    expect(MapSubject.hover.observed).toBe(false)
  } finally {
    wrapper.unmount()
  }
})
