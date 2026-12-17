import { expect, test } from '@playwright/test'
import { bundleIIFE, openLegacy } from './harness'
import type * as Runner from './raw-gpu-runner'

declare const RawGpuParity: typeof Runner

test('WebGL2 RAW gl16 matches the legacy editor byte for byte in WebKit', async ({ page }) => {
  test.setTimeout(120_000)
  const { blocked } = await openLegacy(page)
  await page.addScriptTag({ content: await bundleIIFE('tests/parity/raw-gpu-runner.ts', 'RawGpuParity') })
  const report = await page.evaluate(() => RawGpuParity.compare())

  expect(blocked).toEqual([])
  expect(report.differences).toEqual([])
  expect(report.orientations).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  expect(report.downsample).toHaveLength(8)
  expect(report.downsample.every(entry => entry.taps)).toBe(true)
  expect(report.headroom.aboveWhite).toBeGreaterThan(0)
  expect(report.headroom.max).toBeGreaterThanOrEqual(4)
  expect(report.headroom.changed).toBeGreaterThanOrEqual(16)
  expect(report.renders).toBeGreaterThanOrEqual(18)
  console.log(
    `RAW gl16: ${report.renders} renders, ${report.pixels} pixels, RGBA RMSE 0, ` +
    `headroom max ${report.headroom.max} over ${report.headroom.changed} clipped-vs-recovered pixels`,
  )
})
