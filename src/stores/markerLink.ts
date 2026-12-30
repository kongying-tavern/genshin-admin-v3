import type { MarkerLinkageVo } from '@/api/alova/globals'
import type { MapEntitySync } from './mapEntitySync'
import type { DetailReadObserver } from './mapEntitySync/model'
import type { MarkerWithUsers } from './utils/fetchMarkersByIds'
import { acceptHMRUpdate, defineStore } from 'pinia'
import Apis from '@/api/alova'
import { useMapEntitySync } from './mapEntitySync'
import { stageArchive } from './mapEntitySync/archives'
import { isEntityId } from './mapEntitySync/model'
import { checkDetails, fetchLinkGroups } from './mapEntitySync/sources'
import { useEntityManager } from './mapEntitySync/useEntityManager'
import { fetchMarkersWithUsersByIds } from './utils/fetchMarkersByIds'

interface LinkChange {
  groups: string[]
  markers: number[]
  deleted?: number[]
  createdGroup?: string
}

const LINK_SYNC_WAIT_MS = 8_000

const indexGroupsByMarker = (links: Iterable<MarkerLinkageVo>) => {
  const result = new Map<number, string>()
  for (const { fromId, toId, groupId } of links) {
    result.set(fromId!, groupId!)
    result.set(toId!, groupId!)
  }
  return result
}

const endpoints = (links: Iterable<MarkerLinkageVo>) => {
  const result = new Set<number>()
  for (const { fromId, toId } of links) {
    if (isEntityId(fromId)) result.add(fromId)
    if (isEntityId(toId)) result.add(toId)
  }
  return result
}

