import type { ModifyLinkOptions } from '../components/MarkerLink'
import type { LinkActionEnum } from '@/shared'
import { useMapStateStore } from '@/stores'
import { linkPairKey } from '../components/MarkerLink/shared'

/** 正在编辑的关联项，同一对端点以最后一次手动编辑为准。 */
const modifyLinks = ref(new Map<string, ModifyLinkOptions>())

export const useLinkOperate = () => {
  const mapStateStore = useMapStateStore()

  const { isEnable, isProcessing, update } = mapStateStore.subscribeMission('markerLink', () => [])

  const addLink = (fromId: number, toId: number, linkAction: LinkActionEnum) => {
    if (!isProcessing.value) return
    modifyLinks.value.set(linkPairKey(fromId, toId), {
      id: `temp-${crypto.randomUUID()}`,
      isDelete: false,
      isMerge: false,
      isTemp: true,
      raw: { fromId, toId, linkAction },
    })
  }

  /** 删除关联 */
  const deleteLink = (linkKey: string, options: ModifyLinkOptions) => {
    const currentLink = modifyLinks.value.get(linkKey)!
    if (!currentLink) return
    // 对于具有原始组的关联（即并非本地关联）需要添加为删除项而不是简单的从表中移除
    if (options.raw.groupId) modifyLinks.value.set(linkKey, { ...options, isDelete: true })
    // 对于本地项直接删除即可
    else modifyLinks.value.delete(linkKey)
    triggerRef(modifyLinks)
  }

  /** 将自动合并的关联提取为手动编辑 */
  const extractLink = (linkKey: string, options: ModifyLinkOptions) => {
    if (!isEnable.value) return
    if (!isProcessing.value) update([])
    modifyLinks.value.set(linkKey, {
      ...options,
      isMerge: false,
    })
    triggerRef(modifyLinks)
  }

  /** 恢复关联（仅针对含有原始组的关联） */
  const revestLink = (linkKey: string, options: ModifyLinkOptions) => {
    const currentLink = modifyLinks.value.get(linkKey)!
    if (!currentLink || !options.raw.groupId) return
    modifyLinks.value.delete(linkKey)
  }

  return {
    modifyLinks,
    addLink,
    deleteLink,
    extractLink,
    revestLink,
  }
}
