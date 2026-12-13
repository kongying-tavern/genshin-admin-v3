import type { PickingInfo } from 'deck.gl'
import type { GenshinMap, GenshinMapViewState, OverlayChunk } from '@/packages/map'
import { mount } from '@vue/test-utils'
import { LineLayer, ScatterplotLayer } from 'deck.gl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, nextTick, provide, reactive, ref, shallowRef } from 'vue'
import MapOverlayController from '@/components/MapOverlayController/MapOverlayController.vue'
import OverlayHoverGuide from '@/components/MapOverlayController/OverlayHoverGuide.vue'
import { provideOverlayHover } from '@/components/MapOverlayController/overlayHover'
import { GSOverlayer } from '@/packages/map/src/core/gsOverlayer'
import { mapCanvasRef, mapContainerKey, MapSubject, mapViewStateKey } from '@/shared'

vi.mock('@/components/MapOverlayController/OverlayArea.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/stores', () => ({
  useOverlayStore: () => store,
  useArchiveStore: () => ({ preference }),
}))

function chunk(id: string, floor = id, area = 'A'): OverlayChunk {
  const areaCodes = new Set([area])
  return {
    id,
    areaCodes,
    label: id,
    url: id,
    bounds: [
      [0, 0],
      [40, 40],
    ],
    item: { id: floor, name: floor },
    group: {
      id: floor,
      name: '高塔',
      areaCodes,
      areaIndexes: new Map([[area, 0]]),
      multiple: floor !== '单选',
      mask: false,
      role: floor === '底图' ? 'tile' : 'default',
    },
  }
}
const first = chunk('左', '一层')
const second = { ...first, id: '右', url: '右' }
const remote = chunk('别区', '三层', 'B')
const chunks = [first, second, chunk('单选'), chunk('未选'), chunk('底图'), remote]
const preference = reactive({ 'markerFilter.state.areaCode': 'A' })
const store = reactive({ existOverlays: chunks, activedItemIds: new Set<string>() })
const enabled = ref(true)
const layer = new GSOverlayer({
  bounds: [0, 0, 40, 40],
  chunkMap: new Map(chunks.map(c => [c.id, c])),
  normalChunks: [],
  tileLikeChunks: [],
  images: new Map(),
  pickable: true,
})
const pick = (object = first): PickingInfo => ({
  layer,
  object,
  x: 24,
  y: 75,
  coordinate: [10, 30],
  pixelRatio: 1,
  index: 0,
  picked: true,
  color: new Uint8Array([1, 2, 3, 4]),
})

let hover: ReturnType<typeof provideOverlayHover>
const mountPanel = () =>
  mount(
    {
      setup() {
        hover = provideOverlayHover(enabled, () =>
          store.existOverlays.filter(
            c => c.group.role === 'default' && store.activedItemIds.has(c.item.id),
          ),
        )
        return () => h(MapOverlayController)
      },
    },
    { global: { stubs: { ElIcon: true, RefreshLeft: true } } },
  )

