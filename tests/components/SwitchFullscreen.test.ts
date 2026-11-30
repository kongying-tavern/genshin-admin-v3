import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ElMessage } from 'element-plus'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import SwitchFullscreen from '@/components/AppStateBar/components/SwitchFullscreen.vue'

vi.mock('element-plus', () => ({
  ElIcon: { template: '<span><slot /></span>' },
  ElMessage: { warning: vi.fn() },
}))

enableAutoUnmount(afterEach)

const restoreProperties: (() => void)[] = []
const stubProperty = (target: object, key: string, descriptor: PropertyDescriptor) => {
  const original = Object.getOwnPropertyDescriptor(target, key)
  Object.defineProperty(target, key, { ...descriptor, configurable: true })
  restoreProperties.push(() => {
    if (original) Object.defineProperty(target, key, original)
    else Reflect.deleteProperty(target, key)
  })
}

afterEach(() => {
  restoreProperties.splice(0).forEach(restore => restore())
  vi.clearAllMocks()
})

const root = document.documentElement
const mockFullscreen = (webkit = false) => {
  let currentElement: Element | null = null
  const changeEvent = webkit ? 'webkitfullscreenchange' : 'fullscreenchange'
  const changeFullscreen = (element: Element | null) => {
    currentElement = element
    root.dispatchEvent(new Event(changeEvent, { bubbles: true }))
  }

  const enter = vi.fn()
  const exit = vi.fn()
  if (!webkit) {
    enter.mockResolvedValue(undefined)
    exit.mockResolvedValue(undefined)
  }
  stubProperty(document, webkit ? 'webkitFullscreenEnabled' : 'fullscreenEnabled', { value: true })
  stubProperty(document, webkit ? 'webkitFullscreenElement' : 'fullscreenElement', {
    get: () => currentElement,
  })
  stubProperty(root, webkit ? 'webkitRequestFullscreen' : 'requestFullscreen', { value: enter })
  stubProperty(document, webkit ? 'webkitExitFullscreen' : 'exitFullscreen', { value: exit })
  return { changeFullscreen, enter, exit }
}

const mountButton = () => mount(SwitchFullscreen).get('button[aria-label="全屏"]')

describe('状态栏全屏按钮', () => {
  it('切换整个页面的全屏，并同步浏览器退出后的按下状态', async () => {
    const { changeFullscreen, enter, exit } = mockFullscreen()
    const button = mountButton()
    expect(button.attributes('aria-pressed')).toBe('false')

    await button.trigger('click')
    expect(enter).toHaveBeenCalledExactlyOnceWith({ navigationUI: 'hide' })
    changeFullscreen(root)
    await nextTick()
    expect(button.attributes('aria-pressed')).toBe('true')

    await button.trigger('click')
    expect(exit).toHaveBeenCalledExactlyOnceWith()
    changeFullscreen(null)
    await nextTick()
    expect(button.attributes('aria-pressed')).toBe('false')

    changeFullscreen(root)
    await nextTick()
    expect(button.attributes('aria-pressed')).toBe('true')
    changeFullscreen(null)
    await nextTick()
    expect(button.attributes('aria-pressed')).toBe('false')
  })

  it('通过 WebKit 接口切换，并在浏览器确认后更新状态', async () => {
    const { changeFullscreen, enter, exit } = mockFullscreen(true)
    const button = mountButton()
    await button.trigger('click')
    expect(enter).toHaveBeenCalledExactlyOnceWith()
    expect(button.attributes('aria-pressed')).toBe('false')

    root.dispatchEvent(new Event('webkitfullscreenerror', { bubbles: true }))
    expect(ElMessage.warning).toHaveBeenCalledWith('无法切换网页全屏')

    await button.trigger('click')
    changeFullscreen(root)
    await nextTick()
    expect(button.attributes('aria-pressed')).toBe('true')

    await button.trigger('click')
    expect(exit).toHaveBeenCalledExactlyOnceWith()
  })

  it('请求被拒绝时提示并允许重试', async () => {
    const { enter } = mockFullscreen()
    enter.mockRejectedValueOnce(new TypeError('拒绝全屏'))
    const button = mountButton()

    await button.trigger('click')
    await flushPromises()
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith('无法切换网页全屏')
    expect(button.attributes('aria-pressed')).toBe('false')

    await button.trigger('click')
    expect(enter).toHaveBeenCalledTimes(2)
  })

  it('浏览器未提供网页全屏接口时给出提示', async () => {
    const button = mountButton()
    await button.trigger('click')
    expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith('当前浏览器不支持网页全屏')
    expect(button.attributes('aria-pressed')).toBe('false')
  })
})
