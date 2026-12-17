import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { bundleIIFE, openLegacy } from './harness'
import type * as Runner from './masks-runner'

declare const MasksParity: typeof Runner

for (const mode of ['gl16', 'gl8'] as const) {
  test(`WebGL2 ${mode} automatic masks match the legacy editor byte for byte`, async ({ page }) => {
    test.setTimeout(120_000)
    const { blocked } = await openLegacy(page, mode === 'gl8' ? '8bit' : undefined)
    await page.addScriptTag({ content: await bundleIIFE('tests/parity/masks-runner.ts', 'MasksParity') })
    const portrait = readFileSync('public/samples/portrait.webp').toString('base64')
    const report = await page.evaluate(({ mode, portrait }) => MasksParity.compare(mode, portrait), { mode, portrait })

    expect(blocked).toEqual([])
    expect(report.masks).toBeGreaterThanOrEqual(25)
    expect(report.renders).toBeGreaterThanOrEqual(5)
    expect(report.differences).toEqual([])
    console.log(`WebGL2 ${mode} masks: ${report.masks} mask checks, ${report.renders} renders, ${report.pixels} pixels, RGBA RMSE 0`)
  })
}
