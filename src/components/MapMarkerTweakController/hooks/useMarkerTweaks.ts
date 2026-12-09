import type { TweakControlInfo } from '.'
import type { MarkerVo, TweakConfigMetaVo, TweakConfigVo } from '@/api/alova/globals'
import { ElMessage } from 'element-plus'
import { cloneDeep } from 'lodash'
import { useAccessStore, useMarkerStore } from '@/stores'
import { messageFrom } from '@/utils'

export interface TweakHookOptions {
  markerList: Ref<MarkerVo[]>
  tweakList: Ref<TweakControlInfo[]>
  tweakData: Ref<Map<string, TweakConfigMetaVo>>
  getGeneration: () => number | undefined
}

export const useMarkerTweaks = (options: TweakHookOptions) => {
  const { markerList, tweakList, tweakData, getGeneration } = options
  const markerStore = useMarkerStore()
  const accessStore = useAccessStore()
  const pending = ref<number>()
  const loading = computed(() => pending.value !== undefined && pending.value === getGeneration())
  const isDisabled = computed(
    () =>
      !markerList.value.length
      || !tweakList.value.length
      || tweakList.value.some(({ id, modifier }) => {
        const meta = tweakData.value.get(id)
        return !meta || modifier.validate(meta) !== undefined
      }),
  )
  const isCurrent = (generation: number) =>
    getGeneration() === generation && accessStore.get('MARKER_BATCH_EDIT')

  const submit = async () => {
    const generation = getGeneration()
    if (generation === undefined || loading.value || !isCurrent(generation) || isDisabled.value)
      return
    pending.value = generation

    try {
      const markerIds = markerList.value.map(marker => marker.id!)
      const tweaks = tweakList.value.map(({ id, prop, modifier }): TweakConfigVo => ({
        prop,
        type: modifier.options.type,
        meta: cloneDeep(tweakData.value.get(id)!),
      }))

      await markerStore.tweakMarkers([{ markerIds, tweaks }])
      if (isCurrent(generation)) ElMessage.success({ message: '批量编辑成功' })
    } catch (error) {
      if (isCurrent(generation)) {
        ElMessage.error({ message: `批量编辑失败，原因为：${messageFrom(error)}` })
      }
    } finally {
      if (pending.value === generation) pending.value = undefined
    }
  }

  return { isDisabled, submit, loading }
}
