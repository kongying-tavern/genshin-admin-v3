import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { USERAUTH_KEY } from '@/shared'
import { useUserStore } from '@/stores/user'

const showMessage = vi.hoisted(() => vi.fn())

vi.mock('element-plus', () => ({ ElMessage: showMessage }))
vi.mock('@/api/oauth', () => ({ default: { oauth: {} } }))
vi.mock('@/hooks', () => import('@/hooks/useFetch'))

it('登出时触发退出前回调并清除会话，无顶部提示', async ({ onTestFinished }) => {
  const store = useUserStore(createPinia())
  onTestFinished(() => {
    store.$dispose()
    localStorage.removeItem(USERAUTH_KEY)
  })
  store.auth = { userId: 1, accessToken: 'test-token', refreshToken: 'test-refresh' }
  store.info = { id: 1, username: 'test-user', roleId: 1 }
  await nextTick()
  expect(store.isLogin).toBe(true)
  expect(localStorage.getItem(USERAUTH_KEY)).toContain('test-token')

  const beforeLogout = vi.fn(() => store.isLogin)
  store.onBeforeLogout(beforeLogout)
  await store.logout()

  expect(beforeLogout).toHaveReturnedWith(true)
  expect(store.auth).toEqual({})
  expect(store.info).toBeNull()
  expect(store.isLogin).toBe(false)
  expect(localStorage.getItem(USERAUTH_KEY)).toBe('{}')
  expect(showMessage).not.toHaveBeenCalled()
})
