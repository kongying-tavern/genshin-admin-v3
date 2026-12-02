import { assert, describe, expect, it } from 'vitest'
import { getTileResourceManifest, resolveSystemConfigTiles } from '@/stores/systemConfigTiles'

describe('地区底图配置解析', () => {
  it('区分点位原点、视口中心和瓦片边界，并保留引用模板原文', () => {
    const areaCode = 'A:SIMULANKA:MAIN'
    const area: DTO.TileConfig = { extend: '希穆兰卡-base', settings: { center: [500, -2211] } }
    const template: DTO.TileConfig = {
      code: 'simulanka',
      name: '希穆兰卡',
      center: [3568, 6286],
      size: [8192, 8192],
      tilesOffset: [-100, 200],
      settings: { zoom: -2 },
    }
    const resolved = resolveSystemConfigTiles(
      { tiles: { [areaCode]: area, '希穆兰卡-base': template } },
      false,
    )
    expect([...resolved.keys()]).toEqual([areaCode])
    const tile = resolved.get(areaCode)
    assert(tile)
    expect(tile.config.tile.center).toEqual([3568, 6286])
    expect(tile.config.initViewState).toEqual({ target: [500, -2211], zoom: -2 })
    expect(tile.mapTarget).toEqual([4068, 4075])
    expect(tile.bounds).toEqual([
      [-100, 200],
      [8092, 8392],
    ])
    expect(tile.sources).toEqual({
      code: ['tiles["希穆兰卡-base"].code'],
      name: ['tiles["希穆兰卡-base"].name'],
      center: ['tiles["希穆兰卡-base"].center'],
      size: ['tiles["希穆兰卡-base"].size'],
      tilesOffset: ['tiles["希穆兰卡-base"].tilesOffset'],
      extension: ['代码默认值'],
      'settings.center': ['tiles["A:SIMULANKA:MAIN"].settings.center'],
      'settings.zoom': ['tiles["希穆兰卡-base"].settings.zoom'],
    })
    expect(tile.fragments).toEqual([
      { path: 'tiles["A:SIMULANKA:MAIN"]', value: area, kind: 'area', beta: false },
      { path: 'tiles["希穆兰卡-base"]', value: template, kind: 'template', beta: false },
    ])
    expect(tile.fragments[0].value).toEqual({
      extend: '希穆兰卡-base',
      settings: { center: [500, -2211] },
    })
  })

  it('权限降级后恢复正式配置，并清除 Beta 地区、来源和原文', () => {
    const areaCode = 'A:MD:MAIN'
    const input: DTO.DadianJSON = {
      tiles: {
        [areaCode]: { extend: '提瓦特-base1', name: '蒙德', settings: { zoom: -1 } },
        '提瓦特-base1': { code: 'formal', center: [10, 20] },
      },
      tilesBeta: {
        [areaCode]: { settings: { center: [30, 40] } },
        'A:MD:BETA': { extend: '提瓦特-base1', name: 'Beta 地区' },
        '提瓦特-base1': { code: 'beta', name: 'Beta 模板', settings: { zoom: -4 } },
      },
    }
    const original = structuredClone(input)
    const initialPublic = resolveSystemConfigTiles(input, false)
    const beta = resolveSystemConfigTiles(input, true)
    const initialBetaTile = beta.get(areaCode)
    assert(initialBetaTile)
    expect(beta.has('A:MD:BETA')).toBe(true)
    expect(initialBetaTile.config.tile).toMatchObject({
      code: 'beta',
      name: '蒙德',
      center: [10, 20],
    })
    expect(initialBetaTile.config.initViewState).toEqual({ target: [30, 40], zoom: -1 })
    expect(initialBetaTile.sources.code).toEqual(['tilesBeta["提瓦特-base1"].code'])
    expect(initialBetaTile.sources.name).toEqual(['tiles["A:MD:MAIN"].name'])
    expect(initialBetaTile.sources['settings.center']).toEqual([
      'tilesBeta["A:MD:MAIN"].settings.center',
    ])
    expect(initialBetaTile.fragments.filter(fragment => fragment.beta)).toHaveLength(2)

    const downgraded = resolveSystemConfigTiles(input, false)
    expect(downgraded).toEqual(initialPublic)
    expect(downgraded.has('A:MD:BETA')).toBe(false)
    const tile = downgraded.get(areaCode)
    assert(tile)
    expect(tile.config.tile.code).toBe('formal')
    expect(tile.mapTarget).toEqual([10, 20])
    expect(tile.sources.code).toEqual(['tiles["提瓦特-base1"].code'])
    expect(tile.fragments.every(fragment => !fragment.beta)).toBe(true)
    expect(input).toEqual(original)
  })

  it('使用内置视口覆盖，并在缺少尺寸或有效视口时使用对应回退', () => {
    const tiles: DTO.DadianJSON['tiles'] = {
      'A:MD:MAIN': { center: [100, 200], size: [0, 512], settings: { center: [10, 20] } },
      'A:LY:MAIN': { center: [300, 400], settings: { center: [10, Number.NaN] } },
    }
    const resolved = resolveSystemConfigTiles({ tiles }, false, { 'A:MD:MAIN': { target: [1, 2] } })
    expect(resolved.get('A:MD:MAIN')).toMatchObject({
      mapTarget: [101, 202],
      bounds: null,
      sources: {
        size: ['tiles["A:MD:MAIN"].size'],
        'settings.center': ['AREA_ADDITIONAL_CONFIG_MAP["A:MD:MAIN"].target'],
      },
    })
    expect(resolved.get('A:LY:MAIN')).toMatchObject({
      mapTarget: [300, 400],
      bounds: null,
      sources: {
        size: ['代码默认值'],
        'settings.center': ['代码默认值'],
        'settings.zoom': ['代码默认值'],
      },
    })
  })

  it('只应用一层继承，地区之间的计算顺序不改变结果', () => {
    const resolved = resolveSystemConfigTiles(
      {
        tiles: {
          'A:MD:REGION': { extend: '远端模板', center: [10, 20] },
          'A:MD:MAIN': { extend: 'A:MD:REGION' },
          远端模板: { code: 'remote' },
        },
      },
      false,
    )
    expect(resolved.get('A:MD:REGION')?.config.tile.code).toBe('remote')
    expect(resolved.get('A:MD:MAIN')).toMatchObject({
      config: { tile: { code: '', center: [10, 20] } },
      fragments: [
        { path: 'tiles["A:MD:MAIN"]', kind: 'area' },
        { path: 'tiles["A:MD:REGION"]', kind: 'template' },
      ],
    })
  })
})

