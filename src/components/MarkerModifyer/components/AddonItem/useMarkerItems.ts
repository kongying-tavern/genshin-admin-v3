import type { Ref } from 'vue'
import type {
  AreaVo,
  IconOverride,
  ItemTypeVo,
  ItemVo,
  MarkerItemLinkVo,
  MarkerVo,
} from '@/api/alova/globals'
import { getChestPart, getChestTypes, groupChestItems } from '../../validators/chest'

interface AreaData {
  areaIdMap: ReadonlyMap<number, AreaVo>
  areaCodeMap: ReadonlyMap<string, AreaVo>
}

export interface SelectedItem {
  item: ItemVo
  link: MarkerItemLinkVo
}

interface AreaGroup {
  area: AreaVo
  items: SelectedItem[]
}

const newLink = (item: ItemVo, count = 1): MarkerItemLinkVo => ({
  itemId: item.id,
  iconId: item.iconId,
  count,
})

/** 表单只保存物品关联。空标签没有对应的关联，单独记住其位置。 */
export const useMarkerItems = (
  form: Ref<MarkerVo>,
  areas: AreaData,
  catalog: { itemList: ItemVo[]; itemIdMap: ReadonlyMap<number, ItemVo> },
  types: { itemTypeList: ItemTypeVo[] },
) => {
  const emptyTabs = ref<{ code: string; index: number }[]>([])
  const selectedCode = ref('')

  const chestTypes = computed(() => getChestTypes(types.itemTypeList))
  const groups = computed(() => {
    const byCode = new Map<string, AreaGroup>()
    for (const link of form.value.itemList ?? []) {
      if (link.itemId === undefined) continue
      const item = catalog.itemIdMap.get(link.itemId)
      if (item?.areaId === undefined) continue
      const area = areas.areaIdMap.get(item.areaId)
      if (!area?.code) continue
      if (!byCode.has(area.code)) byCode.set(area.code, { area, items: [] })
      byCode.get(area.code)!.items.push({ item, link })
    }

    const result = [...byCode.values()]
    for (const { code, index } of emptyTabs.value) {
      const area = areas.areaCodeMap.get(code)
      if (area && !byCode.has(code)) result.splice(index, 0, { area, items: [] })
    }
    return result.map(group => ({
      ...group,
      chest: groupChestItems(group.items, chestTypes.value, row => row.item),
    }))
  })

  const hasUnresolved = computed(
    () =>
      (form.value.itemList?.length ?? 0)
      !== groups.value.reduce((sum, group) => sum + group.items.length, 0),
  )
  const issue = computed(() => {
    const list = form.value.itemList
    if (!list?.length) return { message: '至少需要选择一项物品' }
    if (hasUnresolved.value) return { message: '部分物品或地区不可用，请更新数据后重试' }
    if (chestTypes.value.quality?.id === undefined || chestTypes.value.way?.id === undefined)
      return { message: '缺少宝箱品质或获取方式分类，请更新数据后重试' }
    for (const { area, items, chest } of groups.value) {
      const code = area.code
      if (items.some(({ link: { count = 0 } }) => !Number.isFinite(count) || count < 0))
        return { code, message: '物品数量必须是有效的非负数' }
      if (chest.conflict) return { code, message: `【${area.name}】最多只能选择一个宝箱品质` }
      if (chest.missing) {
        const required = chest.missing === 'quality' ? '一个宝箱品质' : '至少一种获取方式'
        return { code, message: `请为【${area.name}】选择${required}` }
      }
    }
  })

  // 数量或同地区物品变化时，不触发地区附加信息的清理。
  const codes = computed<string[]>(previous => {
    const next = groups.value.map(({ area }) => area.code!)
    return previous?.length === next.length && next.every((code, i) => code === previous[i])
      ? previous
      : next
  })
  const active = computed(
    () => groups.value.find(({ area }) => area.code === selectedCode.value) ?? groups.value[0],
  )
  const areaCode = computed(() => active.value?.area.code ?? '')
  const selection = computed(() => active.value?.items.map(({ item }) => item) ?? [])

  const activate = (code: string) => {
    selectedCode.value = code
  }

  const addArea = (code: string) => {
    if (!areas.areaCodeMap.has(code) || codes.value.includes(code)) return
    emptyTabs.value.push({ code, index: groups.value.length })
    activate(code)
  }

  const removeEmptyArea = (code: string) => {
    const index = codes.value.indexOf(code)
    if (index < 0 || groups.value[index].items.length) return
    if (areaCode.value === code) activate(codes.value[index - 1] ?? codes.value[index + 1] ?? '')
    emptyTabs.value = emptyTabs.value.flatMap(tab =>
      tab.code === code ? [] : [{ ...tab, index: tab.index > index ? tab.index - 1 : tab.index }],
    )
  }

  const replaceActive = (code: string, links: MarkerItemLinkVo[]) => {
    const index = codes.value.indexOf(areaCode.value)
    if (index < 0) return
    const current = groups.value
    const tabs = current.map(({ area, items }) => ({
      code: area.code!,
      links: items.map(({ link }) => link),
    }))
    tabs[index] = { code, links }
    emptyTabs.value = tabs.flatMap((tab, i) =>
      tab.links.length ? [] : [{ code: tab.code, index: i }],
    )
    // 资源尚未加载时，不因编辑其他地区而丢失暂时无法展示的关联。
    const known = new Set(current.flatMap(({ items }) => items.map(({ link }) => link)))
    const unresolved = form.value.itemList?.filter(link => !known.has(link)) ?? []
    form.value.itemList = [...tabs.flatMap(tab => tab.links), ...unresolved]
    activate(code)
  }

  const changeArea = (code: string) => {
    if (!active.value) return addArea(code)
    const area = areas.areaCodeMap.get(code)
    if (!area || codes.value.includes(code)) return
    const candidates = Map.groupBy(
      catalog.itemList.filter(item => item.areaId === area.id),
      item => item.name,
    )
    const links = active.value.items.flatMap(({ item, link }) =>
      (candidates.get(item.name) ?? []).map(match => newLink(match, link.count)),
    )
    replaceActive(code, links)
  }

  const select = (items: ItemVo[]) => {
    if (!active.value) return
    const qualityCount = active.value.chest.quality[0]?.link.count
    const existing = new Map(active.value.items.map(({ link }) => [link.itemId, link]))
    replaceActive(
      areaCode.value,
      items.map(item => {
        const count = getChestPart(item, chestTypes.value) === 'quality' ? qualityCount : undefined
        return existing.get(item.id) ?? newLink(item, count)
      }),
    )
  }

  const removeItem = (item: ItemVo) =>
    select(selection.value.filter(selected => selected.id !== item.id))

  // 只允许撤销紧邻的移除操作，外部回填或继续编辑物品后失效。
  const removal = shallowRef<{
    code: string
    before: MarkerItemLinkVo[]
    after: MarkerItemLinkVo[]
    iconOverride?: IconOverride
  }>()
  const canUndo = computed(
    () => removal.value?.code === areaCode.value && removal.value.after === form.value.itemList,
  )
  const removeChest = () => {
    const before = form.value.itemList
    if (!before || !active.value) return
    const iconOverride = form.value.extra?.iconOverride
    select(active.value.chest.other.map(row => row.item))
    removal.value = { code: areaCode.value, before, after: form.value.itemList!, iconOverride }
  }
  const undoRemove = () => {
    if (!canUndo.value || !removal.value) return
    form.value.itemList = removal.value.before
    if (form.value.extra?.iconOverride === null && removal.value.iconOverride)
      form.value.extra.iconOverride = removal.value.iconOverride
    emptyTabs.value = emptyTabs.value.filter(tab => tab.code !== areaCode.value)
    removal.value = undefined
  }

  const setCount = (id: number, count: number) => {
    form.value.itemList = form.value.itemList?.map(link =>
      link.itemId === id ? { ...link, count } : link,
    )
  }

  return reactive({
    groups,
    chestTypes,
    issue,
    hasUnresolved,
    codes,
    areaCode,
    selection,
    activate,
    addArea,
    removeEmptyArea,
    changeArea,
    select,
    setCount,
    removeItem,
    removeChest,
    canUndo,
    undoRemove,
  })
}

export type MarkerItems = ReturnType<typeof useMarkerItems>
