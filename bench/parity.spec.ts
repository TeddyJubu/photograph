import { expect, test } from '@playwright/test'

// renderGLAsync must return the same bytes as renderGL, including when the
// next tile is queued before the previous readback resolves (renderTiled).
// Runs as an injected module script: WebKit can't import() from page.evaluate.
const CHECK = `
import { EngineSession } from '/engine/gl/engine.ts'
try {
  const c = new OffscreenCanvas(1200, 800)
  const x = c.getContext('2d')
  const g = x.createLinearGradient(0, 0, 1200, 800)
  g.addColorStop(0, '#123'); g.addColorStop(0.5, '#c84'); g.addColorStop(1, '#eef')
  x.fillStyle = g; x.fillRect(0, 0, 1200, 800)
  for (let i = 0; i < 400; i++) { x.fillStyle = 'hsl(' + (i * 37 % 360) + ' 70% 50%)'; x.fillRect(i * 13 % 1200, i * 29 % 800, 20, 12) }
  const bitmap = await createImageBitmap(c)
  const s = new EngineSession({ bitmap, w: 1200, h: 800 })
  Object.assign(s.recipe, { exposure: 0.6, contrast: 25, shadows: 30 })
  const tile = i => ({ scale: 1, sel: -1, seed: 0, longPx: 1200, tile: [(i % 2) * 0.5, Math.floor(i / 2) * 0.5, 0.5, 0.5] })
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i])
  const ids = [0, 1, 2, 3]
  const sync = ids.map(i => s.renderGL(600, 400, tile(i)))
  const serial = []
  for (const i of ids) serial.push(await s.renderGLAsync(600, 400, tile(i)))
  const piped = await Promise.all(ids.map(i => s.renderGLAsync(600, 400, tile(i))))
  s.dispose()
  window.__parity = {
    distinct: !same(sync[0], sync[3]),
    serial: serial.map((p, i) => same(p, sync[i])),
    piped: piped.map((p, i) => same(p, sync[i])),
  }
} catch (e) { window.__parity = { error: String(e) } }
`

test('async and pipelined readback match sync readback byte for byte', async ({ page }) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle') // the dev server may reload once after optimizing deps
  await page.addScriptTag({ type: 'module', content: CHECK })
  const result = await (await page.waitForFunction(() => (window as any).__parity)).jsonValue()
  expect(result).toEqual({
    distinct: true, // tiles differ, so a mix-up would be caught
    serial: [true, true, true, true],
    piped: [true, true, true, true],
  })
})
