import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { newRecipe, type Recipe } from '../../src/engine/model/recipe'
import { bundleIIFE, openLegacy } from './harness'
import type * as Runner from './runner'

declare const Parity: typeof Runner
declare const legacy: { newP(): Recipe & { frame: unknown; text: unknown } }

test('Canvas 2D matches the legacy editor byte for byte', async ({ page }) => {
  // Expose the closure in memory instead of starting the legacy UI, library and sample jobs.
  const { blocked } = await openLegacy(page, '2d')
  const defaults = await page.evaluate(() => {
    const { frame, text, ...renderRecipe } = legacy.newP()
    return renderRecipe
  })
  expect(newRecipe()).toEqual(defaults)

  // Run both sides in the same WebKit runtime, without shipping test hooks in the app.
  await page.addScriptTag({ content: await bundleIIFE('tests/parity/runner.ts', 'Parity') })
  const sample = readFileSync('public/samples/beach-thumb.webp').toString('base64')
  const report = await page.evaluate(src => Parity.compare(src), `data:image/webp;base64,${sample}`)

  expect(blocked).toEqual([])
  expect(report.looks).toEqual(report.referenceLooks)
  expect(report.looks.length).toBeGreaterThan(1)
  expect(report.differences).toEqual([])
  console.log(`Canvas 2D: ${report.renders} renders, ${report.pixels} pixels, RGBA RMSE 0`)
})
