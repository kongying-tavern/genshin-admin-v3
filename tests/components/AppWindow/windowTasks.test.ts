import type { TweakControlInfo } from '@/components/MapMarkerTweakController/hooks'
import { mount } from '@vue/test-utils'
import { Subject } from 'rxjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, provide, reactive, ref, watchEffect } from 'vue'
import { useLinkCreate } from '@/components/AppStateBar/components/MarkerLink/hooks/useLinkCreate'
import { WindowContext } from '@/components/AppWindow/core'
import {
  createWindowWorkspace,
  windowContextKey,
  windowWorkspaceKey,
} from '@/components/AppWindow/hooks/windowWorkspace'
import { TextModifier } from '@/components/MapMarkerTweakController/core/modifiers/Text'
import { useMarkerTweaks } from '@/components/MapMarkerTweakController/hooks/useMarkerTweaks'
import { useMultiSelect } from '@/components/MapMarkerTweakController/hooks/useMultiSelect'
import { mapCanvasRef, MapSubject } from '@/shared'
import { useMapMission } from '@/stores/mapState/hooks/useMapMission'

const stores = vi.hoisted(() => ({
  allowed: true,
  linkMarker: vi.fn(),
  isPreviewReady: vi.fn(() => true),
  updateLinks: vi.fn(),
  tweakMarkers: vi.fn(),
  map: undefined as unknown,
  shortcut: undefined as unknown,
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}))

vi.mock('element-plus', () => ({
  ElMessage: { success: stores.success, warning: stores.warning, error: stores.error },
}))
vi.mock('@/components', async () => ({
  useAppWindow: (await import('@/components/AppWindow/hooks')).useAppWindow,
}))
vi.mock('@/packages/map', () => ({ GSMarkerLayer: { layerName: 'marker' } }))
vi.mock('@/stores/access', () => ({ useAccessStore: () => ({ get: () => stores.allowed }) }))
vi.mock('@/stores/markerLink', () => ({
  useMarkerLinkStore: () => ({
    linkMarker: stores.linkMarker,
    isPreviewReady: stores.isPreviewReady,
    update: stores.updateLinks,
  }),
}))
vi.mock('@/stores', () => ({
  useAccessStore: () => ({ get: () => stores.allowed }),
  useArchiveStore: () => ({ preference: { 'app.shortcutKey.multiselectMarker': 'Ctrl+K' } }),
  useMapStateStore: () => stores.map,
  useShortcutStore: () => stores.shortcut,
  useMarkerStore: () => ({ tweakMarkers: stores.tweakMarkers }),
}))

beforeEach(() => {
  vi.resetAllMocks()
  stores.allowed = true
})

afterEach(() => {
  mapCanvasRef.value = undefined
})

