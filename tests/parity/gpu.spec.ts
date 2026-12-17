import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { bundleIIFE, openLegacy } from './harness'
import type * as Runner from './gpu-runner'

declare const GpuParity: typeof Runner

for (const mode of ['gl16', 'gl8'] as const) {
  test(`WebGL2 ${mode} matches the legacy editor byte for byte`, async ({ page }) => {
    test.setTimeout(120_000)
    const { blocked } = await openLegacy(page, mode === 'gl8' ? '8bit' : undefined)
    await page.addScriptTag({ content: await bundleIIFE('tests/parity/gpu-runner.ts', 'GpuParity') })
    const sample = readFileSync('public/samples/beach-thumb.webp').toString('base64')
    const report = await page.evaluate(
      ({ src, mode }) => GpuParity.compare(src, mode),
      { src: `data:image/webp;base64,${sample}`, mode },
    )

    expect(blocked).toEqual([])
    expect(report.renders).toBeGreaterThan(28)
    expect(report.differences).toEqual([])
    console.log(`WebGL2 ${mode}: ${report.renders} renders, ${report.pixels} pixels, RGBA RMSE 0`)
  })
}
