import type { Plugin } from 'vite'

export const appVersion = (version: string, buildId: string): Plugin => ({
  name: 'app-version',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: JSON.stringify({ version, buildId }),
    })
  },
})
