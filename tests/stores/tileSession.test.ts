import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { useDadianStore } from '@/stores/dadian'
import { useTileSessionStore } from '@/stores/tileSession'

const user = reactive({ isLogin: true, info: { id: 11 } })
const access = reactive({ hasBeta: true })
const tiles = { 'A:MD:MAIN': { extend: '提瓦特-base0' }, '提瓦特-base0': { code: 'live' } }
const tilesBeta = {
  'A:SIMULANKA:MAIN': { extend: '希穆兰卡-base' },
  '希穆兰卡-base': { code: 'simulanka-beta' },
}

const decompress = vi.hoisted(() => vi.fn<() => Promise<DTO.DadianJSON>>())
const maintain = vi.hoisted(() => vi.fn<() => Promise<void>>())
const onReady = vi.hoisted(() => vi.fn<(_: () => void) => () => void>())

vi.mock('@/stores/user', () => ({ useUserStore: () => user }))
vi.mock('@/stores/access', () => ({ useAccessStore: () => access }))
vi.mock('@/api/config', () => ({ getSystemConfig: async () => new ArrayBuffer(0) }))
vi.mock('@/utils', () => ({ Zip: { decompressAs: decompress } }))
vi.mock('@/configs', () => ({ validateDadianJSON: vi.fn() }))
vi.mock('@/database', () => ({
  cache: {
    transaction: (_mode: string, _table: unknown, callback: () => Promise<void>) => callback(),
    systemConfig: { clear: vi.fn(), put: vi.fn() },
  },
}))
vi.mock('@/packages/map/src/utils/tileCache', () => ({ maintainTileCache: maintain }))
vi.mock('@/packages/map/src/utils/tileServiceWorker', () => ({ onTileWorkerReady: onReady }))

let config: ReturnType<typeof useDadianStore>
let store: ReturnType<typeof useTileSessionStore>

const loadConfig = async (raw: DTO.DadianJSON) => {
  decompress.mockResolvedValueOnce(raw)
  await config.update()
  await flushPromises()
}

beforeEach(async () => {
  vi.stubEnv('VITE_ASSETS_BASE', 'https://assets.example.test')
  setActivePinia(createPinia())
  user.isLogin = true
  user.info.id = 11
  access.hasBeta = true
  decompress.mockReset().mockResolvedValue({ tiles, tilesBeta })
  maintain.mockReset().mockResolvedValue(undefined)
  onReady.mockReset().mockReturnValue(() => {})
  config = useDadianStore()
  await loadConfig({ tiles, tilesBeta })
  store = useTileSessionStore()
  await flushPromises()
})

afterEach(() => {
  store.$dispose()
  config.$dispose()
  vi.unstubAllEnvs()
})

it('Beta 作用域按用户隔离，切号时先丢弃旧图层再等待目录清理', async () => {
  const a = store.session!
  expect(a.scope).toEqual({ owner: 'user-11', version: expect.any(String) })
  const cleanup = Promise.withResolvers<void>()
  const newConfiguration = Promise.withResolvers<DTO.DadianJSON>()
  maintain.mockReturnValueOnce(cleanup.promise)
  decompress.mockReturnValueOnce(newConfiguration.promise)
  user.info.id = 22
  expect(a.signal.aborted).toBe(true)
  expect(store.session).toBeNull()
  await flushPromises()
  expect(maintain).toHaveBeenLastCalledWith(expect.anything(), null, 'user-11')
  expect(store.session).toBeNull()

  newConfiguration.resolve({ tiles, tilesBeta })
  await vi.waitFor(() => expect(config.status).toBe('ready'))
  expect(store.session).toBeNull()
  cleanup.resolve()
  await vi.waitFor(() => expect(store.session?.scope?.owner).toBe('user-22'))

  expect(maintain).toHaveBeenLastCalledWith(
    expect.anything(),
    { owner: 'user-22', version: a.scope!.version },
    undefined,
  )
  expect(store.session?.key).not.toBe(a.key)
})

it('独立 Beta 底图或正式底图换版都会中止旧会话，无关配置保留当前会话', async () => {
  const initial = store.session!
  const updatedBeta = { ...tilesBeta, '希穆兰卡-base': { code: 'simulanka-beta2' } }
  await loadConfig({ tiles, tilesBeta: updatedBeta })
  const betaUpdate = store.session!
  expect(initial.signal.aborted).toBe(true)
  expect(betaUpdate.scope!.version).not.toBe(initial.scope!.version)

  const updatedTiles = { ...tiles, '提瓦特-base0': { code: 'live2' } }
  await loadConfig({ tiles: updatedTiles, tilesBeta: updatedBeta })
  const formalUpdate = store.session!
  expect(betaUpdate.signal.aborted).toBe(true)
  expect(formalUpdate.scope!.version).not.toBe(betaUpdate.scope!.version)

  maintain.mockClear()
  await loadConfig({
    tiles: updatedTiles,
    tilesBeta: { ...updatedBeta, 'A:SIMULANKA:MAIN': { extend: '希穆兰卡-base', name: '新名称' } },
    editor: { quickInputSnippets: ['新模板'] },
  })
  expect(store.session).toBe(formalUpdate)
  expect(maintain).not.toHaveBeenCalled()
})

