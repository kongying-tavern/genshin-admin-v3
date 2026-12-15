<script setup lang="ts">
import type { ItemVo } from '@/api/alova/globals'
import { Delete } from '@element-plus/icons-vue'
import { AppIconTagRenderer } from '@/components'
import { useIconStore, useItemTypeStore } from '@/stores'
import { vCopyCleanText } from '@/utils'

const props = defineProps<{
  data: ItemVo
  part?: string
}>()

defineEmits<{
  delete: []
}>()

const iconStore = useIconStore()
const itemTypeStore = useItemTypeStore()

const count = defineModel<number>('count', {
  required: false,
  default: 0,
})

const typeNames = computed(
  () =>
    props.data.typeIdList?.map(id => itemTypeStore.itemTypeIdMap.get(id)?.name ?? `(id:${id})`)
    ?? [],
)
</script>

<template>
  <div
    v-copy-clean-text
    class="item-sub-summary flex items-center pr-1 text-xs hover:bg-[var(--el-color-primary-light-9)]"
  >
    <div class="w-8 h-8 p-0.5">
      <AppIconTagRenderer
        :src="iconStore.iconTextureUrl"
        :mapping="iconStore.iconCoordMap.get(data.iconId ?? -1)"
        class="w-full h-full"
      />
    </div>

    <span v-if="part" class="flex-shrink-0 mr-1 text-[var(--el-text-color-secondary)]">{{
      part
    }}</span>
    <div v-else-if="!typeNames.length" class="flex-shrink-0">未分类</div>

    <div v-else class="flex-shrink-0 flex items-center gap-0.5">
      <div
        class="h-5 leading-5 px-1 rounded-sm flex items-center bg-[var(--el-color-warning-light-9)] text-[var(--el-color-warning)] text-xs"
        :title="typeNames[0]"
      >
        {{ typeNames[0].slice(-2) }}
      </div>
      <el-tooltip v-if="typeNames.length > 1" :content="typeNames.slice(1).join('、')">
        <span
          class="h-5 leading-5 px-1 rounded-sm bg-[var(--el-color-warning-light-9)] text-[var(--el-color-warning)]"
        >
          +{{ typeNames.length - 1 }}
        </span>
      </el-tooltip>
    </div>

    <div class="flex-1 px-0.5 whitespace-nowrap overflow-hidden text-ellipsis" :title="data.name">
      {{ data.name }}
    </div>

    <input
      type="number"
      min="0"
      step="any"
      :value="Number.isFinite(count) ? count : ''"
      @input="count = ($event.target as HTMLInputElement).valueAsNumber"
      required
      class="number-input flex-shrink-0 rounded-sm flex pl-0.5 w-10 h-6 outline-none border border-[var(--el-border-color)] bg-[var(--el-bg-color)] hover:border-[var(--el-text-color-disabled)] focus:border-[var(--el-color-primary)] invalid:border-[var(--el-color-danger)] invalid:hover:border-[var(--el-color-danger)] invalid:focus:border-[var(--el-color-danger)]"
      :aria-label="data.name + '数量'"
    />

    <button
      type="button"
      :aria-label="'移除' + data.name"
      class="flex-shrink-0 w-6 h-6 grid place-items-center ml-0.5 hover:bg-[var(--el-color-danger-light-7)] active:bg-[var(--el-color-danger-light-9)] rounded cursor-pointer"
      @click="() => $emit('delete')"
    >
      <el-icon color="var(--el-color-danger)">
        <Delete />
      </el-icon>
    </button>
  </div>
</template>

<style scoped>
.number-input {
  appearance: textfield;
  &::-webkit-inner-spin-button {
    appearance: none;
  }
}
</style>
