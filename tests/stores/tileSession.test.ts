import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { useTileSessionStore } from '@/stores/tileSession'

const user = reactive({ isLogin: true, info: { id: 11 } })
const access = reactive({ hasBeta: true })
const betaConfig: DTO.DadianJSON = { tilesBeta: { '提瓦特-base0': { code: 'beta' } } }
const config = reactive({ raw: betaConfig, tileVersions: { formal: 'live', beta: 'beta' } })
const maintain = vi.hoisted(() => vi.fn<() => Promise<void>>())
const onReady = vi.hoisted(() => vi.fn<(_: () => void) => () => void>())

vi.mock('@/stores/user', () => ({ useUserStore: () => user }))
vi.mock('@/stores/access', () => ({ useAccessStore: () => access }))
vi.mock('@/stores/dadian', () => ({ useDadianStore: () => config }))
vi.mock('@/packages/map/src/utils/tileCache', () => ({ maintainTileCache: maintain }))
vi.mock('@/packages/map/src/utils/tileServiceWorker', () => ({ onTileWorkerReady: onReady }))

let store: ReturnType<typeof useTileSessionStore>

beforeEach(() => {
  vi.stubEnv('VITE_ASSETS_BASE', 'https://assets.example.test')
  setActivePinia(createPinia())
  user.isLogin = true
  user.info.id = 11
  access.hasBeta = true
  config.raw = betaConfig
  config.tileVersions.formal = 'live'
  config.tileVersions.beta = 'beta'
  maintain.mockReset().mockResolvedValue(undefined)
  onReady.mockReset().mockReturnValue(() => {})
  store = useTileSessionStore()
})

afterEach(() => {
  store.$dispose()
  vi.unstubAllEnvs()
})

it('Beta 作用域按用户和两套版本组成，切号时先丢弃旧图层再等待目录清理', async () => {
  await flushPromises()
  const a = store.session!
  expect(a.scope).toEqual({ owner: 'user-11', version: '["live","beta"]' })
  const cleanup = Promise.withResolvers<void>()
  maintain.mockReturnValueOnce(cleanup.promise)
  user.info.id = 22
  expect(a.signal.aborted).toBe(true)
  expect(store.session).toBeNull()
  await flushPromises()
  expect(maintain).toHaveBeenLastCalledWith(
    expect.anything(),
    { owner: 'user-22', version: '["live","beta"]' },
    'user-11',
  )
  cleanup.resolve()
  await flushPromises()
  const b = store.session!
  expect(b.key).not.toBe(a.key)
  expect(b.scope?.owner).toBe('user-22')
  config.tileVersions.formal = 'live2'
  await flushPromises()
  expect(b.signal.aborted).toBe(true)
  expect(store.session?.scope?.version).toBe('["live2","beta"]')
})

it('降权清理用户目录，公共会话只随正式版本变化，登出即时中止', async () => {
  await flushPromises()
  access.hasBeta = false
  await flushPromises()
  expect(maintain).toHaveBeenLastCalledWith(
    expect.anything(),
    { owner: 'public', version: '["live"]' },
    'user-11',
  )
  const current = store.session!
  config.tileVersions.beta = 'beta2'
  await flushPromises()
  expect(store.session).toBe(current)
  user.isLogin = false
  expect(current.signal.aborted).toBe(true)
  expect(store.session).toBeNull()
})

it.each([
  ['缺少 Beta 瓦片配置', {}],
  ['Beta 瓦片配置为空', { tilesBeta: {} }],
] as const)('%s时中止旧会话并切换到公共缓存', async (_label, raw) => {
  await flushPromises()
  const current = store.session!
  expect(current.private).toBe(true)

  config.raw = raw
  expect(current.signal.aborted).toBe(true)
  expect(store.session).toBeNull()
  await flushPromises()

  const scope = { owner: 'public', version: '["live"]' }
  expect(maintain).toHaveBeenLastCalledWith(expect.anything(), scope, 'user-11')
  expect(store.session).toMatchObject({ private: false, scope })
})

it('快速切换时仅挂载最终账号，延迟的清理仍按顺序执行', async () => {
  await flushPromises()
  const clean = Promise.withResolvers<void>()
  maintain.mockReturnValueOnce(clean.promise)
  user.isLogin = false
  user.info.id = 22
  user.isLogin = true
  await flushPromises()
  expect(store.session).toBeNull()
  clean.resolve()
  await flushPromises()
  expect(maintain).toHaveBeenCalledWith(expect.anything(), null, 'user-11')
  expect(store.session?.scope?.owner).toBe('user-22')
})

it('配有 Beta 瓦片但缺少版本或 OPFS 维护失败时仍以当前用户身份在线查看', async () => {
  config.raw = { tilesBeta: { 'T:T': { code: 'beta' } } }
  config.tileVersions.beta = ''
  await flushPromises()
  expect(store.session).toMatchObject({ private: true, scope: null })
  maintain.mockRejectedValueOnce(new Error('OPFS 不可用'))
  config.tileVersions.beta = 'beta2'
  await flushPromises()
  expect(store.session).toMatchObject({ private: true, scope: null })
  const current = store.session!
  onReady.mock.calls[0][0]()
  expect(current.signal.aborted).toBe(true)
  expect(store.session?.key).not.toBe(current.key)
})
