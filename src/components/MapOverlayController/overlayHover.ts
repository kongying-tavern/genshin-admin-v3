import type { PickingInfo } from 'deck.gl'
import type { OverlayChunk } from '@/packages/map'
import type { Point } from './overlayGeometry'
import { GSOverlayer } from '@/packages/map'

export const overlayHoverKey: InjectionKey<ReturnType<typeof provideOverlayHover>> =
  Symbol('overlay-hover')

/** 部分配置把分组名也写进了楼层名，如「西风骑士团遗迹 · 地下一层」。 */
export function overlayFloorName({ group, item }: OverlayChunk) {
  const prefix = group.name.trim()
  const name = item.name.trim()
  if (prefix && name.startsWith(prefix)) {
    const suffix = name.slice(prefix.length).trim()
    if (suffix.startsWith('·')) return suffix.slice(1).trim() || name
  }
  return name
}

/** 地图命中具体分片，控制器操作整个楼层。两个入口只共享楼层标识，不占用点位的交互状态。 */
export function provideOverlayHover(enabled: Ref<boolean>, visible: () => OverlayChunk[]) {
  const panel = shallowRef<HTMLElement>()
  const panelItem = ref<string>()
  const hit = shallowRef<{ chunk: OverlayChunk; point: Point }>()
  const floors = computed(() => Map.groupBy(visible(), chunk => chunk.item.id))
  const itemId = computed(() => {
    const id = panelItem.value ?? hit.value?.chunk.item.id
    if (enabled.value && id && floors.value.has(id)) return id
  })
  const parts = computed(() => (itemId.value ? floors.value.get(itemId.value) : undefined))
  const pointer = computed(() => (panelItem.value ? undefined : hit.value?.point))

  function clearMap() {
    hit.value = undefined
  }

  function clear() {
    clearMap()
    panelItem.value = undefined
  }

  function fromPanel(id?: string) {
    if (id) clearMap()
    panelItem.value = enabled.value ? id : undefined
  }

  const visibleChunk = (chunk: OverlayChunk) =>
    floors.value.get(chunk.item.id)?.some(part => part.id === chunk.id)

  function fromMap(info: PickingInfo) {
    const overlay = info.layer instanceof GSOverlayer
    const chunk: OverlayChunk | undefined = overlay && info.picked ? info.object : undefined
    if (
      enabled.value
      && !panelItem.value
      && chunk
      && chunk.group.role === 'default'
      && visibleChunk(chunk)
    ) {
      hit.value = { chunk, point: [info.x, info.y] }
    } else {
      clearMap()
    }
    // 对点位、关联和任务订阅者保持地图空白处原有的事件语义。
    return overlay
      ? {
          ...info,
          picked: false,
          index: -1,
          layer: null,
          sourceLayer: null,
          color: null,
          object: undefined,
        }
      : info
  }

  watch(enabled, clear, { flush: 'sync' })
  watch(floors, () => {
    const chunk = hit.value?.chunk
    if (chunk && !visibleChunk(chunk)) clearMap()
  })
  useEventListener(window, 'blur', clear)
  const state = {
    enabled,
    panel,
    itemId,
    parts,
    pointer,
    fromMap,
    fromPanel,
    clear,
    clearMap,
    floors,
  }
  provide(overlayHoverKey, state)
  return state
}