describe('普通叠层和控制器的悬停联动', () => {
  let wrapper: ReturnType<typeof mountPanel>
  const pointAt = (name: string, pointerType = 'mouse') =>
    wrapper.get(`[title="${name}"] .text-container`).trigger('pointerover', { pointerType })

  beforeEach(() => {
    enabled.value = true
    preference['markerFilter.state.areaCode'] = 'A'
    store.existOverlays = chunks
    store.activedItemIds = new Set(['一层', '三层', '单选', '底图'])
    wrapper = mountPanel()
  })
  afterEach(() => wrapper.unmount())

  it('多个分片对应同一行，地图命中后滚到该行，离开信息保留 layer 仍取消高亮', async () => {
    const list = wrapper.get('.overlay-scrollbar').element
    const row = wrapper.get('[data-overlay-item="一层"]').element
    expect(hover.panel.value).toBe(wrapper.get('.overlay-control-panel').element)
    expect(wrapper.findAll('[data-overlay-item="一层"]')).toHaveLength(1)
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 100))
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 150, 200, 32))
    const info = pick(second)
    const forwarded = hover.fromMap(info)
    expect(forwarded).toMatchObject({
      picked: false,
      index: -1,
      layer: null,
      object: undefined,
      color: null,
      coordinate: [10, 30],
    })
    expect(info.picked).toBe(true)
    await nextTick()
    expect(list.scrollTop).toBeGreaterThanOrEqual(82)
    expect(wrapper.get('.is-hovered').element).toBe(row)
    expect(hover.pointer.value).toEqual([24, 75])
    expect(hover.parts.value?.map(c => c.id)).toEqual(['左', '右'])
    hover.fromMap({ ...info, picked: false })
    await nextTick()
    expect(wrapper.find('.is-hovered').exists()).toBe(false)
    expect(hover.pointer.value).toBeUndefined()
  })

  it('跨区拾取显示临时楼层，保留地区选择，切换到对应地区则指向原有行', async () => {
    hover.fromMap(pick(remote))
    await nextTick()
    expect(wrapper.get('.related-floor').text()).toBe('高塔 · 三层')
    expect(preference['markerFilter.state.areaCode']).toBe('A')
    preference['markerFilter.state.areaCode'] = 'B'
    await nextTick()
    expect(wrapper.find('.related-floor').exists()).toBe(false)
    expect(wrapper.get('.is-hovered').attributes('data-overlay-item')).toBe('三层')
  })

  it('控制器单选和多选项均可指向已显示的楼层，离开、取消和失焦清理', async () => {
    hover.fromMap(pick())
    await pointAt('单选')
    expect(hover.itemId.value).toBe('单选')
    expect(hover.pointer.value).toBeUndefined()
    await wrapper.get('.overlay-scrollbar').trigger('pointerleave')
    expect(hover.itemId.value).toBeUndefined()
    await pointAt('一层')
    expect(hover.parts.value).toHaveLength(2)
    await wrapper.get('.overlay-scrollbar').trigger('pointercancel')
    expect(hover.itemId.value).toBeUndefined()
    await pointAt('一层')
    window.dispatchEvent(new Event('blur'))
    expect(hover.itemId.value).toBeUndefined()
  })

  it('未激活楼层、底图、触摸和禁用期间不高亮，不改变激活顺序', async () => {
    const original = [...store.activedItemIds]
    await pointAt('未选')
    expect(hover.itemId.value).toBeUndefined()
    await pointAt('底图')
    expect(hover.itemId.value).toBeUndefined()
    await pointAt('一层', 'touch')
    expect(hover.itemId.value).toBeUndefined()
    await pointAt('一层')
    enabled.value = false
    expect(hover.itemId.value).toBeUndefined()
    hover.fromMap(pick())
    enabled.value = true
    expect(hover.itemId.value).toBeUndefined()
    expect([...store.activedItemIds]).toEqual(original)
  })

  it('命中分片隐藏后即使同层还有其他分片也清除悬停', async () => {
    hover.fromMap(pick())
    store.existOverlays = chunks.slice(1)
    await nextTick()
    expect(hover.itemId.value).toBeUndefined()
    expect(hover.pointer.value).toBeUndefined()
    hover.fromMap(pick())
    expect(hover.itemId.value).toBeUndefined()
  })

  it('点位和连线拾取信息原样转发，并立即取消叠层高亮', () => {
    for (const other of [new ScatterplotLayer({}), new LineLayer({})]) {
      hover.fromMap(pick())
      const info = { ...pick(), layer: other }
      expect(hover.fromMap(info)).toBe(info)
      expect(hover.itemId.value).toBeUndefined()
    }
  })
})

it('前往边缘按钮途中经过其他叠层，保留原目标，点击后定位全部分片并清除悬停', async () => {
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
  mapCanvasRef.value = canvas
  const change = vi.spyOn(MapSubject.viewState, 'next')
  const viewport = { zoom: 0, project: (p: number[]) => p, unproject: (p: number[]) => p }
  const deck = { getViewports: () => [viewport] } as unknown as GenshinMap
  const offscreen = chunk('远端', '二层')
  offscreen.bounds = [
    [1100, 220],
    [1200, 320],
  ]
  const otherPart = {
    ...offscreen,
    id: '近端',
    bounds: [
      [900, 220],
      [1000, 320],
    ],
  } satisfies OverlayChunk
  const onsite = chunk('屏内', '高塔 · 一层')
  const wrapper = mount({
    setup() {
      provide(mapContainerKey, ref<HTMLElement>())
      provide(mapViewStateKey, shallowRef<GenshinMapViewState>({ zoom: 0, target: [400, 300] }))
      hover = provideOverlayHover(ref(true), () => [onsite, offscreen, otherPart])
      return () => h(OverlayHoverGuide, { deck })
    },
  })
  try {
    hover.fromPanel('二层')
    await nextTick()
    const button = wrapper.get('.overlay-direction')
    expect(button.attributes('aria-label')).toBe('定位到高塔 · 二层')
    hover.fromPanel()
    await nextTick()
    hover.fromMap(pick(onsite))
    await nextTick()
    expect(wrapper.get('.overlay-tooltip strong').text()).toBe('一层')
    expect(wrapper.get('.overlay-direction').attributes('aria-label')).toBe('定位到高塔 · 二层')
    await button.trigger('click')
    expect(change).toHaveBeenCalledWith(expect.objectContaining({ target: [1068, 290], zoom: 0 }))
    expect(wrapper.find('.overlay-direction').exists()).toBe(false)
    expect(hover.itemId.value).toBeUndefined()
  } finally {
    wrapper.unmount()
    mapCanvasRef.value = undefined
  }
})
