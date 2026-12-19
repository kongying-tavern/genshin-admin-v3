import type { Plugin } from 'vue'
import { Logger } from '@/utils/logger'
import { PageIPC } from '@/utils/worker'
import { describeServiceWorkerError } from '@/worker/service/utils/service-worker-logger'

const logger = new Logger('服务线程')

export type ServiceWorkerOutput = {
  action: 'log'
  value: { type: 'info' | 'error'; args: string[] }
} & {
  action: string
  value: unknown
}

/** 渐进式 Web 应用所需配置 */
export const createPWA = (): Plugin => ({
  install: async () => {
    if (!navigator.serviceWorker) {
      logger.warn('浏览器未提供 Service Worker，无法启用静态资源缓存')
      return
    }
    const port = {
      addEventListener: (...args: Parameters<MessagePort['addEventListener']>) => {
        navigator.serviceWorker.addEventListener(...args)
      },
      removeEventListener: (...args: Parameters<MessagePort['removeEventListener']>) => {
        navigator.serviceWorker.removeEventListener(...args)
      },
      postMessage: ((...args: Parameters<MessagePort['postMessage']>) => {
        navigator.serviceWorker.controller?.postMessage(...args)
      }) as MessagePort['postMessage'],
    }

    const ipc = new PageIPC<never, AppServiceWorker.EventMap>(port)
    navigator.serviceWorker.startMessages()

    ipc.on('log', (type, message) => {
      logger[type](message)
    })

    // Vue 不等待异步插件安装，注册错误需要在这里处理。
    try {
      await navigator.serviceWorker.register(
        import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/service.worker.js',
        { type: 'module' },
      )
      await navigator.serviceWorker.ready
    } catch (error) {
      logger.error(`注册 Service Worker 失败（${describeServiceWorkerError(error)}）`)
    }
  },
})
