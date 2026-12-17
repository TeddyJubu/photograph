import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { bundleIIFE, openLegacy } from './harness'
import type * as Runner from './raw-runner'

declare const RawParity: typeof Runner

for (const force of [undefined, '8bit'] as const) {
  const mode = force ? 'gl8' : 'gl16'
  test(`FlashRaw DNG matches the legacy ${mode} path offline`, async ({ page }) => {
    const wasm = new Set<string>()
    page.on('request', request => {
      const { pathname } = new URL(request.url())
      if (pathname.endsWith('.wasm')) wasm.add(pathname)
    })
    const { blocked } = await openLegacy(page, force, true)
    await page.addScriptTag({ content: await bundleIIFE('tests/parity/raw-runner.ts', 'RawParity') })
    const bytes = readFileSync('tests/fixtures/ramp.dng').toString('base64')
    const result = await page.evaluate(([data, opt]) => RawParity.compare(data, opt), [bytes, force] as const)
    expect(blocked).toEqual([])
    expect([...wasm]).toEqual(['/lib/flashraw/flashraw_simd.wasm'])
    expect(result.sizes).toEqual(force ? [] : [[192, 128], [96, 64]])
    expect(result.fallback).toEqual([192, 128])
    expect(result.renders).toBe(force ? 2 : 7)
    console.log(`DNG ${mode}: ${result.renders} renders, ${result.pixels} pixels, RGBA RMSE 0`)
  })
}
