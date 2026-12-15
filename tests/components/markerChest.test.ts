import type { ItemVo } from '@/api/alova/globals'
import { describe, expect, it } from 'vitest'
import {
  getChestPart,
  getChestTypes,
  groupChestItems,
  toggleMarkerItem,
} from '@/components/MarkerModifyer/validators/chest'

const types = getChestTypes([
  { id: 1, name: '获取方式' },
  { id: 0, name: '宝箱品质' },
])
const quality = { id: 10, areaId: 1, typeIdList: [0] }
const anotherQuality = { ...quality, id: 11 }
const way = { id: 20, areaId: 1, typeIdList: [2, 1] }
const anotherWay = { ...way, id: 21 }
const other = { id: 30, areaId: 1 }
const group = (items: ItemVo[]) => groupChestItems(items, types, item => item)

describe('点位的宝箱搭配', () => {
  it('识别全部分类和编号 0，同属两类时优先计入品质', () => {
    const both = { ...quality, typeIdList: [1, 0] }
    expect(getChestPart(both, types)).toBe('quality')
    expect(group([both]).missing).toBe('way')
    expect(getChestPart(way, types)).toBe('way')
    expect(getChestPart(quality, getChestTypes([]))).toBeUndefined()
  })

  it('仅选普通物品时无需搭配，先选任一侧时提示补齐另一侧', () => {
    expect(group([other])).toEqual({
      quality: [],
      way: [],
      other: [other],
      missing: undefined,
      conflict: false,
    })
    expect(group([other, quality]).missing).toBe('way')
    expect(group([way, anotherWay]).missing).toBe('quality')
  })

  it('按条目判断品质冲突，允许多种获取方式并保留数量编辑对象', () => {
    const entry = { item: quality, count: 3 }
    const items = [entry, { item: way, count: 1 }, { item: anotherWay, count: 1 }]
    const result = groupChestItems(items, types, value => value.item)
    expect(result.quality[0]).toBe(entry)
    expect(result.way).toEqual(items.slice(1))
    expect(result.missing).toBeUndefined()
    expect(result.conflict).toBe(false)
    expect(group([quality, anotherQuality, way]).conflict).toBe(true)
  })

  it('原位替换本地区品质，清理旧冲突并保留其他地区和获取方式', () => {
    const remote = { ...quality, id: 12, areaId: 2 }
    const items = [remote, other, quality, way, { ...quality, id: 13 }, anotherWay]
    expect(toggleMarkerItem(items, anotherQuality, types)).toEqual([
      remote,
      other,
      anotherQuality,
      way,
      anotherWay,
    ])
    expect(items[2]).toBe(quality)
  })

  it('按物品编号取消选择，不连带删除另一侧', () => {
    const items = toggleMarkerItem([other, way], quality, types)
    expect(items).toEqual([other, way, quality])
    expect(toggleMarkerItem(items, anotherWay, types)).toEqual([...items, anotherWay])
    expect(toggleMarkerItem(items, { ...quality }, types)).toEqual([other, way])
    expect(toggleMarkerItem(items, way, types)).toEqual([other, quality])
  })
})
