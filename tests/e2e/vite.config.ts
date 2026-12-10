import { fileURLToPath } from 'node:url'
import Vue from '@vitejs/plugin-vue'
import UnoCSS from 'unocss/vite'
import AutoImport from 'unplugin-auto-import/vite'
import { defineConfig } from 'vite'
import { embeddedAssets, gitInfo, postcssPlugins } from '../../plugins/index.ts'

export default defineConfig({
  envDir: false,
  cacheDir: 'node_modules/.vite/e2e',
  define: {
    'import.meta.env.VITE_API_BASE': JSON.stringify('/__e2e_api'),
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) },
  },
  plugins: [
    embeddedAssets(),
    gitInfo(),
    ...UnoCSS(),
    Vue(),
    AutoImport({ imports: ['vue', '@vueuse/core', 'vue-router'], dts: false }),
  ],
  css: { postcss: { plugins: postcssPlugins() } },
  optimizeDeps: { entries: ['tests/e2e/index.html'] },
})
