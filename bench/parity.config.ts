// Readback parity in real WebKit WebGL: sync vs async vs pipelined async.
// Run: ./node_modules/.bin/playwright test -c bench/parity.config.ts
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: 'parity.spec.ts',
  timeout: 60_000,
  reporter: 'list',
  use: { browserName: 'webkit', baseURL: 'http://127.0.0.1:1423' },
  webServer: {
    command: './node_modules/.bin/vite --host 127.0.0.1 --port 1423 --strictPort',
    cwd: '..',
    url: 'http://127.0.0.1:1423',
  },
})
