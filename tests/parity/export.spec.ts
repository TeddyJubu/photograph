import { expect, test } from '@playwright/test'
import { bundleIIFE, openLegacy } from './harness'
import type * as Runner from './export-runner'

declare const ExportParity: typeof Runner

for (const mode of ['gl16', 'gl8'] as const) {
  test(`WebGL2 ${mode} frames, text, tiles and export sizing match the legacy editor byte for byte`, async ({ page }) => {
    test.setTimeout(120_000)
    const { blocked } = await openLegacy(page, mode === 'gl8' ? '8bit' : undefined)
    await page.addScriptTag({ content: await bundleIIFE('tests/parity/export-runner.ts', 'ExportParity') })
    const report = await page.evaluate(mode => ExportParity.compare(mode), mode)

    expect(blocked).toEqual([])
    expect(report.differences).toEqual([])
    expect(report.frames).toBeGreaterThanOrEqual(16)
    expect(report.tiles).toBeGreaterThanOrEqual(4)
    expect(report.textLayers).toBeGreaterThanOrEqual(6)
    expect(report.progress).toEqual({ small: [1], multi: [0.5, 1] })
    expect(report.cancellations).toBeGreaterThanOrEqual(2)
    expect(report.sizing).toBeGreaterThanOrEqual(12)
    expect(report.glProbe).toBeGreaterThan(0)
    expect(report.immutability).toBe(true)
    console.log(
      `WebGL2 ${mode} export: ${report.frames} frame/text checks, ${report.tiles} tiled renders, ` +
      `${report.sizing} sizing checks, ${report.pixels} pixels, RGBA RMSE 0`,
    )
  })
}
