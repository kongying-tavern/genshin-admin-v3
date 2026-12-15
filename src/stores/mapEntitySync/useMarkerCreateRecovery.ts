import type { Ref } from 'vue'
import type { MarkerVo } from '@/api/alova/globals'
import type { MapEntitySync } from './index'
import type { MarkerCommand } from './model'
import { ElMessage } from 'element-plus'
import db from '@/database'
import { now } from '@/shared/now'
import { matchMarkerCreate } from './markerCreateMatch'
import { isPendingMarkerCreate } from './model'

/** 表单关闭后继续观察同一账号的回执和已提交的地图数据，涵盖推送、差异与全量更新。 */
export function useMarkerCreateRecovery(
  sync: MapEntitySync,
  commands: Ref<MarkerCommand[]>,
  markers: Ref<MarkerVo[]>,
  update: () => Promise<void>,
) {
  const pending = computed<MarkerCommand[]>(previous => {
    const records = commands.value.filter(command => isPendingMarkerCreate(command, now.value))
    // 秒钟变化只用于发现刚超过前台等待期限的请求。
    return previous
      && previous.length === records.length
      && records.every((record, i) => previous[i] === record)
      ? previous
      : records
  })
  const matches = computed(() => {
    if (!pending.value.length) return []
    // 其他仍在前台等待的请求也可能对应刚收到的推送。已取得回执的 ID 优先归属原命令。
    const reserved = new Set<number>()
    for (const command of commands.value) {
      if (command.markerId) reserved.add(command.markerId)
      else if (command.status === 'sending' && !pending.value.includes(command))
        for (const id of matchMarkerCreate(command, markers.value).candidates) reserved.add(id)
    }
    return pending.value.map(command => {
      const result = matchMarkerCreate(command, markers.value)
      return {
        command,
        candidates: result.candidates.filter(id => !reserved.has(id)),
        matchedId:
          result.matchedId && !reserved.has(result.matchedId) ? result.matchedId : undefined,
      }
    })
  })
  const candidates = computed(
    () => new Map(matches.value.map(({ command, candidates }) => [command.mutationId, candidates])),
  )

  let disposed = false
  watch(
    matches,
    (results, _, onCleanup) => {
      let stale = false
      onCleanup(() => {
        stale = true
      })
      if (!sync.scope || !results.length) return
      const session = sync.current()
      for (const { command, matchedId } of results) {
        if (!matchedId || command.scope !== session.scope) continue
        // 同一个 ID 不能同时核销两份相近草稿。
        if (results.some(row => row.command !== command && row.candidates.includes(matchedId)))
          continue
        void db
          .transaction('rw', db.mapMarkerCommand, async () => {
            const key: [string, string] = [session.scope, command.key]
            const current = await db.mapMarkerCommand.get(key)
            if (
              stale
              || !sync.isCurrent(session)
              || current?.mutationId !== command.mutationId
              || current.previousIds?.includes(matchedId)
              || !isPendingMarkerCreate(current, Date.now())
            )
              return false
            await db.mapMarkerCommand.delete(key)
            return true
          })
          .then(confirmed => {
            if (confirmed && !disposed && sync.isCurrent(session))
              ElMessage.success(`已找到匹配点位「${command.draft.markerTitle}」 #${matchedId}`)
          })
          .catch(cause => sync.reportError(session, cause))
      }
    },
    { immediate: true },
  )

  // 一批新草稿共用一次延迟差异更新，后续交给已有的重连和定时核对。
  let timer: ReturnType<typeof setTimeout> | undefined
  const clear = () => {
    clearTimeout(timer)
    timer = undefined
  }
  onScopeDispose(() => {
    disposed = true
    clear()
  })
  watch(
    pending,
    (records, previous) => {
      if (!records.length || !sync.scope) return clear()
      if (
        timer !== undefined
        || !records.some(record => !previous?.some(old => old.mutationId === record.mutationId))
      )
        return
      const session = sync.current()
      timer = setTimeout(() => {
        timer = undefined
        if (sync.isCurrent(session) && sync.online)
          void update().catch(cause => sync.reportError(session, cause))
      }, 3000)
    },
    { immediate: true },
  )

  return candidates
}
