<script setup lang="ts">
import type { MarkerItems } from './useMarkerItems'
import type { AreaVo } from '@/api/alova/globals'
import { useFormItem } from 'element-plus'
import { useAreaStore, useItemTypeStore } from '@/stores'
import { AddonTeleporter } from '..'
import ItemDetail from './ItemDetail.vue'
import ItemSubSummary from './ItemSubSummary.vue'

const props = defineProps<{ items: MarkerItems }>()
const areaStore = useAreaStore()
const itemTypeStore = useItemTypeStore()
const isAddonActived = defineModel<boolean>('isAddonActived', { required: true })
const { formItem } = useFormItem()
const isError = computed(() => formItem?.validateState === 'error')

const isAreaDisabled = (area: AreaVo) =>
  area.code !== props.items.areaCode && props.items.codes.includes(area.code!)

watch(
  () => props.items.groups,
  () => formItem?.validate('change').catch(() => false),
)

const virtualRef = ref<HTMLElement>()
const popoverItems = shallowRef<number[]>([])
</script>

<template>
  <div class="item-summary-tabs">
    <div
      v-if="!items.groups.length"
      class="empty-button h-full border rounded grid place-items-center transition-all"
      :class="
        isAddonActived
          ? 'border-[var(--el-color-primary)] \
        text-[var(--el-color-primary)]'
          : 'border-[var(--el-border-color)] \
        text-[var(--el-text-color-secondary)] \
        hover:bg-[var(--el-color-primary-light-9)] \
        active:border-[var(--el-color-primary)] \
        active:text-[var(--el-color-primary)] \
        cursor-pointer'
      "
      @click="isAddonActived = true"
    >
      添加物品
    </div>

    <div v-else class="tab-headers">
      <div class="flex-1 overflow-hidden">
        <el-tabs
          :model-value="items.areaCode"
          @update:model-value="code => items.activate(String(code))"
          class="item-tabs-header"
          type="border-card"
          :style="{
            'border-color': isError
              ? 'var(--el-color-danger)'
              : isAddonActived
                ? 'var(--el-color-primary)'
                : 'var(--el-border-color)',
          }"
          @tab-click="isAddonActived = true"
        >
          <el-tab-pane
            v-for="{ area, items: rows } in items.groups"
            :key="area.id"
            :label="area.name"
            :name="area.code"
          >
            <template #label>
              <div class="h-full text-xs flex items-center gap-1">
                <div class="w-20 flex flex-col overflow-hidden">
                  <div class="w-full whitespace-nowrap text-ellipsis overflow-hidden">
                    {{ areaStore.areaIdMap.get(area.parentId ?? -1)?.name ?? 'unknown' }}
                  </div>
                  <div
                    class="w-full whitespace-nowrap text-ellipsis overflow-hidden"
                    :title="area.name"
                  >
                    {{ area.name }}
                  </div>
                </div>
              </div>
            </template>

            <div class="h-[70px]">
              <div v-if="!rows.length" class="text-center px-2">当前地区没有物品</div>
              <div v-if="!rows.length" class="w-full flex items-center justify-center gap-2">
                <el-button
                  text
                  type="danger"
                  style="padding: 4px 8px"
                  @click="items.removeEmptyArea(area.code!)"
                >
                  删除地区
                </el-button>
                <div class="text-[var(--el-text-color-secondary)]">或</div>
                <el-button
                  text
                  type="primary"
                  style="padding: 4px 8px"
                  @click="isAddonActived = true"
                >
                  添加物品
                </el-button>
              </div>
              <el-scrollbar always noresize>
                <ItemSubSummary
                  v-for="{ item, link } in rows"
                  :key="item.id"
                  :count="link.count"
                  @update:count="count => items.setCount(item.id!, count)"
                  v-model:virtual-ref="virtualRef"
                  v-model:popover-items="popoverItems"
                  :data="item"
                  class="h-[32px]"
                  @delete="
                    items.select(items.selection.filter(selected => selected.id !== item.id))
                  "
                />
              </el-scrollbar>
            </div>
          </el-tab-pane>

          <template #add-icon>
            <el-icon title="添加地区">
              <Plus />
            </el-icon>
          </template>
        </el-tabs>

        <el-popover
          :virtual-ref="virtualRef"
          :disabled="popoverItems.length <= 0"
          trigger="hover"
          virtual-triggering
        >
          <div
            v-for="id in popoverItems"
            :key="id"
            class="h-5 leading-5 bg-[var(--el-color-warning-light-9)] text-[var(--el-color-warning)] text-xs px-1 rounded-sm"
          >
            {{ itemTypeStore.itemTypeIdMap.get(id)?.name ?? `(id:${id})` }}
          </div>
        </el-popover>
      </div>
    </div>

    <AddonTeleporter :active="isAddonActived">
      <ItemDetail
        :model-value="items.selection"
        @update:model-value="items.select"
        :area-code="items.areaCode"
        :is-area-disabled="isAreaDisabled"
        @update:area-code="items.changeArea"
      />
    </AddonTeleporter>
  </div>
</template>

<style scoped>
.item-summary-tabs {
  width: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  gap: 4px;
}

.item-tabs-header {
  --tab-header-height: 40px;

  border-radius: 4px;
  overflow: hidden;

  :deep(.el-tabs__content) {
    padding: 0;
  }

  :deep(.el-tabs__item) {
    height: var(--tab-header-height);
    padding: 0 6px !important;
  }

  :deep(.el-tabs__new-tab) {
    margin: 10px;
  }

  :deep(.el-tabs__nav-next) {
    line-height: var(--tab-header-height);
  }
  :deep(.el-tabs__nav-prev) {
    line-height: var(--tab-header-height);
  }
}
</style>
