// Shared Browserbase harness for QA runs. Connects to a cloud Browserbase
// session over CDP using playwright-core (no local browser binaries needed).
//
// Usage from a scenario script:
//   import { withBrowser, screenshot } from './lib.mjs'
//   await withBrowser({ width: 1440, height: 900 }, async ({ page, shot }) => {
//     await page.goto(process.env.QA_URL)
//     await shot('home-desktop')
//   })
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'

const ENV_PATH = process.env.BROWSERBASE_ENV || `${process.env.HOME}/.config/browserbase/env`
const API = 'https://api.browserbase.com/v1'

async function apiKey() {
  const key = process.env.BROWSERBASE_API_KEY
  if (key) return key
  const raw = await readFile(ENV_PATH, 'utf8')
  const line = raw.split('\n').find(item => item.trim().startsWith('BROWSERBASE_API_KEY='))
  if (!line) throw new Error(`BROWSERBASE_API_KEY not found in ${ENV_PATH}`)
  return line.slice(line.indexOf('=') + 1).trim().replace(/^['"]|['"]$/g, '')
}

async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      'X-BB-API-Key': await apiKey(),
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  })
  if (!res.ok) throw new Error(`Browserbase ${init.method || 'GET'} ${path} -> ${res.status}: ${await res.text()}`)
  return res.json()
}

export async function withBrowser(
  options,
  run,
) {
  const { width = 1440, height = 900, keepAlive = false, outDir = 'qa-artifacts', prefix = 'shot' } = options
  const session = await api('/sessions', {
    method: 'POST',
    body: JSON.stringify({
      browserSettings: { viewport: { width, height } },
      ...(keepAlive ? { keepAlive: true } : {}),
    }),
  })
  await mkdir(outDir, { recursive: true })
  const browser = await chromium.connectOverCDP(session.connectUrl)
  const context = browser.contexts()[0]
  // Localtunnel (used to expose the local build) shows an interstitial unless
  // this header is present.
  await context.setExtraHTTPHeaders({ 'bypass-tunnel-reminder': '1' })
  const page = context.pages()[0] ?? await context.newPage()
  await page.setViewportSize({ width, height })
  let count = 0
  const shots = []
  const shot = async (name, opts = {}) => {
    count += 1
    const file = resolve(outDir, `${prefix}-${String(count).padStart(2, '0')}-${name}.png`)
    await page.screenshot({ path: file, fullPage: Boolean(opts.fullPage) })
    shots.push(file)
    return file
  }
  const consoleErrors = []
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
  page.on('pageerror', error => consoleErrors.push(String(error)))
  try {
    return await run({ page, context, session, shot, shots, consoleErrors, baseUrl: process.env.QA_URL })
  } finally {
    await browser.close().catch(() => {})
    if (!keepAlive) {
      await api(`/sessions/${session.id}`, { method: 'DELETE' }).catch(() => {})
    }
  }
}

export async function writeReport(name, data, outDir = 'qa-artifacts') {
  await mkdir(outDir, { recursive: true })
  const file = resolve(outDir, name)
  await writeFile(file, JSON.stringify(data, null, 2))
  return file
}
