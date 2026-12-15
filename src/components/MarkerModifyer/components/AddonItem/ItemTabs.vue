<script setup lang="ts">
import type { MarkerItems } from './useMarkerItems'
import type { ChestPart } from '../../validators/chest'
import { Plus, Right } from '@element-plus/icons-vue'
import { useFormItem } from 'element-plus'
import { useAreaStore } from '@/stores'
import { AddonTeleporter } from '..'
import ItemDetail from './ItemDetail.vue'
import ItemSubSummary from './ItemSubSummary.vue'

const props = defineProps<{ items: MarkerItems }>()
const areaStore = useAreaStore()
const isAddonActived = defineModel<boolean>('isAddonActived', { required: true })
const { formItem } = useFormItem()
const isError = computed(() => formItem?.validateState === 'error')

const parts = ['quality', 'way'] as const
const detail = useTemplateRef('detail')
const complete = async (part: ChestPart) => {
  isAddonActived.value = true
  await nextTick()
  await detail.value?.showChest(part)
}

// 允许暂时只选一侧，编辑时由缺项入口引导，提交时才显示校验错误。
watch(
  () => props.items.groups,
  () => formItem?.clearValidate(),
)
</script>

<template>
  <div class="item-summary-tabs">
    <button
      type="button"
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
    </button>

    <el-tabs
      v-else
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
        v-for="{ area, items: rows, chest } in items.groups"
        :key="area.id"
        :label="area.name"
        :name="area.code"
      >
        <template #label>
          <div class="h-full text-xs flex items-center gap-1">
            <div class="max-w-20 min-w-14 flex flex-col overflow-hidden">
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
            <span v-if="chest.conflict || chest.missing" class="pending">
              {{ chest.conflict ? '冲突' : '待补' }}
            </span>
          </div>
        </template>

        <div
          v-if="items.canUndo && area.code === items.areaCode"
          class="flex items-center justify-between px-2 text-xs"
        >
          已移除宝箱组合
          <el-button link type="primary" @click="items.undoRemove">撤销</el-button>
        </div>
        <div v-if="!rows.length" class="h-[70px]">
          <div class="text-center px-2">当前地区没有物品</div>
          <div class="w-full flex items-center justify-center gap-2">
            <el-button
              text
              type="danger"
              style="padding: 4px 8px"
              @click="items.removeEmptyArea(area.code!)"
            >
              删除地区
            </el-button>
            <div class="text-[var(--el-text-color-secondary)]">或</div>
            <el-button text type="primary" style="padding: 4px 8px" @click="isAddonActived = true">
              添加物品
            </el-button>
          </div>
        </div>
        <el-scrollbar v-else max-height="196px" class="min-h-[70px]">
          <div v-if="chest.quality.length || chest.way.length" class="chest-summary">
            <div class="flex items-center gap-2 h-6 px-1">
              <strong class="text-xs">宝箱</strong>
              <span v-if="chest.conflict" class="text-xs text-[var(--el-color-warning)]"
                >仅可保留一种品质</span
              >
              <span v-else-if="!chest.missing" class="text-xs text-[var(--el-color-success)]"
                >已配齐</span
              >
              <el-button class="ml-auto" size="small" link type="danger" @click="items.removeChest">
                移除整组
              </el-button>
            </div>
            <div v-for="part in parts" :key="part" :class="{ methods: part === 'way' }">
              <button
                v-if="chest.missing === part"
                type="button"
                class="complete"
                @click="complete(part)"
              >
                <el-icon><Plus /></el-icon>补充{{ part === 'quality' ? '宝箱品质' : '获取方式' }}
                <el-icon class="ml-auto"><Right /></el-icon>
              </button>
              <ItemSubSummary
                v-for="{ item, link } in chest[part]"
                :key="item.id"
                :part="part === 'quality' ? '品质' : '方式'"
                :data="item"
                :count="link.count"
                @update:count="count => items.setCount(item.id!, count)"
                @delete="items.removeItem(item)"
              />
            </div>
          </div>
          <ItemSubSummary
            v-for="{ item, link } in chest.other"
            :key="item.id"
            :data="item"
            :count="link.count"
            @update:count="count => items.setCount(item.id!, count)"
            @delete="items.removeItem(item)"
          />
        </el-scrollbar>
      </el-tab-pane>
    </el-tabs>
    <AddonTeleporter :active="isAddonActived">
      <ItemDetail ref="detail" :items />
    </AddonTeleporter>
  </div>
</template>

<style scoped>
.chest-summary {
  margin: 4px;
  padding: 4px;
  background: var(--el-fill-color-lighter);
  border-radius: 4px;
}
.methods {
  margin: 2px 0 0 14px;
  padding-left: 5px;
  border-left: 1px solid var(--el-border-color);
}
.pending,
.complete {
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning-dark-2);
  border-radius: 4px;
  font-size: 12px;
}
.pending {
  padding: 2px 4px;
  line-height: 16px;
}
.complete {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  padding: 4px 8px;
  line-height: 20px;
  border: 1px dashed var(--el-color-warning);
  &:hover {
    border-style: solid;
    background: var(--el-color-warning-light-8);
  }
}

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
