import { expect, test } from 'vitest'
import { MASK_RES } from '../model/recipe'
import { skinMask, skyMask, subjectMask } from './detectors'
import { proxyPlanes } from './mask-grid'

type RGB = readonly [number, number, number]

function frame(w: number, h: number, paint: (x: number, y: number) => RGB) {
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = paint(x, y)
    px.set([r, g, b, 255], (y * w + x) * 4)
  }
  return proxyPlanes({ px, w, h })
}

// Mean mask value in a normalized rectangle, matching the legacy raster's uv layout.
function region(raster: Uint8Array, x0: number, y0: number, x1: number, y1: number) {
  let sum = 0, count = 0
  for (let y = Math.floor(y0 * MASK_RES); y < Math.floor(y1 * MASK_RES); y++) {
    for (let x = Math.floor(x0 * MASK_RES); x < Math.floor(x1 * MASK_RES); x++) {
      sum += raster[y * MASK_RES + x]
      count++
    }
  }
  return sum / count / 255
}

test('flat neutral frames are rejected by all three detectors', () => {
  const flat = frame(64, 48, () => [128, 128, 128])
  const subject = subjectMask(flat)
  const sky = skyMask(flat)
  const skin = skinMask(flat)
  expect(subject.cover).toBe(0)
  expect(subject.ym).toBe(0.5)
  expect(subject.raster.every(v => v === 0)).toBe(true)
  expect(sky.cover).toBe(0)
  expect(sky.raster.every(v => v === 0)).toBe(true)
  expect(skin.cover).toBe(0)
  expect(skin.raster.every(v => v === 0)).toBe(true)
})

test('subject selection picks the asymmetric figure, not the mirrored background', () => {
  // A dark figure left of centre runs off the bottom edge against a light field.
  const planes = frame(64, 48, (x, y) => (x >= 12 && x < 26 && y >= 10) ? [30, 40, 60] : [200, 200, 200])
  const result = subjectMask(planes)
  expect(result.cover).toBeGreaterThan(0.05)
  expect(result.cover).toBeLessThan(0.5)
  expect(result.ym).toBeLessThan(0.35)
  expect(region(result.raster, 0.25, 0.5, 0.35, 0.8)).toBeGreaterThan(0.9)
  expect(region(result.raster, 0.65, 0.5, 0.75, 0.8)).toBeLessThan(0.05)
  expect(region(result.raster, 0.5, 0.02, 0.9, 0.12)).toBeLessThan(0.05)
})

test('sky selection grows from the top and stops at an asymmetric skyline', () => {
  // Blue sky above dark ground, with a building breaking the right side of the horizon.
  const planes = frame(64, 48, (x, y) => {
    if (x >= 40 && x < 52 && y >= 14) return [60, 50, 40]
    if (y < 24) return [110, 165, 225]
    return [40, 90, 45]
  })
  const result = skyMask(planes)
  expect(result.cover).toBeGreaterThan(0.2)
  expect(result.cover).toBeLessThan(0.6)
  expect(region(result.raster, 0.05, 0.05, 0.4, 0.35)).toBeGreaterThan(0.9)
  expect(region(result.raster, 0.6, 0.02, 0.95, 0.25)).toBeGreaterThan(0.9)
  expect(region(result.raster, 0.05, 0.7, 0.9, 0.95)).toBeLessThan(0.05)
  expect(region(result.raster, 0.64, 0.4, 0.79, 0.9)).toBeLessThan(0.05)
})

test('skin selection keeps a warm left-hand patch and rejects neutral and mirrored areas', () => {
  const planes = frame(64, 48, (x, y) => (x >= 10 && x < 28 && y >= 8 && y < 40) ? [210, 160, 130] : [120, 125, 135])
  const result = skinMask(planes)
  expect(result.cover).toBeGreaterThan(0.1)
  expect(result.cover).toBeLessThan(0.4)
  expect(region(result.raster, 0.2, 0.25, 0.4, 0.75)).toBeGreaterThan(0.9)
  expect(region(result.raster, 0.65, 0.25, 0.85, 0.75)).toBeLessThan(0.05)
  expect(region(result.raster, 0, 0, 0.12, 0.5)).toBeLessThan(0.05)
})
