import type { ItemTypeVo, ItemVo } from '@/api/alova/globals'

export type ChestPart = 'quality' | 'way'

export const getChestTypes = (types: ItemTypeVo[]) => ({
  quality: types.find(type => type.name === '宝箱品质'),
  way: types.find(type => type.name === '获取方式'),
})

export type ChestTypes = ReturnType<typeof getChestTypes>

export const getChestPart = (item: ItemVo, types: ChestTypes): ChestPart | undefined => {
  const { quality, way } = types
  // 同时属于两类的物品只计入品质，不能给自身补齐获取方式。
  if (quality?.id !== undefined && item.typeIdList?.includes(quality.id)) return 'quality'
  if (way?.id !== undefined && item.typeIdList?.includes(way.id)) return 'way'
}

/** 仅在同一地区内检查搭配，保留原始条目供表单编辑数量。 */
export const groupChestItems = <T>(items: T[], types: ChestTypes, getItem: (item: T) => ItemVo) => {
  const groups = { quality: [] as T[], way: [] as T[], other: [] as T[] }
  for (const item of items) {
    const part = getChestPart(getItem(item), types)
    groups[part ?? 'other'].push(item)
  }

  const { quality, way } = groups
  let missing: ChestPart | undefined
  if (quality.length && !way.length) missing = 'way'
  if (way.length && !quality.length) missing = 'quality'
  return { ...groups, missing, conflict: quality.length > 1 }
}

export const toggleMarkerItem = (items: ItemVo[], item: ItemVo, types: ChestTypes): ItemVo[] => {
  if (items.some(selected => selected.id === item.id))
    return items.filter(selected => selected.id !== item.id)

  if (getChestPart(item, types) !== 'quality') return [...items, item]

  // 旧数据可能有多个品质，替换时只在第一个品质的位置保留新选择。
  const isAreaQuality = (current: ItemVo) =>
    current.areaId === item.areaId && getChestPart(current, types) === 'quality'
  const index = items.findIndex(isAreaQuality)
  if (index < 0) return [...items, item]
  const selected = items.filter(current => !isAreaQuality(current))
  selected.splice(index, 0, item)
  return selected
}
