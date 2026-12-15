<script lang="ts" setup>
import type { ChestPart } from '../../validators/chest'
import type { MarkerItems } from './useMarkerItems'
import type { AreaVo, ItemVo } from '@/api/alova/globals'
import { AppItemSelecter } from '@/components'
import ItemSelectButton from '@/components/AppItemSelecter/ItemSelectButton.vue'
import { useIconStore } from '@/stores'
import { groupChestItems, toggleMarkerItem } from '../../validators/chest'

const props = defineProps<{ items: MarkerItems }>()
const iconStore = useIconStore()
const selector = useTemplateRef('selector')
const isAreaDisabled = (area: AreaVo) =>
  area.code !== props.items.areaCode && props.items.codes.includes(area.code!)

const parts = ['quality', 'way'] as const
const group = computed(() => {
  const { quality, way } = props.items.chestTypes
  if (quality?.id === undefined || way?.id === undefined) return
  return { name: '宝箱', ids: [quality.id, way.id] }
})

const candidates = (items: ItemVo[]) => {
  const grouped = groupChestItems(items, props.items.chestTypes, item => item)
  return parts.map(part => ({ part, entries: grouped[part] }))
}

const toggleSelection = (selection: ItemVo[], item: ItemVo) =>
  toggleMarkerItem(selection, item, props.items.chestTypes)

const sections = useTemplateRef<HTMLElement[]>('sections')
let pulse: Animation | undefined
let observer: ResizeObserver | undefined
const stopHighlight = () => {
  pulse?.cancel()
  observer?.disconnect()
}
onBeforeUnmount(stopHighlight)

const showChest = async (part: ChestPart) => {
  stopHighlight()
  selector.value?.showGroup()
  await nextTick()
  const section = sections.value?.find(el => el.dataset.part === part)
  if (!section) return
  // 附加面板在展开过渡期间会隐藏内容，等目标实际可见再滚动、聚焦和高亮。
  observer = new ResizeObserver(() => {
    if (!section.clientWidth || !section.clientHeight) return
    observer?.disconnect()
    section.scrollIntoView({ block: 'start' })
    section.focus({ preventScroll: true })
    const highlight = {
      backgroundColor: 'var(--el-color-primary-light-8)',
      boxShadow: 'inset 0 0 0 1px var(--el-color-primary)',
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    pulse = reduced
      ? section.animate([highlight, highlight], { duration: 1600 })
      : section.animate([{}, highlight, {}], {
          duration: 620,
          iterations: 3,
          easing: 'ease-in-out',
        })
  })
  observer.observe(section)
}
defineExpose({ showChest })
</script>

<template>
  <div class="h-full overflow-hidden flex flex-col gap-2">
    <AppItemSelecter
      ref="selector"
      :model-value="items.selection"
      :area-code="items.areaCode"
      :show-total="false"
      :is-area-disabled="isAreaDisabled"
      :type-group="group"
      :toggle-selection="toggleSelection"
      class="flex-1"
      @update:model-value="items.select"
      @update:area-code="items.changeArea"
    >
      <template #group="{ items: options, selected, toggle }">
        <section
          v-for="{ part, entries } in candidates(options)"
          :key="part"
          ref="sections"
          :data-part="part"
          role="group"
          tabindex="-1"
          :aria-label="items.chestTypes[part]?.name"
          class="chest-section"
        >
          <div class="flex flex-wrap items-baseline gap-x-2 mb-1">
            <strong class="text-sm">{{ items.chestTypes[part]?.name }}</strong>
            <span class="text-xs text-[var(--el-text-color-secondary)]">
              {{ part === 'quality' ? '单选' : '至少选一项，可多选' }}
            </span>
          </div>
          <div class="chest-grid">
            <ItemSelectButton
              v-for="item in entries"
              :key="item.id"
              :item
              :mode="part === 'quality' ? 'single' : 'multiple'"
              :actived="selected.has(item.id!)"
              :src="iconStore.iconTextureUrl"
              :mapping="iconStore.iconCoordMap.get(item.iconId ?? -1)"
              @click="toggle(item)"
            />
            <div
              v-if="!entries.length"
              class="col-span-full text-xs text-[var(--el-text-color-secondary)]"
            >
              当前地区暂无可选项
            </div>
          </div>
        </section>
      </template>
    </AppItemSelecter>

    <el-alert :closable="false"> 切换地区会保留同名物品及数量，清除其余物品。 </el-alert>
  </div>
</template>

<style scoped>
.chest-section {
  padding: 6px;
  margin-right: 4px;
  border-radius: 6px;
  line-height: 1.6;
  scroll-margin-block: 4px;
  &:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
  }
  & + & {
    margin-top: 8px;
  }
}

.chest-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(118px, 100%), 1fr));
  gap: 4px;
  & > button {
    border: 1px solid var(--el-border-color-lighter);
  }
  & > button[aria-pressed='true'] {
    background: var(--el-color-primary-light-9);
    border-color: var(--el-color-primary);
  }
}
</style>