export const useMarkerLinkStore = defineStore('global-marker-link', () => {
  const sync = useMapEntitySync()
  type Session = ReturnType<MapEntitySync['current']>
  const empty = new Map<number, MarkerLinkageVo>()
  const idMap = computed(() =>
    sync.projection.state.resources.markerLink?.baseline
      ? sync.projection.entities.markerLink
      : empty,
  )
  const markerLinkList = computed(() => [...idMap.value.values()])
  const total = computed(() => markerLinkList.value.length)
  // 点位二进制快照可能晚于关联表发布。绘制和编辑以实际回读的边为准。
  const groupIdByMarker = computed(() => indexGroupsByMarker(markerLinkList.value))
  const groupIdMap = computed(() => {
    const groups = new Map<string, MarkerLinkageVo[]>()
    for (const link of markerLinkList.value) {
      const group = groups.get(link.groupId!)
      if (group) group.push(link)
      else groups.set(link.groupId!, [link])
    }
    return groups
  })

  // 点位和关联表可能先后更新，两边记录的旧组都应纳入回读。
  const affectedGroups = (change?: LinkChange) => {
    const { marker, markerLink } = sync.projection.entities
    const groups = new Set(change?.groups.filter(Boolean))
    for (const id of change?.markers ?? []) {
      const previous = groupIdByMarker.value.get(id)
      if (previous) groups.add(previous)
      const group = marker.get(id)?.linkageId
      if (group) groups.add(group)
    }
    for (const id of change?.deleted ?? []) {
      const group = markerLink.get(id)?.groupId
      if (group) groups.add(group)
    }
    return groups
  }

  // 服务端按提交列表替换旧组，不能用缺少原组的预览覆盖尚未回读的关联。
  const isPreviewReady = (links: MarkerLinkageVo[]) => {
    const { state, pending } = sync.projection
    const resource = state.resources.markerLink
    if (!resource?.baseline) return false
    if (!resource.pendingRanges?.length) return true
    for (const id of endpoints(links)) {
      const group = groupIdByMarker.value.get(id)
      if (pending.marker.has(id) || (group && resource.pendingRanges.includes(group))) return false
    }
    return true
  }

  const createBatch = async (
    session: Session,
    change?: LinkChange,
    observer?: DetailReadObserver,
  ) => {
    const { state, entities, pending } = await sync.refresh(session)
    const groups = affectedGroups(change)
    const full = !groups.size || !state.resources.markerLink?.baseline
    observer?.start()
    const updates = await fetchLinkGroups(full ? undefined : [...groups])
    if (change?.createdGroup && !updates.some(link => link.groupId === change.createdGroup))
      throw new Error('尚未读到新创建的关联组')
    const notifiedIds = new Set(change?.markers)
    const details: MarkerWithUsers = { markers: [], users: {} }
    const resolvedIds = new Set<number>()
    const edgesBefore = [...entities.markerLink.values()]
    let oldEdges = edgesBefore.filter(link => full || groups.has(link.groupId!))
    if (change || state.resources.markerLink?.baseline) {
      for (let round = 0; ; round++) {
        const expected = indexGroupsByMarker(updates)
        const affected = new Set([...endpoints(oldEdges), ...expected.keys(), ...notifiedIds])
        const ids = [...affected].filter(id => {
          if (resolvedIds.has(id)) return false
          const marker = entities.marker.get(id)
          return marker
            ? pending.marker.has(id) || (marker.linkageId || undefined) !== expected.get(id)
            : notifiedIds.has(id) && expected.has(id)
        })
        sync.assertCurrent(session)
        const read = await fetchMarkersWithUsersByIds(ids)
        // 推送可能早于点位入库，也可能包含当前账号不可见的端点。
        if (checkDetails(read.markers, ids).some(id => entities.marker.has(id)))
          throw new Error('关联端点尚待核对')
        for (const id of ids) resolvedIds.add(id)
        details.markers.push(...read.markers)
        Object.assign(details.users, read.users)
        const extra = [
          ...new Set(
            read.markers.flatMap(({ linkageId }) =>
              linkageId && !groups.has(linkageId) ? [linkageId] : [],
            ),
          ),
        ]
        if (full || !extra.length) {
          if (
            details.markers.some(
              marker => (marker.linkageId || undefined) !== expected.get(marker.id!),
            )
          )
            throw new Error('关联组与点位详情尚未一致')
          break
        }
        if (round >= 3) throw new Error('关联组持续变化，等待整表核对')
        for (const group of extra) groups.add(group)
        sync.assertCurrent(session)
        updates.push(...(await fetchLinkGroups(extra)))
        oldEdges = edgesBefore.filter(link => groups.has(link.groupId!))
      }
    }
    const newGroups = new Map(updates.map(({ id, groupId }) => [id!, groupId!]))
    const pendingDeletes = state.resources.markerLink?.pendingDeletes ?? []
    const checkedDeletes = new Set([
      ...(change?.deleted ?? []),
      ...pendingDeletes.filter(
        id => full || newGroups.has(id) || groups.has(entities.markerLink.get(id)?.groupId ?? ''),
      ),
    ])
    const confirmedDeleteIds: number[] = []
    // 旧边删除后立即重建时，回读可能已经返回同 ID 的新组。
    for (const id of checkedDeletes) {
      const group = newGroups.get(id)
      if (!group) confirmedDeleteIds.push(id)
      else if (group === entities.markerLink.get(id)?.groupId)
        throw new Error('关联回读仍包含已删除的边')
    }
    observer?.received()
    const deletes = oldEdges.flatMap(({ id }) => (newGroups.has(id!) ? [] : [id!]))
    return {
      input: {
        revision: state.revision,
        atomic: true,
        batches: {
          markerLink: {
            updates,
            deletes,
            confirmedDeleteIds,
            state: full
              ? { baseline: true, checkedAt: Date.now(), pendingRanges: [], pendingDeletes: [] }
              : {
                  pendingRanges:
                    state.resources.markerLink?.pendingRanges?.filter(group => !groups.has(group))
                    ?? [],
                  pendingDeletes: pendingDeletes.filter(id => !checkedDeletes.has(id)),
                },
          },
          marker: { updates: details.markers },
        },
      },
      details,
      notified: [...notifiedIds],
      updaterId: updates[0]?.updaterId,
    }
  }

  const manager = useEntityManager(sync, 'markerLink', async (session, full, task) => {
    const { state, pending } = await sync.refresh(session)
    const resource = state.resources.markerLink
    if (
      !full
      && !resource?.pendingRanges?.length
      && !resource?.pendingDeletes?.length
      && !pending.markerLink.size
    ) {
      const stage = await task
        .trackDownload('正在下载归档分片', { to: 0.8 }, onDownloadProgress =>
          stageArchive(sync, session, 'markerLink', resource, { onDownloadProgress }),
        )
        .catch(() => undefined)
      if (stage?.unchanged && resource?.baseline) return { input: { batches: {} } }
      if (stage?.entities)
        return {
          input: {
            revision: state.revision,
            atomic: true,
            batches: {
              markerLink: {
                updates: stage.entities,
                deletes: stage.removed,
                archive: true,
                state: { ...stage.state, baseline: true },
              },
            },
          },
        }
    }
    return createBatch(session)
  })

  const readLinkChange = async (
    session: Session,
    change: LinkChange,
    observer?: DetailReadObserver,
  ) => {
    const { input, details, notified, updaterId } = await createBatch(session, change, observer)
    const { conflict } = await sync.commit(session, input)
    if (conflict) throw new Error('关联组在回读期间发生变化')
    sync.assertCurrent(session)
    const markerMap = sync.projection.entities.marker
    return {
      markers: notified.flatMap(id => (markerMap.get(id) ? [markerMap.get(id)!] : [])),
      user: updaterId ? { id: updaterId, ...details.users[updaterId] } : {},
    }
  }

  const trackLinkChange = async (session: Session, change: LinkChange) => {
    const { entities } = await sync.refresh(session)
    const groups = affectedGroups(change)
    // 推送可能先于删除回执到达。已换组的 ID 不能再按旧回执标记删除。
    const deleted = change.deleted?.filter(id => {
      const group = entities.markerLink.get(id)?.groupId
      return !group || change.groups.includes(group)
    })
    const edges = [...entities.markerLink.values()].filter(link => groups.has(link.groupId!))
    const markers = new Set([...change.markers, ...endpoints(edges)])
    await sync.commit(session, {
      batches: {
        markerLink: {
          invalidations: [...new Set([...edges.map(({ id }) => id!), ...(deleted ?? [])])],
          markRanges: groups.size ? [...groups] : ['*'],
          markDeletes: deleted,
        },
        marker: { invalidations: [...markers] },
      },
    })
    return { ...change, groups: [...groups], deleted }
  }

  const afterMutation = async (session: Session, change: LinkChange) => {
    // 写入已确认。等待本地发布，回读异常只重试查询，不能让用户重复提交。
    const published = trackLinkChange(session, change)
      .then(tracked => sync.enqueue(session, () => readLinkChange(session, tracked)))
      .then(() => true)
      .catch(cause => {
        sync.reportError(session, cause)
        if (sync.isCurrent(session)) void manager.update({ isFull: true })
        return false
      })
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<boolean>(resolve => {
      timer = setTimeout(() => resolve(false), LINK_SYNC_WAIT_MS)
    })
    try {
      return await Promise.race([published, timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  const linkMarker = async (links: MarkerLinkageVo[], deleteLinks: MarkerLinkageVo[] = []) => {
    if (!links.length) throw new Error('提交的关联项为空')
    const session = sync.current()
    const affected = [...links, ...deleteLinks]
    const markers = [...endpoints(affected)]
    const groups = affectedGroups({
      markers,
      groups: affected.flatMap(link => (link.groupId ? [link.groupId] : [])),
    })
    const { data: group } = await Apis.marker_link.linkMarker({
      data: links.map(({ fromId, toId, linkAction, path }) => ({ fromId, toId, linkAction, path })),
    })
    if (!group) throw new Error('服务器未返回新关联组 ID')
    groups.add(group)
    const published = await afterMutation(session, {
      groups: [...groups],
      markers,
      createdGroup: group,
    })
    return { group, syncing: !published }
  }

  const deleteMarkerLinkage = async (ids: number[]) => {
    if (!ids.length) throw new Error('删除的关联 ID 列表为空')
    const session = sync.current()
    const oldEdges = ids.flatMap(id => (idMap.value.get(id) ? [idMap.value.get(id)!] : []))
    const { data } = await Apis.marker_link.deleteMarkerLinkage({ data: { ids } })
    if (!data) throw new Error('服务器未返回删除结果')
    const groups = [
      ...new Set([
        ...(data.groups ?? []),
        ...oldEdges.flatMap(link => (link.groupId ? [link.groupId] : [])),
      ]),
    ]
    const markers = [...new Set([...(data.markers ?? []), ...endpoints(oldEdges)])]
    const published = await afterMutation(session, { groups, markers, deleted: ids })
    return { ...data, syncing: !published }
  }

  return {
    ...manager,
    idMap,
    markerLinkList,
    total,
    groupIdByMarker,
    groupIdMap,
    isPreviewReady,
    linkMarker,
    deleteMarkerLinkage,
    readLinkChange,
    trackLinkChange,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useMarkerLinkStore, import.meta.hot))
}