describe('地区底图资源清单', () => {
  const manifest = (tiles: DTO.DadianJSON['tiles']) =>
    getTileResourceManifest(resolveSystemConfigTiles({ tiles }, false))
  const digest = (tiles: DTO.DadianJSON['tiles']) => manifest(tiles).digest

  it('按资源和引用地区稳定排序，摘要兼容现有 OPFS 版本', () => {
    const tiles = {
      'A:SUMMER': { code: 'summer' },
      'A:MD': { code: 'overworld' },
      'A:ALT': { code: 'overworld', extension: 'webp' },
      'A:LY': { code: 'overworld', extension: 'png' },
    }
    const original = manifest(tiles)
    expect(original.entries).toEqual([
      { code: 'overworld', extension: 'png', areaCodes: ['A:LY', 'A:MD'] },
      { code: 'overworld', extension: 'webp', areaCodes: ['A:ALT'] },
      { code: 'summer', extension: 'png', areaCodes: ['A:SUMMER'] },
    ])
    // 旧格式对三个已序列化的资源键排序，再序列化数组并计算 MD5。
    expect(original.digest).toBe('9ce75b7e4290aab9a6f28b6f38b9907b')
    expect(manifest(Object.fromEntries(Object.entries(tiles).reverse()))).toEqual(original)
  })

  it('使用地区继承和 Beta 覆盖后实际生效的底图编码和扩展名', () => {
    const areaCode = 'A:SIMULANKA:MAIN'
    const config: DTO.DadianJSON = {
      tiles: {
        [areaCode]: { extend: '希穆兰卡-base' },
        '希穆兰卡-base': { code: 'simulanka', extension: 'png' },
      },
      tilesBeta: {
        [areaCode]: { extension: 'webp' },
        '希穆兰卡-base': { code: 'simulanka-beta', extension: 'jpg' },
      },
    }
    const formal = getTileResourceManifest(resolveSystemConfigTiles(config, false)).digest
    const beta = getTileResourceManifest(resolveSystemConfigTiles(config, true)).digest
    expect(formal).toBe(digest({ [areaCode]: { code: 'simulanka' } }))
    expect(beta).toMatch(/^[0-9a-f]{32}$/)
    expect(beta).toBe(digest({ [areaCode]: { code: 'simulanka-beta', extension: 'webp' } }))
    expect(beta).not.toBe(digest({ [areaCode]: { code: 'simulanka-beta', extension: 'jpg' } }))
    expect(beta).not.toBe(digest({ [areaCode]: { code: 'simulanka', extension: 'webp' } }))
  })

  it('资源顺序、视口及未引用模板不影响摘要，移除独立资源会换版', () => {
    const first = 'A:MD:MAIN'
    const second = 'A:SIMULANKA:MAIN'
    const maps = { [first]: { code: 'overworld' }, [second]: { code: 'summer' } }
    const original = digest(maps)
    expect(
      digest({
        [second]: { code: 'summer', settings: { zoom: -2, center: [3, 2] } },
        [first]: { code: 'overworld', name: '新名称', center: [5, 1], size: [512, 512] },
        未引用模板: { code: 'unused' },
      }),
    ).toBe(original)
    expect(digest({ [first]: maps[first] })).not.toBe(original)
  })

  it('增减共用底图的地区不影响摘要，相同编码的不同扩展名仍是独立资源', () => {
    const original = { 'A:MD:MAIN': { code: 'overworld' } }
    const alias = { 'A:LY:MAIN': { code: 'overworld', extension: 'png' } }
    const both = digest({ ...original, ...alias })
    expect(both).toBe(digest(original))
    expect(both).toBe(digest(alias))
    const alternate = { 'A:LY:MAIN': { code: 'overworld', extension: 'webp' } }
    const withAlternate = digest({ ...original, ...alternate })
    expect(withAlternate).not.toBe(digest(original))
    expect(withAlternate).not.toBe(digest(alternate))
  })

  it('保留 URL 中的编码值，忽略无有效编码或扩展名的条目', () => {
    const invalid = {
      'A:BLANK': { code: '  ' },
      'A:MISSING': { extend: '不存在的模板' },
      'A:PATH': { code: 'test', extension: 'part/png' },
      孤立模板: { code: 'unused' },
    }
    expect(manifest({})).toEqual({ entries: [], digest: null })
    expect(manifest(invalid)).toEqual({ entries: [], digest: null })
    const area = { 'A:VALID': { code: 'map' } }
    expect(digest({ ...invalid, ...area })).toBe(digest(area))
    expect(digest({ 'A:VALID': { code: ' map ' } })).not.toBe(digest(area))
  })
})
