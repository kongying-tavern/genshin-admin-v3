<script lang="ts" setup>
import type { OverlayChunk, OverlayChunkGroup } from '@/packages/map'
import { useArchiveStore, useOverlayStore } from '@/stores'
import OverlayArea from './OverlayArea.vue'
import OverlayGroup from './OverlayGroup.vue'
import { overlayFloorName, overlayHoverKey } from './overlayHover'

const overlayStore = useOverlayStore()
const archiveStore = useArchiveStore()
const hover = inject(overlayHoverKey)
const panel = useTemplateRef('panel')
const scroll = useTemplateRef('scroll')

const areaCode = computed(() => {
  return archiveStore.preference['markerFilter.state.areaCode']
})

const overlayGroups = computed(() => {
  if (!areaCode.value) return new Map<OverlayChunkGroup, OverlayChunk[]>()

  const currentAreaCode = areaCode.value

  const index = (chunk: OverlayChunk): number =>
    Number(chunk?.group?.areaIndexes?.get(currentAreaCode))
  const chunks = overlayStore.existOverlays
    .filter(chunk => chunk.areaCodes.has(currentAreaCode))
    .sort((a, b) => index(a) - index(b))

  const groups = Map.groupBy(chunks, ({ group }) => {
    return group
  })

  return groups
})

// 其他地区仍然激活的楼层也能被地图拾取。临时展示对应项，不改用户的地区选择。
const otherFloor = computed(() => {
  const parts = hover?.parts.value
  if (!parts || parts.some(chunk => areaCode.value && chunk.areaCodes.has(areaCode.value))) return
  return parts[0]
})

const pointToFloor = (event: PointerEvent) => {
  if (event.pointerType === 'touch' || !(event.target instanceof Element)) return
  hover?.fromPanel(event.target.closest<HTMLElement>('[data-overlay-item]')?.dataset.overlayItem)
}

if (hover) {
  watch(areaCode, () => hover.fromPanel())
  onMounted(() => {
    hover.panel.value = panel.value ?? undefined
  })
  onBeforeUnmount(() => {
    hover.panel.value = undefined
    hover.fromPanel()
  })
  watch(
    [hover.itemId, overlayGroups],
    () => {
      const list = scroll.value
      const row = list?.querySelector('.is-hovered')
      if (!list || !row || !hover.pointer.value) return
      const { top, bottom } = list.getBoundingClientRect()
      const rect = row.getBoundingClientRect()
      if (rect.top < top) list.scrollTop += rect.top - top - 4
      else if (rect.bottom > bottom) list.scrollTop += rect.bottom - bottom + 4
    },
    { flush: 'post' },
  )
}
</script>

<template>
  <div
    ref="panel"
    class="overlay-control-panel font-genshin w-full h-full overflow-hidden flex flex-col"
  >
    <OverlayArea />
    <div v-if="otherFloor" class="related-floor is-hovered">
      {{ otherFloor.group.name }} · {{ overlayFloorName(otherFloor) }}
    </div>

    <div
      ref="scroll"
      class="overlay-scrollbar overflow-auto flex-1 flex flex-col p-2 gap-2"
      @pointerover="pointToFloor"
      @pointerleave="hover?.fromPanel()"
      @pointercancel="hover?.fromPanel()"
    >
      <OverlayGroup
        v-for="[group, chunks] in overlayGroups"
        :key="group.id"
        :group="{ ...group, chunks }"
      />
    </div>
  </div>
</template>

<style scoped>
.overlay-control-panel {
  background: #ece5d8;
}

.related-floor {
  background: #ffe9b4;
  padding: 6px 10px;
  color: #495366;
  font-size: 13px;
  overflow-wrap: anywhere;
}

.overlay-scrollbar {
  &::-webkit-scrollbar {
    width: 8px;
    background-color: #d9d3c8;
  }
  &::-webkit-scrollbar-thumb {
    background-color: #4a5366;
  }
  &::-webkit-scrollbar-thumb:hover {
    background-color: #4a536680;
  }
}
</style>
