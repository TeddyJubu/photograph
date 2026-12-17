import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  use: { browserName: 'webkit', baseURL: 'http://127.0.0.1:1421' },
  webServer: {
    command: 'pnpm preview --host 127.0.0.1 --port 1421 --strictPort',
    url: 'http://127.0.0.1:1421',
  },
})
