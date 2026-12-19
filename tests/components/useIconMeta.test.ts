import type { IconVo } from '@/api/alova/globals'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { useIconMeta } from '@/pages/pageIconManager/hooks/useIconMeta'

const fetchImage = vi.fn<typeof fetch>()
const close = vi.fn()
const decode = vi.fn(async () => ({ width: 40, height: 60, close }))
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  scope = effectScope()
  vi.stubEnv('ASSET_PROXY_BASE', '/__asset_proxy')
  vi.stubEnv('VITE_ASSETS_BASE', 'https://assets.example.test')
  vi.stubGlobal('fetch', fetchImage.mockReset())
  vi.stubGlobal('createImageBitmap', decode.mockReset())
  close.mockClear()
})

afterEach(() => {
  scope.stop()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('图标预览信息', () => {
  it('按当前变体读取尺寸并释放位图，不修改提交给后端的地址', async () => {
    const icon = ref<IconVo>({
      id: 35,
      url: 'https://assets.example.test/icons/35.png',
      urlVariants: { active: 'images/active.png' },
    })
    const variant = ref('')
    fetchImage.mockResolvedValueOnce(new Response('abc')).mockResolvedValueOnce(new Response('ab'))
    const preview = scope.run(() => useIconMeta(icon, variant))!
    await flushPromises()
    expect(preview.src.value).toBe('/__asset_proxy/icons/35.png')
    expect(fetchImage.mock.calls[0][0]).toBe(preview.src.value)
    expect(preview.meta.value).toEqual({ dimensions: '40 x 60', byteLength: 3 })

    variant.value = 'active'
    await flushPromises()
    expect(preview.src.value).toBe('/__asset_proxy/images/active.png')
    expect(fetchImage.mock.calls[1][0]).toBe(preview.src.value)
    expect(preview.meta.value?.byteLength).toBe(2)
    expect(close).toHaveBeenCalledTimes(2)
    expect(icon.value.url).toBe('https://assets.example.test/icons/35.png')
    expect(icon.value.urlVariants?.active).toBe('images/active.png')
  })

  it('显示 HTTP 状态，不解码错误页，旧请求晚到也不覆盖当前错误', async () => {
    const pending = Promise.withResolvers<Response>()
    fetchImage
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(new Response('错误页', { status: 404 }))
    const icon = ref<IconVo>({ url: 'icons/1.png' })
    const preview = scope.run(() => useIconMeta(icon))!
    icon.value = { url: 'icons/2.png' }
    await flushPromises()
    expect(fetchImage.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(decode).not.toHaveBeenCalled()
    pending.reject(new TypeError('旧请求失败'))
    await flushPromises()
    expect(preview.error.value).toContain('HTTP 404')
    expect(preview.isLoading.value).toBe(false)
    expect(preview.meta.value).toBeUndefined()
  })

  it('区分网络和解码异常，错误提示不含地址或签名', async () => {
    const secret = 'https://assets.example.test/icons/3.png?signature=secret'
    fetchImage
      .mockRejectedValueOnce(new TypeError(secret))
      .mockResolvedValueOnce(new Response('bad'))
    decode.mockRejectedValueOnce(new Error(secret))
    const icon = ref<IconVo>({ url: secret })
    const preview = scope.run(() => useIconMeta(icon))!
    await flushPromises()
    expect(preview.error.value).toContain('网络')
    expect(preview.error.value).not.toContain('secret')
    icon.value = { url: 'icons/4.png' }
    await flushPromises()
    expect(preview.error.value).toBe('图片解码失败')
  })
})
