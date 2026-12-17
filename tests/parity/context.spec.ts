import { expect, test } from '@playwright/test'
import type * as EngineModule from '../../src/engine/gl/engine'
import type * as ModelModule from '../../src/engine/model/recipe'
import { bundleIIFE } from './harness'

declare const Engine: typeof EngineModule
declare const Model: typeof ModelModule

test('restoring a lost WebGL context re-uploads the source, LUT and masks', async ({ page }) => {
  await page.addScriptTag({ content: await bundleIIFE('src/engine/gl/engine.ts', 'Engine') })
  await page.addScriptTag({ content: await bundleIIFE('src/engine/model/recipe.ts', 'Model') })
  const result = await page.evaluate(async () => {
    const bitmap = document.createElement('canvas')
    const w = bitmap.width = 71, h = bitmap.height = 49
    const ctx = bitmap.getContext('2d')!
    ctx.fillStyle = '#385ca2'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#fac754'
    ctx.fillRect(0, 0, 29, 17)
    const canvas = document.createElement('canvas')
    const session = new Engine.EngineSession({ bitmap, w, h }, undefined, canvas)
    const once = (type: string) => new Promise<Event>(resolve => {
      canvas.addEventListener(type, resolve, { once: true })
    })
    try {
      session.recipe.look = 'paper'
      session.recipe.curve.r = [[0, 0], [0.5, 0.8], [1, 1]]
      session.recipe.dehaze = 35
      const brush = Model.newMask('brush')
      brush.raster = new Uint8Array(768 * 768).fill(255, 0, 768 * 384)
      brush.adj.exposure = -0.5
      session.recipe.masks.push(brush)
      const before = session.renderGL(w, h)
      const gl = canvas.getContext('webgl2')!
      const extension = gl.getExtension('WEBGL_lose_context')
      if (!extension) throw new Error('WebKit requires WEBGL_lose_context for the recovery test')
      const lost = once('webglcontextlost')
      extension.loseContext()
      const event = await lost
      if (!event.defaultPrevented) throw new Error('The session did not request restoration')
      let rejected = false
      try { session.renderGL(w, h) } catch (error) {
        rejected = error instanceof Error && error.message.includes('context is lost')
      }
      const restored = once('webglcontextrestored')
      await new Promise<void>(resolve => setTimeout(resolve, 0))
      extension.restoreContext()
      await restored
      const after = session.renderGL(w, h)
      return {
        rejected,
        nonblank: before[0] !== before[before.length - 4],
        firstDifference: after.findIndex((v, i) => v !== before[i]),
        error: gl.getError(),
      }
    } finally {
      session.dispose()
    }
  })
  expect(result).toEqual({ rejected: true, nonblank: true, firstDifference: -1, error: 0 })
})
