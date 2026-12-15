<script lang="ts" setup>
import type { AreaVo, ItemVo } from '@/api/alova/globals'
import { Search } from '@element-plus/icons-vue'
import { ElScrollbar } from 'element-plus'
import { AppAreaCodeSelecter } from '@/components'
import { useAreaStore, useIconStore, useItemStore, useItemTypeStore } from '@/stores'
import ItemPreviewButton from './ItemPreviewButton.vue'
import ItemSelectButton from './ItemSelectButton.vue'
import TypeSelectButton from './TypeSelectButton.vue'

const props = withDefaults(
  defineProps<{
    modelValue: ItemVo[]
    areaCode?: string
    title?: string
    totalDirection?: 'row' | 'column'
    height?: string
    width?: string
    showTotal?: boolean
    showAreaSelector?: boolean
    isAreaDisabled?: (area: AreaVo) => boolean
    /** 用一个分类入口展示多个类型，由 group 插槽排列候选项。 */
    typeGroup?: { name: string; ids: number[] }
    toggleSelection?: (selection: ItemVo[], item: ItemVo) => ItemVo[]
  }>(),
  {
    showTotal: true,
    showAreaSelector: true,
    totalDirection: 'row',
  },
)

const emits = defineEmits<{
  'update:modelValue': [ItemVo[]]
  'update:areaCode': [string]
}>()

const areaStore = useAreaStore()
const itemStore = useItemStore()
const itemTypeStore = useItemTypeStore()

// ==================== 地区信息 ====================
/** 当没有传入外部地区代码时使用内置缓存 */
const internalAreaCode = ref('')

const modelAreaCode = computed({
  get: () => props.areaCode ?? internalAreaCode.value,
  set: code => {
    if (props.areaCode === undefined) {
      internalAreaCode.value = code
      return
    }
    emits('update:areaCode', code)
  },
})

const areaId = computed(() => areaStore.areaCodeMap.get(modelAreaCode.value)?.id)

// ==================== 图标信息 ====================
const iconStore = useIconStore()

// ==================== 关键词 ====================
const queryText = ref('')
const previousSearch = ref('')

// ==================== 物品类型 ====================

const groupId = computed(() => props.typeGroup?.ids[0])

// 将 typeId 为 -1 的类型表示为全部搜索结果
const itemTypeList = computed(() => {
  const group = props.typeGroup
  const result = itemTypeStore.itemTypeList.filter(
    ({ isFinal, id }) => isFinal && !group?.ids.includes(id!),
  )
  if (group && groupId.value !== undefined) {
    const first = itemTypeStore.itemTypeIdMap.get(groupId.value)
    result.unshift({ ...first, id: groupId.value, name: group.name })
  }
  if (!queryText.value.trim()) return result
  return [{ id: -1, name: '搜索结果' }, ...result]
})

const selectedTypeId = ref<number>()
const isGroup = computed(
  () => groupId.value !== undefined && selectedTypeId.value === groupId.value,
)

// 进入已有物品的地区时优先展示对应分类，之后由用户切换。
watch(
  [areaId, groupId],
  () => {
    const group = props.typeGroup
    if (!group || queryText.value.trim()) return
    const hasGroupItem = props.modelValue.some(item =>
      item.typeIdList?.some(id => group.ids.includes(id)),
    )
    const firstType = props.modelValue[0]?.typeIdList?.find(id =>
      itemTypeList.value.some(type => type.id === id),
    )
    selectedTypeId.value = hasGroupItem ? groupId.value : (firstType ?? groupId.value)
  },
  { immediate: true },
)

const search = (text: string) => {
  queryText.value = text
  previousSearch.value = ''
  selectedTypeId.value = itemTypeList.value[0]?.id
}

const typeScrollbar = useTemplateRef('typeScrollbar')
const showGroup = () => {
  if (groupId.value === undefined) return
  if (queryText.value.trim()) previousSearch.value = queryText.value
  queryText.value = ''
  selectedTypeId.value = groupId.value
  typeScrollbar.value?.setScrollTop(0)
}

const selectType = (id?: number) => {
  if (id === groupId.value) showGroup()
  else selectedTypeId.value = id
}

defineExpose({ showGroup })

// ==================== 物品信息 ====================
const itemList = computed(() => {
  const queryTypeId = selectedTypeId.value
  const queryKeyword = queryText.value.trim()
  const queryAreaId = areaId.value
  if (queryTypeId === undefined) return []
  const ids = isGroup.value ? props.typeGroup?.ids : undefined
  return itemStore.itemList.filter(({ name = '', areaId, typeIdList = [] }) => {
    if (areaId !== queryAreaId || (queryKeyword && !name.includes(queryKeyword))) return false
    if (ids) return typeIdList.some(id => ids.includes(id))
    return queryTypeId === -1 || typeIdList.includes(queryTypeId)
  })
})

// ==================== 已选物品 ====================
const selectionsMap = computed(() =>
  props.modelValue.reduce((seed, item) => {
    return seed.set(item.id!, item)
  }, new Map<number, ItemVo>()),
)

const selectionItems = computed({
  get: () => props.modelValue,
  set: items => emits('update:modelValue', items),
})

