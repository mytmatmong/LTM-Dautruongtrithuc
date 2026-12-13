import { defineConfig } from '@playwright/test'

const devPort = process.env.ARENA_E2E_DEV_PORT ?? '5173'
const previewPort = process.env.ARENA_E2E_PREVIEW_PORT ?? '4173'
const devOrigin = 'http://127.0.0.1:' + devPort
const previewOrigin = 'http://127.0.0.1:' + previewPort

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: devOrigin, browserName: 'chromium' },
  webServer: [
    { command: 'npm run dev -- --port ' + Number(devPort), url: devOrigin, reuseExistingServer: false },
    { command: 'npm run preview -- --host 127.0.0.1 --port ' + Number(previewPort) + ' --strictPort',
      url: previewOrigin, reuseExistingServer: false },
  ],
})
