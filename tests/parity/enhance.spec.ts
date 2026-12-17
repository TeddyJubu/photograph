import { expect, test } from '@playwright/test'
import { bundleIIFE, openLegacy } from './harness'
import type * as Runner from './enhance-runner'

declare const Enhance: typeof Runner

test('local Enhance matches the legacy grade across daylight, low light and foliage', async ({ page }) => {
  const { blocked } = await openLegacy(page)
  await page.addScriptTag({ content: await bundleIIFE('tests/parity/enhance-runner.ts', 'Enhance') })
  await page.evaluate(() => Enhance.compare())
  expect(blocked).toEqual([])
})
