import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { createPinia } from 'pinia'
import { resolveBridgeMode } from '@/ai/mode'
import Apis from '@/api/alova'
import { AppError } from '@/components'
import { WindowContext } from '@/components/AppWindow/core'
import { windowContextKey } from '@/components/AppWindow/hooks/windowWorkspace'
import { createLogger, createPWA, customPaint, ElementIcons } from '@/plugin'
import { router } from '@/router'
import { useArchiveStore, useBroadcastStore, useDadianStore, useUserStore } from '@/stores'
import { startMapEntitySync } from '@/stores/mapEntitySync/start'
import { Zip } from '@/utils/Zip'
import App from './App.vue'
// 与迁移前 Tailwind 的样式顺序保持一致：preflight/reset、工具类、主题覆盖
import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'
import './style/app.scss'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'

// 部分模块（如 stores/user.ts）直接引用全局 Apis，需在应用启动前挂载
Reflect.set(globalThis, 'Apis', Apis)

// 必须在 router / App.vue 清理 query 之前解析 AI 页面句柄模式
const bridgeMode = resolveBridgeMode()
if (bridgeMode.mode !== 'off') {
  document.documentElement.dataset.aiBridge = 'booting'
}

void (async () => {
  const container = '#app'

  try {
    if (!window.isSecureContext) throw new Error('网站处于非安全上下文中，Web 应用无法正常运行。')

    const pinia = createPinia()
    const app = createApp(App)
    const windows = new WindowContext()
    app
      .provide(windowContextKey, windows)
      .use(pinia)
      .use(createPWA())
      .use(createLogger())
      .use(customPaint())
      .use(ElementPlus, {
        locale: zhCn,
      })
      .use(ElementIcons)
      .use(router)
    useBroadcastStore().init()
    await Promise.all([
      router.isReady(),
      useUserStore()
        .init()
        .then(() => useArchiveStore(pinia).init()),
    ])
    app.mount(container)

    const dadianStore = useDadianStore(pinia)
    // 先给页面一次绘制机会，再并行加载归档和解压所用的 WASM。
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        void Zip.preloadWasm().catch(() => {
          // 真正解压时可重试预载失败的请求。
        })
        void dadianStore.init()
        app.runWithContext(startMapEntitySync)
      })
    })

    if (bridgeMode.mode !== 'off') {
      void import('@/ai/install')
        .then(({ installAiBridge }) =>
          installAiBridge({
            mode: bridgeMode.mode as 'read' | 'write',
            source: bridgeMode.source,
            pinia,
            windows: windows.reader,
          }),
        )
        .catch(err => {
          console.error('[AI] 页面句柄安装失败', err)
          document.documentElement.dataset.aiBridge = 'error'
        })
    }
  } catch (err) {
    if (bridgeMode.mode !== 'off') {
      document.documentElement.dataset.aiBridge = 'error'
    }
    const formatedError = err instanceof Error ? err : new Error(`${err}`)
    createApp(AppError, {
      error: formatedError,
    }).mount(container)
  }
})()
