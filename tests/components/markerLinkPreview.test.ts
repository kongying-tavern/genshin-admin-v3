import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive } from 'vue'
import {
  collectLinkGroups,
  linkPairKey,
  linksForMission,
  previewLinks,
} from '@/components/AppStateBar/components/MarkerLink/shared'
import { useLinkOperate } from '@/components/AppStateBar/hooks/useLinkOperate'
import { LinkActionEnum } from '@/shared/linkAction'
import { useMapMission } from '@/stores/mapState/hooks/useMapMission'

const map = useMapMission()
vi.mock('@/stores', () => ({ useMapStateStore: () => map }))

const path = [{ id1: 1, id2: 2, handleX1: 70 }]
const original = { id: 7, groupId: 'g', fromId: 1, toId: 2, linkAction: 'TRIGGER', path }
const neighbor = { ...original, id: 8, fromId: 2, toId: 3, path: [{ id1: 2, id2: 3 }] }

const setup = () => {
  const index = reactive({
    groupIdByMarker: new Map([
      [1, 'g'],
      [2, 'g'],
      [3, 'g'],
    ]),
    groupIdMap: new Map([['g', [original, neighbor]]]),
  })
  const config = reactive({ merge: true, showDelete: true })
  const editor = useLinkOperate()
  const { modifyLinks } = editor
  map.subscribeMission('markerLink', () => []).update([])
  const groups = computed(() =>
    collectLinkGroups(
      [...modifyLinks.value.values()].flatMap(({ raw }) => [raw.fromId, raw.toId]),
      index,
    ),
  )
  const preview = computed(() => previewLinks(modifyLinks.value, groups.value, config))
  const mission = computed(() => linksForMission(preview.value))
  return { ...editor, index, config, groups, preview, mission }
}

afterEach(() => {
  useLinkOperate().modifyLinks.value.clear()
  map.setMission(null)
})

describe('点位关联编辑和提交', () => {
  it('合并时手动反向、改类型都只提交一条新边，其他关联和路线保持不变', () => {
    const { addLink, preview, mission, config } = setup()
    addLink(2, 1, LinkActionEnum.TRIGGER)
    expect(preview.value.size).toBe(2)
    expect(mission.value[0]).toMatchObject({ fromId: 2, toId: 1, linkAction: 'TRIGGER', path })
    expect(mission.value[0].groupId).toBeUndefined()
    expect(mission.value[0].meta.key).toMatch(/^temp-/)

    addLink(1, 2, LinkActionEnum.DIRECTED)
    expect(mission.value).toHaveLength(2)
    expect(mission.value[0]).toMatchObject({ fromId: 1, toId: 2, linkAction: 'DIRECTED', path })
    expect(mission.value[1]).toMatchObject({
      groupId: 'g',
      meta: { key: '8' },
      path: neighbor.path,
    })
    config.merge = false
    expect(mission.value).toHaveLength(1)
    expect(mission.value[0]).toMatchObject({ linkAction: 'DIRECTED', path })
  })

  it('删除项隐藏时也不会被合并回来，恢复后沿用原边，临时项可以直接取消', () => {
    const { addLink, preview, mission, extractLink, deleteLink, revestLink, config } = setup()
    addLink(3, 4, LinkActionEnum.RELATED)
    const key = linkPairKey(2, 1)
    const edge = preview.value.get(key)!
    extractLink(key, edge)
    deleteLink(key, preview.value.get(key)!)
    expect(preview.value.get(key)?.isDelete).toBe(true)
    expect(mission.value.map(link => link.fromId)).toEqual([3, 2])
    config.showDelete = false
    expect(preview.value.has(key)).toBe(false)
    expect(mission.value).toHaveLength(2)
    config.showDelete = true
    revestLink(key, preview.value.get(key)!)
    expect(mission.value[1]).toMatchObject({ meta: { key: '7' }, path })
    const tempKey = linkPairKey(3, 4)
    deleteLink(tempKey, preview.value.get(tempKey)!)
    expect(mission.value).toEqual([])
  })

  it('端点组索引到达时补入原组，待确认的点位不会重复展示该组', () => {
    const { addLink, index, groups, mission } = setup()
    index.groupIdByMarker.clear()
    addLink(5, 1, LinkActionEnum.EQUIVALENT)
    expect(mission.value).toHaveLength(1)
    index.groupIdByMarker.set(1, 'g')
    expect(mission.value).toHaveLength(3)
    expect(collectLinkGroups([1], index, groups.value).size).toBe(0)
  })
})
