import { expect, test } from 'vitest'
import { transmission } from './transmission'

function solid(w: number, h: number, r: number, g: number, b: number, a = 255) {
  const px = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) px.set([r, g, b, a], i * 4)
  return px
}

test('bright haze transmits less than a nearby dark edge', () => {
  const w = 29, h = 19, px = new Uint8Array(w * h * 4)
  let seed = 123456789
  for (let i = 0; i < px.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    px[i] = i % 4 === 3 ? 255 : seed >>> 24
  }
  // Inject a bright haze patch and a dark edge so the min filter and guided refinement both matter.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x < 10 && y < 8) px.set([235, 240, 245, 255], (y * w + x) * 4)
    if (x > 18 && y > 10) px.set([8, 12, 20, 255], (y * w + x) * 4)
  }
  const air = [0.9, 0.86, 0.8]
  const got = transmission(px, w, h, air)
  expect(got).toHaveLength(w * h)
  expect(got.every(v => v >= Math.round(0.05 * 255) && v <= 255)).toBe(true)
  // Bright haze transmits less than the dark region.
  expect(got[3 * w + 3]).toBeLessThan(got[15 * w + 22])
})

test('transmission ignores alpha and clamps saturated/hazy pixels to the [0.05, 1] output range', () => {
  const w = 16, h = 16, air = [0.9, 0.9, 0.9]
  const black = transmission(solid(w, h, 0, 0, 0, 0), w, h, air)
  expect(black.every(v => v === 255)).toBe(true)
  const white = transmission(solid(w, h, 255, 255, 255, 255), w, h, air)
  // White against airlight 0.9 gives v=1.111 -> m2=0.08; guided filter keeps it near 0.08.
  expect(white.every(v => v === 20)).toBe(true)
  // Alpha must not affect the result.
  const a = transmission(solid(w, h, 120, 180, 210, 255), w, h, air)
  const b = transmission(solid(w, h, 120, 180, 210, 0), w, h, air)
  expect(a).toEqual(b)
})
