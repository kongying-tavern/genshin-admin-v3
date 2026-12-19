import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import { createPWA } from '@/plugin/createPWA'
import { Logger } from '@/utils/logger'

afterEach(() => {
  Logger.logsCache = []
  vi.unstubAllGlobals()
})

describe('Service Worker 注册诊断', () => {
  it('浏览器缺少接口时记录原因', () => {
    vi.stubGlobal('navigator', {})
    createApp({}).use(createPWA())
    expect(Logger.logsCache.at(-1)?.args.at(-1)).toContain('浏览器未提供 Service Worker')
  })

  it('捕获注册失败，保留异常类型和建议，去掉带参数的脚本地址', async () => {
    const serviceWorker = {
      addEventListener: vi.fn(),
      startMessages: vi.fn(),
      register: vi
        .fn()
        .mockRejectedValue(new DOMException('/sw.js?token=private', 'SecurityError')),
    }
    vi.stubGlobal('navigator', { serviceWorker })
    createApp({}).use(createPWA())
    await vi.waitFor(() => {
      const log = Logger.logsCache.at(-1)
      expect(log?.type).toBe('error')
      expect(log?.args.at(-1)).toBe(
        '注册 Service Worker 失败（SecurityError，请检查浏览器的站点权限）',
      )
    })
  })
})