it('只有独立 Beta 地区、没有正式底图和提瓦特模板时仍建立私有缓存', async () => {
  await loadConfig({ tilesBeta })
  expect(store.session).toMatchObject({
    private: true,
    scope: { owner: 'user-11', version: expect.any(String) },
  })
  expect(maintain).toHaveBeenLastCalledWith(expect.anything(), store.session!.scope, undefined)
})

it('底图路径相同时，正式或 Beta 的发布标识仍可使私有瓦片换版', async () => {
  const release = (formal: string, beta: string) =>
    loadConfig({
      tiles: { '提瓦特-base0': { code: formal } },
      tilesBeta: { ...tilesBeta, '提瓦特-base0': { code: beta } },
    })
  await release('live', 'beta')
  const initial = store.session!
  await release('live2', 'beta')
  const next = store.session!
  expect(next.scope!.version).not.toBe(initial.scope!.version)
  await release('live2', 'beta2')
  expect(store.session!.scope!.version).not.toBe(next.scope!.version)
})

it('降权清理用户目录，公共会话忽略 Beta 版本，登出即时中止', async () => {
  access.hasBeta = false
  await flushPromises()
  const current = store.session!
  expect(current.scope).toEqual({ owner: 'public', version: expect.any(String) })
  expect(maintain).toHaveBeenLastCalledWith(expect.anything(), current.scope, 'user-11')
  maintain.mockClear()
  await loadConfig({
    tiles,
    tilesBeta: { ...tilesBeta, '希穆兰卡-base': { code: 'simulanka-beta2' } },
  })
  expect(store.session).toBe(current)
  expect(maintain).not.toHaveBeenCalled()
  user.isLogin = false
  expect(current.signal.aborted).toBe(true)
  expect(store.session).toBeNull()
})

it.each([
  ['缺少 Beta 瓦片配置', { tiles }],
  ['Beta 瓦片配置为空', { tiles, tilesBeta: {} }],
] as const)('%s时中止旧会话并切换到公共缓存', async (_label, raw) => {
  const current = store.session!
  expect(current.private).toBe(true)
  await loadConfig(raw)
  expect(current.signal.aborted).toBe(true)
  const scope = { owner: 'public', version: expect.any(String) }
  expect(maintain).toHaveBeenLastCalledWith(expect.anything(), scope, 'user-11')
  expect(store.session).toMatchObject({ private: false, scope })
})

it('快速切换时仅挂载最终账号，延迟的清理仍按顺序执行', async () => {
  const clean = Promise.withResolvers<void>()
  maintain.mockReturnValueOnce(clean.promise)
  user.isLogin = false
  user.info.id = 22
  user.isLogin = true
  await flushPromises()
  expect(store.session).toBeNull()
  clean.resolve()
  await vi.waitFor(() => expect(store.session?.scope?.owner).toBe('user-22'))
  expect(maintain).toHaveBeenCalledWith(expect.anything(), null, 'user-11')
})

it('没有有效底图或 OPFS 维护失败时仍以当前用户身份在线查看', async () => {
  await loadConfig({ tilesBeta: { 'A:SIMULANKA:MAIN': { extend: '不存在的模板' } } })
  expect(store.session).toMatchObject({ private: true, scope: null })
  maintain.mockRejectedValueOnce(new Error('OPFS 不可用'))
  await loadConfig({ tilesBeta })
  expect(store.session).toMatchObject({ private: true, scope: null })
  const current = store.session!
  onReady.mock.calls[0][0]()
  expect(current.signal.aborted).toBe(true)
  expect(store.session?.key).not.toBe(current.key)
})

it('固定 Cookie 的代理在独立 Beta 底图可用时仍跳过持久缓存', async () => {
  vi.stubEnv('TILE_PROXY_FIXED_COOKIE', 'true')
  await loadConfig({ tilesBeta })
  expect(maintain).toHaveBeenLastCalledWith(expect.anything(), null, undefined)
  expect(store.session).toMatchObject({ private: true, scope: null })
})
