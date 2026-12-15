import type { MarkerVo } from '@/api/alova/globals'
import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import {
  createMarkerDraft,
  useMarkerDraftChanges,
} from '@/components/MarkerModifyer/utils/markerDraft'

describe('点位表单草稿', () => {
  it('补齐默认字段，编辑嵌套数据不会修改初始记录', () => {
    const original: MarkerVo = { itemList: [{ itemId: 7, count: 1 }] }
    const form = ref(createMarkerDraft(original))
    const { modifiedFields } = useMarkerDraftChanges(form)
    expect(form.value).toMatchObject({ picture: '', extra: {} })
    expect(modifiedFields.value.size).toBe(0)
    form.value.itemList![0].count = 3
    form.value.extra!.iconOverride = { id: 6 }
    expect(modifiedFields.value).toEqual(new Set(['itemList', 'extra']))
    expect(original).toEqual({ itemList: [{ itemId: 7, count: 1 }] })
  })

  it('连续合并远端修改时保留本地物品，恢复到最新远端值后继续同步', () => {
    const form = ref<MarkerVo>(createMarkerDraft({ id: 9, version: 1, itemList: [{ itemId: 1 }] }))
    const { modifiedFields, applyRemote } = useMarkerDraftChanges(form)
    const local = [{ itemId: 1 }, { itemId: 2 }]
    form.value.itemList = local
    applyRemote({ version: 2, itemList: [{ itemId: 3 }] })
    applyRemote({ version: 3, itemList: [{ itemId: 4 }], markerTitle: '远端标题', updaterId: 7 })
    expect(form.value).toMatchObject({
      version: 3,
      itemList: local,
      markerTitle: '远端标题',
      updaterId: 7,
    })
    expect(modifiedFields.value).toEqual(new Set(['itemList']))

    form.value.itemList = [{ itemId: 4 }]
    expect(modifiedFields.value.size).toBe(0)
    applyRemote({ version: 4, itemList: [{ itemId: 5 }] })
    expect(form.value.itemList).toEqual([{ itemId: 5 }])
    expect(modifiedFields.value.size).toBe(0)
  })

  it('部分远端更新不会清空未返回的字段，合并后的草稿独立于远端对象和基线', () => {
    const form = ref<MarkerVo>(createMarkerDraft({ picture: 'demo.png' }))
    const { modifiedFields, applyRemote } = useMarkerDraftChanges(form)
    const remote = { extra: { iconOverride: { id: 12 } } }
    applyRemote(remote)
    form.value.extra!.iconOverride!.id = 13
    expect(remote.extra.iconOverride.id).toBe(12)
    expect(modifiedFields.value).toEqual(new Set(['extra']))
    applyRemote({ version: 3, extra: { iconOverride: { id: 13 } } })
    expect(form.value.picture).toBe('demo.png')
    expect(modifiedFields.value.size).toBe(0)
  })
})
