import type { ModifyLinkOptions } from './types'
import type { MarkerLinkageVo } from '@/api/alova/globals'
import type { MarkerLinkMission } from '@/packages/map'

// 服务端按无序端点对保存一条边。方向和类型都可以由本次编辑改写。
export const linkPairKey = (fromId: number, toId: number) =>
  `${Math.min(fromId, toId)}-${Math.max(fromId, toId)}`

type LinkGroup = Map<string, ModifyLinkOptions>

export function collectLinkGroups(
  ids: Iterable<number | undefined>,
  index: {
    groupIdByMarker: ReadonlyMap<number, string>
    groupIdMap: ReadonlyMap<string, readonly MarkerLinkageVo[]>
  },
  excluded?: ReadonlyMap<string, LinkGroup>,
) {
  const groups = new Map<string, LinkGroup>()
  for (const id of ids) {
    if (id === undefined) continue
    const groupId = index.groupIdByMarker.get(id)
    if (!groupId || groups.has(groupId) || excluded?.has(groupId)) continue
    const links = index.groupIdMap.get(groupId)
    if (!links?.length) continue
    const group: LinkGroup = new Map()
    for (const raw of links) {
      group.set(linkPairKey(raw.fromId!, raw.toId!), {
        id: String(raw.id),
        raw,
        isDelete: false,
        isMerge: true,
      })
    }
    groups.set(groupId, group)
  }
  return groups
}

export function previewLinks(
  edits: LinkGroup,
  groups: Map<string, LinkGroup>,
  { merge, showDelete }: { merge: boolean; showDelete: boolean },
) {
  const preview: LinkGroup = new Map()
  for (const [key, edit] of edits) {
    if (!edit.isDelete || showDelete) preview.set(key, edit)
  }
  for (const group of groups.values()) {
    for (const [key, original] of group) {
      const edit = edits.get(key)
      if (!edit) {
        if (merge) preview.set(key, original)
      } else if (!edit.isDelete && !edit.raw.path && original.raw.path) {
        // 在地图上重画同一对端点时，仅更新方向和类型，保留原路线。
        preview.set(key, { ...edit, raw: { ...edit.raw, path: original.raw.path } })
      }
    }
  }
  return preview
}

export function linksForMission(preview: LinkGroup) {
  const result: MarkerLinkMission[] = []
  for (const { isDelete, raw, id } of preview.values()) {
    if (isDelete) continue
    const { groupId, fromId, toId, linkAction, path } = raw
    result.push({ groupId, fromId, toId, linkAction, path, meta: { key: id } })
  }
  return result
}
