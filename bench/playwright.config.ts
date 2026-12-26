// Profiling-only config: kept out of the normal test run (testDir is bench/).
// Run: ./node_modules/.bin/vite build && ./node_modules/.bin/playwright test -c bench
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: 'profile.spec.ts',
  timeout: 240_000,
  workers: 1,
  reporter: 'list',
  use: { browserName: 'webkit', baseURL: 'http://127.0.0.1:1422', viewport: { width: 1440, height: 900 } },
  webServer: {
    command: './node_modules/.bin/vite preview --host 127.0.0.1 --port 1422 --strictPort',
    cwd: '..',
    url: 'http://127.0.0.1:1422',
  },
})
