import type { GSMarkerInfo } from '@/packages/map'
import { describe, expect, it } from 'vitest'
import { TextModifier } from '@/components/MapMarkerTweakController/core/modifiers/Text'

describe.each(['markerTitle', 'content'] as const)('%s 的前后缀移除预览', field => {
  const removeLeft = new TextModifier({ field, type: 'removeLeft', label: field })
  const removeRight = new TextModifier({ field, type: 'removeRight', label: field })

  it.each([
    // 原文、查找文本、移除前缀后的值、移除后缀后的值
    ['地下宝箱', '地下', '宝箱', '地下宝箱'],
    ['层岩地下宝箱', '地下', '层岩地下宝箱', '层岩地下宝箱'],
    ['宝箱地下', '地下', '宝箱地下', '宝箱'],
    ['地下地下宝箱地下地下', '地下', '地下宝箱地下地下', '地下地下宝箱地下'],
    ['地下', '地下', '', ''],
    ['[.*]宝箱[.*]', '[.*]', '宝箱[.*]', '[.*]宝箱'],
    [' 宝箱 ', ' ', '宝箱 ', ' 宝箱'],
    ['宝箱', '', '宝箱', '宝箱'],
    ['', '地下', '', ''],
    [null, 'null', null, null],
    [undefined, 'undefined', undefined, undefined],
  ] as const)('原文 %j，查找 %j', (original, test, left, right) => {
    const marker = {
      id: 1,
      ...(original === undefined ? {} : { [field]: original }),
    } as GSMarkerInfo

    expect(removeLeft.modify(marker, { test })[field]).toBe(left)
    expect(removeRight.modify(marker, { test })[field]).toBe(right)
    expect(marker[field]).toBe(original)
  })
})
