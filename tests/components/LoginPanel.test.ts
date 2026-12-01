import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ElButton, ElDivider, ElForm, ElFormItem, ElInput } from 'element-plus'
import { afterEach, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import LoginPanel from '@/components/AppLogin/components/LoginPanel.vue'

const login = vi.hoisted(() => vi.fn())

vi.mock('@/stores', () => ({ useUserStore: () => ({ isLogin: false, login }) }))
vi.mock('@/hooks', async () => ({
  ...(await import('@/hooks/useFetch')),
  useCountDown: () => ({ count: ref(0), set: vi.fn() }),
}))

enableAutoUnmount(afterEach)

it('在登录按钮下方显示错误，重试时清除并在成功后关闭表单', async () => {
  const retry = Promise.withResolvers<{ message: string }>()
  login.mockRejectedValueOnce(new Error('Bad credentials')).mockReturnValueOnce(retry.promise)

  const wrapper = mount(LoginPanel, {
    attachTo: document.body,
    props: { isRegister: false },
    global: {
      components: { ElButton, ElDivider, ElForm, ElFormItem, ElInput },
      stubs: { WinDialogTitleBar: true },
    },
  })
  const button = wrapper.get('form button.el-button--primary')
  const alert = '[role="alert"]'

  await wrapper.get('input[type="text"]').setValue('test-user')
  await wrapper.get('input[type="password"]').setValue('test-password')
  expect(wrapper.find(alert).exists()).toBe(false)

  await button.trigger('click')
  await flushPromises()

  const error = wrapper.get(alert)
  expect(error.text()).toBe('账号或密码错误')
  expect(button.element.parentElement?.nextElementSibling).toBe(error.element)
  expect(wrapper.emitted('close')).toBeUndefined()
  expect(document.querySelector('.el-message')).toBeNull()

  await button.trigger('click')
  await flushPromises()
  expect(wrapper.find(alert).exists()).toBe(false)

  retry.resolve({ message: '服务端提示' })
  await flushPromises()

  expect(wrapper.find(alert).exists()).toBe(false)
  expect(wrapper.emitted('close')).toEqual([[]])
  expect(wrapper.emitted('success')).toEqual([[]])
  expect(document.querySelector('.el-message')).toBeNull()
})
