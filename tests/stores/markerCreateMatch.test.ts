import type { MarkerVo } from '@/api/alova/globals'
import type { MarkerCommand } from '@/stores/mapEntitySync/model'
import { describe, expect, it } from 'vitest'
import { existingPositionIds, matchMarkerCreate } from '@/stores/mapEntitySync/markerCreateMatch'

const draft: MarkerVo = {
  position: '-1.5,0',
  markerTitle: '宝箱',
  content: '第一行\r\n第二行',
  itemList: [
    { itemId: 11, count: 2 },
    { itemId: 12, count: 1 },
  ],
}
const command: MarkerCommand = {
  scope: 'test',
  key: 'key',
  mutationId: 'create',
  status: 'unknown',
  createdAt: Date.parse('2026-12-15T10:00:00+08:00'),
  userId: 7,
  previousIds: [23],
  draft,
}
const marker: MarkerVo = {
  ...draft,
  id: 24,
  creatorId: 7,
  createTime: '2026-12-15T02:00:02Z',
  position: ' -1.50, -0.0 ',
  content: '第一行\n第二行',
  itemList: [
    { itemId: 12, count: 1, iconId: 4 },
    { itemId: 11, count: 2 },
  ],
}

describe('提交前记录同坐标点位', () => {
  it('按数值精确比较两个坐标，不受物品、创建人或标题限制', () => {
    const markers = [
      { id: 23, position: draft.position, creatorId: 8 },
      marker,
      { id: 25, position: '-1.500001,0' },
      { id: 26, position: '-1.5,0.000001' },
      { id: 0, position: draft.position },
    ]
    expect(existingPositionIds(draft, markers.values())).toEqual([23, 24])
  })

  it.each(['-1.5, ', '-1.5', '-1.5,0,1', 'NaN,0', 'Infinity,0'])(
    '排除非法坐标 %s，不把空坐标当作零',
    position => {
      const invalid = { ...marker, position }
      expect(existingPositionIds(invalid, [invalid, marker])).toEqual([])
      expect(matchMarkerCreate(command, [invalid])).toEqual({ candidates: [] })
    },
  )
})

describe('匹配创建回执丢失的点位', () => {
  it('已有明确创建结果的记录不按内容重新归属', () => {
    for (const status of ['accepted', 'failed'] as const)
      expect(matchMarkerCreate({ ...command, status }, [marker])).toEqual({ candidates: [] })
  })

  it('唯一可信的新点位可确认，忽略物品顺序、图标和换行格式', () => {
    const result = matchMarkerCreate(command, [{ ...marker, id: 23 }, marker])
    expect(result).toEqual({ candidates: [24], matchedId: 24 })
    expect(draft.itemList?.[0].itemId).toBe(11)
    expect(marker.itemList?.[0].itemId).toBe(12)
  })

  it('兼容二进制毫秒时间戳、服务端时钟偏差及仅有初始标记者的详情', () => {
    const row = {
      ...marker,
      creatorId: undefined,
      markerCreatorId: 7,
      createTime: (command.createdAt - 30_000) as unknown as string,
    }
    expect(matchMarkerCreate(command, [row]).matchedId).toBe(24)
  })

  it('排除旧点位、其他账号、明显过早或过晚及同坐标无关的记录', () => {
    const rows = [
      { ...marker, id: 23 },
      { ...marker, id: 24, creatorId: 8 },
      { ...marker, id: 25, markerCreatorId: 8 },
      { ...marker, id: 26, createTime: '2026-12-15T01:54:59Z' },
      { ...marker, id: 27, createTime: '2026-12-15T02:05:01Z' },
      { ...marker, id: 28, markerTitle: '其他', content: '', itemList: [{ itemId: 19 }] },
    ]
    expect(matchMarkerCreate(command, rows)).toEqual({ candidates: [] })
  })

  it('部分匹配或依据缺失时仅提供候选', () => {
    const changes: MarkerVo[] = [
      { markerTitle: '其他' },
      { content: '不同的描述' },
      { creatorId: undefined },
      { createTime: undefined },
      { createTime: '无效时间' },
      { itemList: [{ itemId: 11, count: 2 }] },
      {
        itemList: [
          { itemId: 12, count: 2 },
          { itemId: 11, count: 1 },
        ],
      },
      {
        itemList: [
          { itemId: 11, count: 2 },
          { itemId: 11, count: 2 },
        ],
      },
      { itemList: [{ itemId: 12 }, { itemId: 11, count: 2 }] },
    ]
    for (const change of changes) {
      expect(matchMarkerCreate(command, [{ ...marker, ...change }])).toEqual({ candidates: [24] })
    }
  })

  it('旧草稿未记录提交前的点位或账号时不自动确认', () => {
    for (const missing of [{ previousIds: undefined }, { userId: undefined }])
      expect(matchMarkerCreate({ ...command, ...missing }, [marker])).toEqual({ candidates: [24] })
  })

  it('草稿和详情的物品记录同样缺失或无效也不能确认', () => {
    for (const itemList of [[], [{ itemId: 11 }], [{ itemId: 11, count: -1 }]]) {
      const pending = { ...command, draft: { ...draft, itemList } }
      expect(matchMarkerCreate(pending, [{ ...marker, itemList }])).toEqual({ candidates: [24] })
    }
  })

  it('没有旧点位、允许零数量和空描述时仍能正常匹配', () => {
    const itemList = [{ itemId: 11, count: 0 }]
    const pending = { ...command, previousIds: [], draft: { ...draft, itemList, content: '' } }
    const row = { ...marker, itemList, content: undefined }
    expect(matchMarkerCreate(pending, [row])).toEqual({ candidates: [24], matchedId: 24 })
  })

  it('多条候选存在歧义时保留全部候选', () => {
    for (const content of [marker.content, '不同的描述']) {
      const rows = [marker, { ...marker, id: 25, content }]
      expect(matchMarkerCreate(command, rows)).toEqual({ candidates: [24, 25] })
    }
  })
})