const groupCount = computed(
  () =>
    selectionItems.value.filter(item =>
      item.typeIdList?.some(id => props.typeGroup?.ids.includes(id)),
    ).length,
)

const groupedItems = computed(() =>
  selectionItems.value.reduce(
    (seed, item) => {
      item.typeIdList?.forEach(typeId => {
        if (!seed[typeId]) seed[typeId] = []
        seed[typeId].push(item)
      })
      return seed
    },
    {} as { [typeId: string]: ItemVo[] },
  ),
)

const toggleItem = (item: ItemVo) => {
  if (props.toggleSelection) {
    selectionItems.value = props.toggleSelection(selectionItems.value, item)
    return
  }
  const map = new Map(selectionsMap.value)
  if (map.has(item.id!)) map.delete(item.id!)
  else map.set(item.id!, item)
  selectionItems.value = [...map].map(([_, item]) => item)
}

const scrollbarRef = ref<InstanceType<typeof ElScrollbar> | null>(null)
watch(
  () => itemList.value,
  () => scrollbarRef.value?.setScrollTop(0),
)
</script>

<template>
  <div
    class="item-selector flex overflow-hidden"
    v-bind="$attrs"
    :style="{
      '--selecter-height': props.height,
    }"
  >
    <div
      class="grid grid-cols-[100px_auto] grid-rows-[auto_1fr] gap-y-2"
      :class="[showTotal ? 'w-80 pr-2' : 'w-full']"
    >
      <div class="flex flex-col gap-2 col-span-2">
        <AppAreaCodeSelecter
          v-if="showAreaSelector"
          v-model="modelAreaCode"
          :is-area-disabled="isAreaDisabled"
        />

        <el-input
          :model-value="queryText"
          placeholder="搜索物品名称"
          clearable
          @update:model-value="search"
        >
          <template #prefix>
            <el-icon :size="16">
              <Search />
            </el-icon>
          </template>
          <template v-if="previousSearch" #append>
            <el-button @click="search(previousSearch)">返回搜索</el-button>
          </template>
        </el-input>
      </div>

      <div class="w-full h-full overflow-hidden">
        <ElScrollbar ref="typeScrollbar" class="pr-1">
          <TypeSelectButton
            v-for="itemType in itemTypeList"
            :key="itemType.id"
            :item-type="itemType"
            :actived="itemType.id === selectedTypeId"
            :src="iconStore.iconTextureUrl"
            :mapping="iconStore.iconCoordMap.get(itemType.iconId ?? -1)"
            :nums="itemType.id === groupId ? groupCount : groupedItems[itemType.id!]?.length"
            @click="selectType(itemType.id)"
          >
            <template v-if="itemType.id === -1" #icon>
              <el-icon :size="28" class="p-1">
                <Search />
              </el-icon>
            </template>
          </TypeSelectButton>
        </ElScrollbar>
      </div>

      <div
        class="w-full h-full flex flex-col overflow-hidden pl-1 border-l-[1px] border-dashed border-[var(--el-border-color)]"
      >
        <div v-if="!modelAreaCode" class="w-full h-full grid place-items-center">请选择地区</div>
        <ElScrollbar v-else ref="scrollbarRef">
          <slot
            v-if="isGroup"
            name="group"
            :items="itemList"
            :toggle="toggleItem"
            :selected="selectionsMap"
          />
          <div v-else class="grid grid-cols-2 gap-1">
            <ItemSelectButton
              v-for="item in itemList"
              :key="item.id"
              :item="item"
              :actived="selectionsMap.has(item.id!)"
              :src="iconStore.iconTextureUrl"
              :mapping="iconStore.iconCoordMap.get(item.iconId ?? -1)"
              @click="() => toggleItem(item)"
            />
          </div>
        </ElScrollbar>
      </div>
    </div>

    <div
      v-if="showTotal"
      class="w-52 flex flex-col pl-2 justify-between gap-2 border-l-[1px] border-dashed border-[var(--el-border-color)]"
    >
      <div class="flex justify-between px-1">
        <el-text v-if="title" size="small">
          {{ title }}
        </el-text>
        <el-text type="info" size="small"> 已选 {{ selectionItems.length }} 个物品 </el-text>
      </div>

      <div class="flex-1 overflow-hidden">
        <ElScrollbar>
          <details
            v-for="(items, key) in groupedItems"
            :key="key"
            open
            class="mb-1 overflow-hidden border border-[var(--el-border-color)] rounded"
          >
            <summary class="p-1 px-2 text-xs select-none bg-[var(--el-color-primary-light-8)]">
              {{
                `${itemTypeStore.itemTypeIdMap.get(Number(key))?.name ?? 'unknown'} (${items.length})`
              }}
            </summary>
            <div class="flex flex-wrap gap-1 p-1">
              <ItemPreviewButton
                v-for="item in items"
                :key="item.id"
                :item="item"
                :src="iconStore.iconTextureUrl"
                :mapping="iconStore.iconCoordMap.get(item.iconId ?? -1)"
                @click="() => toggleItem(item)"
              />
            </div>
          </details>
        </ElScrollbar>
      </div>

      <slot name="append" />
    </div>
  </div>
</template>

<style scoped>
.item-selector {
  height: var(--selecter-height, 500px);
}
</style>
