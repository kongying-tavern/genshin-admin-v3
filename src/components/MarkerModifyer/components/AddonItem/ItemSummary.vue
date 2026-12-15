<script lang="ts" setup>
import type { MarkerItems } from './useMarkerItems'
import { Plus, Setting } from '@element-plus/icons-vue'
import { ElDropdown } from 'element-plus'
import { useAreaStore } from '@/stores'
import { array2Tree } from '@/utils'
import { useAddonActive } from '../../hooks/useAddonActive'
import ItemTabs from './ItemTabs.vue'

const props = defineProps<{ items: MarkerItems }>()
const areaStore = useAreaStore()
const addonId = defineModel<string>('addonId', { required: true })
const isAddonActived = useAddonActive(addonId, 'itemList')

const areaCodeForAdding = ref<string[]>([])

const areaForAdding = computed(() => {
  if (areaCodeForAdding.value.length < 2) return
  const { 1: code } = areaCodeForAdding.value
  return areaStore.areaCodeMap.get(code)
})

const areaTree = computed(() => {
  const currentAreaCodeSet = new Set(props.items.codes)

  return array2Tree(
    areaStore.areaList.map(area => ({
      label: area.name,
      value: area.code,
      id: area.id,
      disabled: currentAreaCodeSet.has(area.code!),
      pid: area.parentId,
    })),
    {
      childrenKey: 'children',
      getId: area => area.id!,
      getPid: area => area.pid!,
      rootId: -1,
    },
  )
})

const dropdownRef = ref<InstanceType<typeof ElDropdown> | null>(null)

const handleAddArea = () => {
  const code = areaForAdding.value?.code
  if (!code) return
  props.items.addArea(code)
  isAddonActived.value = true
  dropdownRef.value?.handleClose()
}

const cancel = () => {
  dropdownRef.value?.handleClose()
}

const handleVisibleChange = (visible: boolean) => {
  if (visible) return
  areaCodeForAdding.value = []
}
</script>

<template>
  <div class="item-summary w-full flex gap-1">
    <ItemTabs :items v-model:is-addon-actived="isAddonActived" />

    <div class="flex flex-col gap-1">
      <ElDropdown ref="dropdownRef" trigger="click" @visible-change="handleVisibleChange">
        <el-button title="添加地区" :icon="Plus" circle />
        <template #dropdown>
          <div class="min-w-[384px] flex flex-col p-2 gap-2">
            <div class="text-sm font-bold">添加地区</div>
            <el-cascader-panel v-model="areaCodeForAdding" :options="areaTree" />
            <div class="flex items-center justify-end overflow-hidden">
              <div class="flex-1 overflow-hidden whitespace-nowrap text-ellipsis">
                <el-text>{{ areaForAdding ? areaForAdding.name : '请选择地区' }}</el-text>
              </div>
              <el-button type="primary" :disabled="!areaForAdding" @click="() => handleAddArea()">
                确定
              </el-button>
              <el-button @click="cancel"> 取消 </el-button>
            </div>
          </div>
        </template>
      </ElDropdown>

      <div title="配置物品">
        <el-button
          :icon="Setting"
          :type="isAddonActived ? 'primary' : ''"
          circle
          @click="isAddonActived = !isAddonActived"
        />
      </div>
    </div>
  </div>
</template>
