import type { Plugin, ProxyOptions } from 'vite'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import BaseSSL from '@vitejs/plugin-basic-ssl'
import Vue from '@vitejs/plugin-vue'
import { simpleGit } from 'simple-git'
import AutoImport from 'unplugin-auto-import/vite'
import UnoCSS from 'unocss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { areaTagEditor } from './plugins/area-tag-editor.ts'
import { injectAssetsManifest, postcssPlugins } from './plugins/index.ts'
import { appEnvDefaults, loadValidatedEnv } from './plugins/validate-env.ts'

export default defineConfig(async configEnv => {
  const envDir = import.meta.dirname
  const ENV = loadValidatedEnv(configEnv, envDir)
  const appEnvDefines = Object.fromEntries(
    Object.keys(appEnvDefaults).map(key => [`import.meta.env.${key}`, JSON.stringify(ENV[key])]),
  )
  const git = simpleGit()

  const proxy: Record<string, ProxyOptions> = ENV.VITE_API_PROXY_TARGET
    ? {
        [ENV.VITE_API_BASE]: {
          target: ENV.VITE_API_PROXY_TARGET,
          changeOrigin: true,
          rewrite: path => path.replace(new RegExp(`${ENV.VITE_API_BASE}`), ''),
        },
      }
    : {}

  const tileProxyBase =
    configEnv.command === 'serve' && !configEnv.isPreview && ENV.VITE_ASSETS_BASE
      ? '/__tile_proxy'
      : ''
  const tileCookie = tileProxyBase && ENV.TILE_PROXY_COOKIE?.trim()
  const tileProxy: Record<string, ProxyOptions> = {}
  if (tileProxyBase) {
    const upstream = new URL(ENV.VITE_ASSETS_BASE)
    tileProxy[
      `^${tileProxyBase}/tiles_[^/?]+/-?\\d+/-?\\d+_-?\\d+\\.[a-zA-Z0-9][\\w.-]*(?:\\?|$)`
    ] = {
      target: upstream.origin + upstream.pathname,
      changeOrigin: true,
      rewrite: requestPath => requestPath.slice(tileProxyBase.length),
      headers: tileCookie ? { cookie: tileCookie } : undefined,
      bypass(req) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return false
        if (!tileCookie) return

        // 服务端配置的 Cookie 只用于本机访问，防止其他来源借用该凭据。
        const { host = '', origin, 'sec-fetch-site': site } = req.headers
        const address = req.socket.remoteAddress
        if (
          (address !== '127.0.0.1' && address !== '::1' && address !== '::ffff:127.0.0.1')
          || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)
          || (origin && origin !== `http://${host}` && origin !== `https://${host}`)
          || (site && site !== 'same-origin' && site !== 'none')
        ) {
          return false
        }
      },
    }
  }

  const plugins: Plugin[] = [
    areaTagEditor(),
    injectAssetsManifest(),
    // 返回的是插件数组，需要展开
    ...UnoCSS(),
    Vue({
      script: {
        defineModel: true,
      },
      template: {
        compilerOptions: {
          comments: false,
        },
      },
    }),
    AutoImport({
      imports: ['vue', '@vueuse/core', 'vue-router'],
      dts: 'types/auto-imports.d.ts',
    }),
    VitePWA({
      devOptions: {
        enabled: true,
        type: 'module',
        resolveTempFolder: () => 'temp/dev-dist',
      },
      injectRegister: false,
      manifest: false,
      injectManifest: {
        injectionPoint: undefined,
      },
      srcDir: 'src/worker/service',
      filename: 'service.worker.ts',
      strategies: 'injectManifest',
      registerType: 'autoUpdate',
    }),
  ]

  if (ENV.VITE_HTTPS === '1') {
    plugins.push(
      BaseSSL({
        name: 'test',
      }),
    )
  }

  const COMMIT_BRANCH = await git.revparse(['--abbrev-ref', 'HEAD'])
  const COMMIT_HASH = await git.revparse(['--short', 'HEAD'])

  const packageJSON = await fs.readFile('package.json', { encoding: 'utf8' })
  const VERSION = JSON.parse(packageJSON).version as string
  const BUILD_ID = configEnv.command === 'build' ? randomUUID() : ''

  plugins.push({
    name: 'app-version',
    apply: 'build',
    generateBundle: {
      // 在 HTML 的首屏资源清单生成后输出版本文件，避免参与预加载。
      order: 'post',
      handler() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ version: VERSION, buildId: BUILD_ID }),
        })
      },
    },
  })

  return {
    envDir,
    define: {
      ...appEnvDefines,

      // el-tree-select 内部的 option 组件依赖选项式 API 的 extends 继承 ElOption 的 render，
      // 关闭后会出现 "Component is missing template or render function" 警告且树节点渲染为空白，故必须开启
      __VUE_OPTIONS_API__: true,

      // 在生产环境中关闭 devtools 支持
      __VUE_PROD_DEVTOOLS__: false,

      // 禁用生产版本中水合不匹配的详细警告以优化
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,

      'import.meta.env.APP_VERSION': JSON.stringify(VERSION),
      'import.meta.env.APP_BUILD_ID': JSON.stringify(BUILD_ID),
      'import.meta.env.APP_BRANCH': JSON.stringify(COMMIT_BRANCH),
      'import.meta.env.APP_COMMIT_HASH': JSON.stringify(COMMIT_HASH),
      'import.meta.env.TILE_PROXY_BASE': JSON.stringify(tileProxyBase),
      'import.meta.env.TILE_PROXY_FIXED_COOKIE': Boolean(tileCookie),
    },

    server: {
      host: '0.0.0.0',
      port: 9000,
      cors: true,
      proxy: { ...tileProxy, ...proxy },
    },

    preview: {
      host: '0.0.0.0',
      port: 13101,
      cors: true,
      proxy,
    },

    build: {
      rollupOptions: {
        output: {
          // Rolldown 不再支持 `manualChunks` 的对象写法，改用 `codeSplitting.groups`。
          // 先声明的分组优先级更高，因此把会被其他包依赖的公共包（如 vue）放在最前面。
          codeSplitting: {
            groups: [
              { name: 'vue', test: /node_modules[\\/](?:vue|vue-router|pinia)[\\/]/ },
              {
                name: 'element-plus-icons',
                test: /node_modules[\\/]@element-plus[\\/]icons-vue[\\/]/,
              },
              { name: 'element-plus', test: /node_modules[\\/]element-plus[\\/]/ },
              { name: 'deck', test: /node_modules[\\/]deck\.gl[\\/]/ },
              { name: 'dexie', test: /node_modules[\\/]dexie[\\/]/ },
              { name: 'rxjs', test: /node_modules[\\/]rxjs[\\/]/ },
              { name: 'antv-pattern', test: /node_modules[\\/]@antv[\\/]g-pattern[\\/]/ },
              { name: 'antv-g2', test: /node_modules[\\/]@antv[\\/]g2[\\/]/ },
              { name: 'antv-g6', test: /node_modules[\\/]@antv[\\/]g6[\\/]/ },
              { name: 'antv-s2', test: /node_modules[\\/]@antv[\\/]s2[\\/]/ },
              {
                name: 'tiptap',
                test: /node_modules[\\/]@tiptap[\\/](?:core|extension-text-align|starter-kit|vue-3)[\\/]/,
              },
              { name: 'vueuse', test: /node_modules[\\/]@vueuse[\\/](?:core|rxjs)[\\/]/ },
            ],
          },
        },
      },
    },

    resolve: {
      alias: [
        {
          find: /^@\//,
          replacement: `${path.resolve(import.meta.dirname, 'src')}/`,
        },
      ],
    },

    css: {
      // 嵌套必须在 Vue 的 scoped 编译之前拍平，否则 :deep() 会退化成后代选择器。
      // 详见 plugins/postcss.ts 与 tests/style/scoped-deep.test.ts。
      postcss: {
        plugins: postcssPlugins(),
      },
    },

    plugins,

    optimizeDeps: {
      // 在启动时预打包这些仅被 Web Worker 动态引用的依赖，
      // 避免运行时首次加载 worker 时触发重新优化导致整页刷新
      include: ['socket.io-client', '7z-wasm'],
    },
  }
})
