import type { AreaVo, ItemVo, MarkerVo } from '@/api/alova/globals'
import { describe, expect, it, vi } from 'vitest'
import { ref, watch } from 'vue'
import { useMarkerItems } from '@/components/MarkerModifyer/components/AddonItem/useMarkerItems'

const areas: AreaVo[] = [
  { id: 1, code: 'a' },
  { id: 2, code: 'b' },
  { id: 3, code: 'c' },
]
const [flower, fruit, other, target]: ItemVo[] = [
  { id: 1, areaId: 1, name: '甜甜花' },
  { id: 2, areaId: 1, name: '苹果' },
  { id: 3, areaId: 2, name: '薄荷' },
  { id: 4, areaId: 3, name: '甜甜花', iconId: 44 },
]

function setup() {
  const form = ref<MarkerVo>({
    itemList: [
      { itemId: 1, count: 3 },
      { itemId: 3, count: 1 },
    ],
  })
  const data = {
    areaIdMap: new Map(areas.map(area => [area.id!, area])),
    areaCodeMap: new Map(areas.map(area => [area.code!, area])),
    itemList: [flower, fruit, other, target],
    itemIdMap: new Map([flower, fruit, other, target].map(item => [item.id!, item])),
  }
  const changed = vi.fn()
  watch(() => form.value.itemList, changed, { deep: true, flush: 'sync' })
  const items = useMarkerItems(form, data, data)
  return { form, items, changed }
}

describe('点位物品草稿', () => {
  it('只从表单派生各地区物品，切换标签和外部回填不会引起反向写入', () => {
    const { form, items, changed } = setup()
    expect(items.codes).toEqual(['a', 'b'])
    items.activate('b')
    expect(items.selection).toEqual([other])
    expect(changed).not.toHaveBeenCalled()
    form.value.itemList = [{ itemId: 4, count: 4 }]
    expect(items.areaCode).toBe('c')
    expect(items.selection).toEqual([target])
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('每次操作只更新一次，数量编辑和同地区选物品不触发地区配置变更', () => {
    const { form, items, changed } = setup()
    const codes = items.codes
    const areasChanged = vi.fn()
    watch(() => items.codes, areasChanged, { flush: 'sync' })
    items.setCount(1, 0)
    items.select([flower, fruit])
    expect(form.value.itemList).toMatchObject([
      { itemId: 1, count: 0 },
      { itemId: 2, count: 1 },
      { itemId: 3, count: 1 },
    ])
    expect(changed).toHaveBeenCalledTimes(2)
    expect(items.codes).toBe(codes)
    expect(areasChanged).not.toHaveBeenCalled()
  })

  it('地区置换按同名继承数量与新图标，保留其他地区，拒绝重复地区', () => {
    const { form, items } = setup()
    items.select([flower, fruit])
    items.changeArea('b')
    expect(items.codes).toEqual(['a', 'b'])
    items.changeArea('c')
    expect(items.codes).toEqual(['c', 'b'])
    expect(items.areaCode).toBe('c')
    expect(form.value.itemList).toEqual([
      { itemId: 4, iconId: 44, count: 3 },
      { itemId: 3, count: 1 },
    ])
  })

  it('空地区只占标签位置，可以删除、重选或从空表单开始添加', () => {
    const { form, items, changed } = setup()
    items.addArea('c')
    expect(changed).not.toHaveBeenCalled()
    items.activate('a')
    items.select([])
    expect(items.codes).toEqual(['a', 'b', 'c'])
    items.select([fruit])
    expect(items.codes).toEqual(['a', 'b', 'c'])
    items.select([])
    items.removeEmptyArea('a')
    expect(items.codes).toEqual(['b', 'c'])
    expect(items.areaCode).toBe('b')
    items.removeEmptyArea('c')
    form.value.itemList = []
    items.changeArea('b')
    items.select([other])
    expect(items.codes).toEqual(['b'])
    expect(form.value.itemList).toMatchObject([{ itemId: 3, count: 1 }])
  })

  it('保留暂未加载的关联', () => {
    const { form, items } = setup()
    form.value.itemList!.push({ itemId: 99, count: 5 })
    items.select([fruit])
    expect(form.value.itemList).toContainEqual({ itemId: 99, count: 5 })
  })
})
