import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4175'

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './node_modules/.tmp/playwright',
  use: {
    baseURL,
    browserName: 'chromium',
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'vite --config tests/e2e/vite.config.ts --host 127.0.0.1 --port 4175 --strictPort',
    url: `${baseURL}/tests/e2e/`,
  },
})