describe('窗口内的地图任务', () => {
  it('关联处置后丢弃旧提交的回调，新提交保持独立的 loading', async () => {
    const previous = Promise.withResolvers<{ group: string; syncing: boolean }>()
    const next = Promise.withResolvers<{ group: string; syncing: boolean }>()
    stores.linkMarker.mockReturnValueOnce(previous.promise).mockReturnValueOnce(next.promise)
    const { submit, loading, reset } = useLinkCreate()
    const oldSuccess = vi.fn()
    const newSuccess = vi.fn()
    const links = [{ fromId: 1, toId: 2, meta: { key: '1:2' } }]

    const old = submit(links, new Map(), oldSuccess)
    expect(loading.value).toBe(true)
    reset()
    expect(loading.value).toBe(false)
    const current = submit(links, new Map(), newSuccess)

    previous.resolve({ group: 'old', syncing: false })
    await old
    expect(loading.value).toBe(true)
    expect(oldSuccess).not.toHaveBeenCalled()
    expect(stores.success).not.toHaveBeenCalled()

    next.resolve({ group: 'new', syncing: false })
    await current
    expect(loading.value).toBe(false)
    expect(newSuccess).toHaveBeenCalledTimes(1)
    expect(stores.success).toHaveBeenCalledTimes(1)
  })

  it('关联已保存但回读未完成时提示同步中并结束编辑，避免重复提交', async () => {
    stores.linkMarker.mockResolvedValueOnce({ group: 'new', syncing: true })
    const { submit, loading } = useLinkCreate()
    const close = vi.fn()
    await submit([{ fromId: 1, toId: 2, meta: { key: '1-2' } }], new Map(), close)
    expect(stores.linkMarker).toHaveBeenCalledTimes(1)
    expect(stores.warning).toHaveBeenCalledWith(expect.stringContaining('已保存'))
    expect(stores.error).not.toHaveBeenCalled()
    expect(stores.success).not.toHaveBeenCalled()
    expect(loading.value).toBe(false)
    expect(close).toHaveBeenCalledOnce()
  })

  it('原组尚未加载时先核对并保留草稿，避免用不完整的预览覆盖原组', async () => {
    stores.isPreviewReady.mockReturnValueOnce(false)
    const { submit } = useLinkCreate()
    const close = vi.fn()
    await submit([{ fromId: 1, toId: 2, meta: { key: '1-2' } }], new Map(), close)
    expect(stores.updateLinks).toHaveBeenCalledExactlyOnceWith({ isFull: true })
    expect(stores.linkMarker).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
  })

  it('批量操作窗口更换实例后，旧请求结束不影响新窗口的提交', async () => {
    const oldRequest = Promise.withResolvers<void>()
    const newRequest = Promise.withResolvers<void>()
    stores.tweakMarkers
      .mockReturnValueOnce(oldRequest.promise)
      .mockReturnValueOnce(newRequest.promise)
    const generation = ref(1)
    const stage: TweakControlInfo = {
      id: 'title',
      prop: 'title',
      modifier: new TextModifier({
        field: 'markerTitle',
        label: '标题',
        type: 'trimLeft',
      }),
    }
    const { submit, loading } = useMarkerTweaks({
      markerList: ref([{ id: 123 }]),
      tweakList: ref([stage]),
      tweakData: ref(new Map([['title', {}]])),
      getGeneration: () => generation.value,
    })
    const previous = submit()
    expect(loading.value).toBe(true)
    expect(stores.tweakMarkers).toHaveBeenCalledTimes(1)
    generation.value += 1
    expect(loading.value).toBe(false)
    const current = submit()
    expect(stores.tweakMarkers).toHaveBeenCalledTimes(2)
    oldRequest.resolve()
    await previous
    expect(loading.value).toBe(true)
    expect(stores.success).not.toHaveBeenCalled()

    stores.allowed = false
    newRequest.resolve()
    await current
    expect(loading.value).toBe(false)
    expect(stores.success).not.toHaveBeenCalled()
    await submit()
    expect(stores.tweakMarkers).toHaveBeenCalledTimes(2)
  })

  it('画布快捷键打开批量窗口后能框选，登出和卸载共用一次收尾', async () => {
    const context = new WindowContext()
    context.setWorkspaceSize({ width: 1000, height: 600 })
    const shortcut$ = new Subject<{ ev: KeyboardEvent; value: string }>()
    const workspace = defineComponent({
      setup() {
        provide(windowContextKey, context)
        provide(
          windowWorkspaceKey,
          createWindowWorkspace(
            context,
            () => false,
            vi.fn(),
            () => undefined,
          ),
        )
        watchEffect(
          () => {
            for (const { info } of context.panels.value) context.markMounted(info)
          },
          { flush: 'post' },
        )
        return () => h(Owner)
      },
    })
    const focus = reactive(new Map([['marker', new Set([456])]]))
    const marker = {
      id: 123,
      markerTitle: '初始标题',
      render: { position: [10, 10], tileCode: 'A' },
    }
    const other = { ...marker, id: 456, render: { position: [25, 25], tileCode: 'A' } }
    const layer = ref([marker, other])
    const visible = reactive(
      new Map([
        [marker.id, marker],
        [other.id, other],
      ]),
    )
    const selected = ref(new Set<number>())
    const resolved = () => Array.from(selected.value).flatMap(id => visible.get(id) ?? [])
    const tileCode = ref('A')
    const lock = vi.fn()
    const finished = vi.fn()
    let controls!: ReturnType<typeof useMultiSelect>
    const Owner = defineComponent({
      setup() {
        stores.shortcut = { shortcut$ }
        stores.map = {
          ...useMapMission(),
          get currentLayerMarkers() {
            return layer.value
          },
          get batchEditMarkerIds() {
            return new Set(resolved().map(row => row.id))
          },
          get batchEditMarkers() {
            return resolved()
          },
          get batchEditMarkersOnTile() {
            return resolved().filter(row => row.render.tileCode === tileCode.value)
          },
          setBatchEditMarkerIds: (ids: Set<number>) => {
            selected.value = ids
          },
          setCursor: vi.fn(),
          setViewPortLocked: lock,
          interaction: {
            isFocus: (layer: string, id: number) => focus.get(layer)?.has(id),
            removeFocus: (layer: string) => focus.delete(layer),
            setFocus: (layer: string, ids: Set<number>) => focus.set(layer, ids),
            focusElements: focus,
            setIsPopoverOnHover: vi.fn(),
          },
        }
        controls = useMultiSelect()
        controls.onFinalize(finished)
        return () => [h('canvas', { ref: mapCanvasRef, tabindex: 0 }), h('input')]
      },
    })
    const wrapper = mount(workspace, { attachTo: document.body })
    const canvas = wrapper.get('canvas').element
    const fireShortcut = (target: Element) => {
      const ev = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })
      target.dispatchEvent(ev)
      shortcut$.next({ ev, value: 'Ctrl+K' })
    }
    fireShortcut(wrapper.get('input').element)
    expect(controls.isMatched.value).toBe(false)
    canvas.focus()
    fireShortcut(canvas)
    await vi.waitFor(() => expect(context.reader.names()).toEqual(['点位批量操作']))
    expect(document.activeElement).toBe(canvas)
    expect(controls.markerList.value).toEqual([])

    const drag = (x: number, y: number, rightButton = false) =>
      ({
        info: { coordinate: [x, y] },
        event: {
          leftButton: !rightButton,
          rightButton,
          srcEvent: { ctrlKey: true },
          center: { x, y },
        },
      }) as Parameters<typeof MapSubject.drag.next>[0]
    MapSubject.dragStart.next(drag(0, 0))
    MapSubject.drag.next(drag(20, 20))
    expect(lock).toHaveBeenLastCalledWith(true)
    expect(controls.currentSelectedIds.value).toEqual(new Set([123]))
    window.dispatchEvent(new Event('pointerup'))
    expect(focus.get('marker')).toEqual(new Set([456]))

    layer.value = [other]
    focus.clear()
    visible.set(marker.id, { ...marker, markerTitle: '同步后的标题' })
    expect(controls.markerList.value.map(row => row.markerTitle)).toEqual(['同步后的标题'])
    tileCode.value = 'B'
    expect(controls.otherTileCount.value).toBe(1)
    tileCode.value = 'A'
    expect(controls.otherTileCount.value).toBe(0)
    MapSubject.dragStart.next(drag(20, 20))
    MapSubject.drag.next(drag(30, 30))
    window.dispatchEvent(new Event('pointerup'))
    expect(controls.currentSelectedIds.value).toEqual(new Set([123, 456]))
    MapSubject.dragStart.next(drag(0, 0, true))
    MapSubject.drag.next(drag(20, 20, true))
    window.dispatchEvent(new Event('pointerup'))
    expect(controls.currentSelectedIds.value).toEqual(new Set([456]))
    visible.delete(other.id)
    expect(controls.markerList.value).toEqual([])

    focus.set('marker', new Set([123]))
    context.clearWindow('logout')
    expect(lock).toHaveBeenLastCalledWith(false)
    expect(selected.value.size).toBe(0)
    expect(controls.isMatched.value).toBe(false)
    expect(controls.shape.value).toBeUndefined()
    expect(focus.get('marker')).toEqual(new Set([123]))
    fireShortcut(canvas)
    await vi.waitFor(() => expect(context.reader.names()).toEqual(['点位批量操作']))
    expect(controls.markerList.value).toEqual([])
    wrapper.unmount()
    expect(finished).toHaveBeenCalledTimes(2)
  })
})
