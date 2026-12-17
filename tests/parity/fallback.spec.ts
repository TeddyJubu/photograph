import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { build } from 'vite'
import type * as Runner from './runner'

declare const Parity: typeof Runner

test('Canvas 2D matches the legacy editor byte for byte', async ({ page }) => {
  // Expose the closure in memory instead of starting the legacy UI, library and sample jobs.
  const html = readFileSync('index.html', 'utf8')
  expect(html.match(/^boot\(\);$/gm)).toHaveLength(1)
  const reference = html.replace(/^boot\(\);$/m, 'window.legacy = { cpuRender, newP, LOOKS, S };')
  const url = 'http://legacy.test/'
  await page.route('**/*', route => route.request().url() === url
    ? route.fulfill({ contentType: 'text/html', body: reference })
    : route.abort())
  await page.addInitScript(() => localStorage.setItem('lumens.force', JSON.stringify('2d')))
  await page.goto(url)

  // Run both sides in the same WebKit runtime, without shipping test hooks in the app.
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'error',
    build: {
      write: false, target: 'safari16.4', minify: false,
      lib: { entry: 'tests/parity/runner.ts', name: 'Parity', formats: ['iife'] },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!('output' in bundle)) throw new Error('Expected a parity test bundle')
  await page.addScriptTag({ content: bundle.output[0].code })
  const sample = readFileSync('public/samples/beach-thumb.webp').toString('base64')
  const report = await page.evaluate(src => Parity.compare(src), `data:image/webp;base64,${sample}`)

  expect(report.looks).toEqual(report.referenceLooks)
  expect(report.looks.length).toBeGreaterThan(1)
  expect(report.differences).toEqual([])
  console.log(`Canvas 2D: ${report.renders} renders, ${report.pixels} pixels, RGBA RMSE 0`)
})
