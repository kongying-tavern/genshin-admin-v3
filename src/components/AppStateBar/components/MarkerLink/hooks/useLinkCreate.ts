import type { ModifyLinkOptions } from '../shared'
import type { MarkerLinkMission } from '@/packages/map'
import { ElMessage } from 'element-plus'
import { useAccessStore } from '@/stores/access'
import { useMarkerLinkStore } from '@/stores/markerLink'
import { messageFrom } from '@/utils'

export const useLinkCreate = () => {
  const markerLinkStore = useMarkerLinkStore()
  const accessStore = useAccessStore()
  const pending = shallowRef<symbol>()
  const loading = computed(() => pending.value !== undefined)

  const submit = async (
    links: MarkerLinkMission[],
    modifyLinks: Map<string, ModifyLinkOptions>,
    onSuccess: () => void,
  ) => {
    if (loading.value || !accessStore.get('MARKER_LINK')) return
    const deleteLinks = [...modifyLinks.values()]
      .filter(group => group.isDelete)
      .map(group => group.raw)
    if (!markerLinkStore.isPreviewReady([...links, ...deleteLinks])) {
      if (!markerLinkStore.updateLoading) void markerLinkStore.update({ isFull: true })
      ElMessage.warning('正在加载原有关联，请核对预览后再保存')
      return
    }

    const request = Symbol()
    pending.value = request
    let syncing: boolean
    try {
      const result = await markerLinkStore.linkMarker(links, deleteLinks)
      syncing = result.syncing
    } catch (error) {
      if (pending.value === request) {
        pending.value = undefined
        ElMessage.error({ message: `关联操作失败，原因为：${messageFrom(error)}` })
      }
      return
    }
    if (pending.value !== request) return
    pending.value = undefined
    if (syncing) ElMessage.warning('关联已保存，地图仍在同步，请勿重复提交')
    else ElMessage.success({ message: '关联操作成功' })
    onSuccess()
  }

  const reset = () => {
    pending.value = undefined
  }

  return { loading, submit, reset }
}
