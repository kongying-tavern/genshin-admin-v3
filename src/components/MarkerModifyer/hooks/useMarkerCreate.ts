import type { Ref, ShallowRef } from 'vue'
import type { MarkerForm } from '../components'
import type { MarkerVo } from '@/api/alova/globals'
import type { MarkerCommand } from '@/stores/mapEntitySync/model'
import { ElMessage } from 'element-plus'
import { cloneDeep, omit } from 'lodash'
import { useMarkerStore, useUserStore } from '@/stores'
import { MarkerCreateUnconfirmed } from '@/stores/mapEntitySync/markerCommands'
import { usePictureUpload } from './usePictureUpload'

export const useMarkerCreate = (
  markerData: Ref<MarkerVo>,
  editorRef: ShallowRef<InstanceType<typeof MarkerForm> | null>,
  restored?: MarkerCommand,
) => {
  const userStore = useUserStore()
  const markerStore = useMarkerStore()
  const userId = userStore.info?.id
  const { tryUploadPicture } = usePictureUpload()
  const success = createEventHook<void>()
  const pending = createEventHook<string>()
  const failure = createEventHook<Error>()
  const loading = ref(false)
  const finished = ref(false)

  const submit = async () => {
    // DOM 禁用按钮前也要阻止双击，关闭动画期间保持锁定。
    if (loading.value || finished.value) return
    loading.value = true
    try {
      await editorRef.value?.validate()
      const form: MarkerVo = cloneDeep(omit(markerData.value, ['updateTime', 'createTime']))
      form.pictureCreatorId = form.picture ? userStore.info?.id : undefined
      await tryUploadPicture(form)
      if (!userId || userStore.info?.id !== userId)
        throw new Error('登录账号已更换，请重新打开表单')
      const { id } = await markerStore.createMarker(form, restored)
      finished.value = true
      ElMessage.success(`点位 ${id} 已创建，详情同步中`)
      success.trigger()
    } catch (cause) {
      if (cause instanceof MarkerCreateUnconfirmed) {
        finished.value = true
        ElMessage.warning({
          message: cause.message,
          duration: 6000,
          grouping: true,
          showClose: true,
        })
        pending.trigger(cause.mutationId)
        return
      }
      const error = cause instanceof Error ? cause : new Error(String(cause))
      ElMessage.error(`新增点位失败，${error.message}`)
      failure.trigger(error)
    } finally {
      loading.value = false
    }
  }
  return {
    loading,
    finished,
    submit,
    onSuccess: success.on,
    onPending: pending.on,
    onError: failure.on,
  }
}
