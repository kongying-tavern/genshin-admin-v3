import type { MarkerVo } from '@/api/alova/globals'
import { cloneDeep, isEqual } from 'lodash'
import { computed, shallowRef, type Ref } from 'vue'

/** 新建、恢复、编辑共用同一套表单初值，避免修改原始点位或历史快照。 */
export function createMarkerDraft<T extends MarkerVo>(source: T): T {
  const draft = cloneDeep(source)
  draft.picture ??= ''
  draft.extra ??= {}
  return draft
}

const editableFields: (keyof MarkerVo)[] = [
  'markerTitle',
  'position',
  'itemList',
  'content',
  'picture',
  'videoPath',
  'refreshTime',
  'hiddenFlag',
  'extra',
  'linkageId',
  'markerStamp',
  'markerCreatorId',
  'pictureCreatorId',
]
const remoteFields: (keyof MarkerVo)[] = [...editableFields, 'version', 'updaterId', 'updateTime']

export function useMarkerDraftChanges(form: Ref<MarkerVo>) {
  const baseline = shallowRef(cloneDeep(form.value))
  const modifiedFields = computed(
    () => new Set(editableFields.filter(key => !isEqual(form.value[key], baseline.value[key]))),
  )

  function applyRemote(remote: MarkerVo) {
    // 先固定本次合并要保留的字段。基线只接收远端数据，避免下一次同步覆盖本地修改。
    const modified = modifiedFields.value
    const next = { ...baseline.value }
    const incoming = createMarkerDraft(remote)
    for (const key of remoteFields) {
      if (remote[key] === undefined) continue
      Object.assign(next, { [key]: incoming[key] })
      if (!modified.has(key) && !isEqual(form.value[key], incoming[key])) {
        Object.assign(form.value, { [key]: cloneDeep(incoming[key]) })
      }
    }
    baseline.value = next
  }

  return { modifiedFields, applyRemote }
}
