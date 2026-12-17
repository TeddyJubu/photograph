import { expect, test } from 'vitest'
import { MASK_RES } from '../model/recipe'
import { applyEdge, refinePlanes, refineRaster } from './refinement'

function fgCount(ras: Uint8Array): number {
  let c = 0
  for (let i = 0; i < ras.length; i++) if (ras[i] > 128) c++
  return c
}

function squareRaster(w: number, h: number): Uint8Array {
  const ras = new Uint8Array(MASK_RES * MASK_RES)
  for (let y = 0; y < MASK_RES; y++) {
    const gy = (y / MASK_RES) * h
    for (let x = 0; x < MASK_RES; x++) {
      const gx = (x / MASK_RES) * w
      if (gx >= w / 4 && gx < (3 * w) / 4 && gy >= h / 4 && gy < (3 * h) / 4) ras[y * MASK_RES + x] = 255
    }
  }
  return ras
}

test('applyEdge leaves the base untouched and is identity with no shift or feather', () => {
  const base = squareRaster(48, 48)
  const snapshot = base.slice()
  expect(applyEdge(base, 0, 0)).toEqual(base)
  const shifted = applyEdge(base, 40, 0)
  const feathered = applyEdge(base, 0, 50)
  expect(base).toEqual(snapshot)
  expect(shifted).not.toEqual(base)
  expect(feathered).not.toEqual(base)
  // Always computed from the immutable base, so clearing the controls returns to it.
  expect(applyEdge(base, 0, 0)).toEqual(snapshot)
})

test('applyEdge shifts the edge outward for positive shift and inward for negative', () => {
  const base = squareRaster(48, 48)
  const zero = fgCount(base)
  expect(fgCount(applyEdge(base, 35, 0))).toBeGreaterThan(zero)
  expect(fgCount(applyEdge(base, -35, 0))).toBeLessThan(zero)
  // Feather softens the edge without moving its centre much.
  const soft = applyEdge(base, 0, 60)
  let partial = 0
  for (let i = 0; i < soft.length; i++) if (soft[i] > 20 && soft[i] < 235) partial++
  expect(partial).toBeGreaterThan(1000)
})

test('refinePlanes converts RGB pixels to normalized float planes', () => {
  const px = new Uint8Array([255, 128, 0, 255, 0, 255, 64, 255, 10, 20, 30, 255, 200, 100, 50, 0])
  const p = refinePlanes({ px, w: 2, h: 2 })
  expect(p.w).toBe(2)
  expect(p.h).toBe(2)
  for (const [plane, want] of [
    [p.R, [1, 0, 10 / 255, 200 / 255]],
    [p.G, [128 / 255, 1, 20 / 255, 100 / 255]],
    [p.B, [0, 64 / 255, 30 / 255, 50 / 255]],
  ] as const)
    for (let i = 0; i < 4; i++) expect(plane[i]).toBeCloseTo(want[i], 5)
})

test('refineRaster keeps a flat guide interior stable and returns a full MASK_RES raster', () => {
  const w = 32, h = 32, px = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) px.set([90, 90, 90, 255], i * 4)
  const planes = refinePlanes({ px, w, h })
  const ras = squareRaster(w, h)
  const out = refineRaster(planes, ras)
  expect(out).toHaveLength(MASK_RES * MASK_RES)
  // Corners stay background, square centre stays foreground.
  expect(out[0]).toBe(0)
  expect(out[MASK_RES * MASK_RES - 1]).toBe(0)
  expect(out[(MASK_RES >> 1) * MASK_RES + (MASK_RES >> 1)]).toBe(255)
})

test('refineRaster wide band pulls a rough edge onto a strong colour boundary', () => {
  const w = 32, h = 32, px = new Uint8Array(w * h * 4)
  const trueEdge = 16
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = x < trueEdge ? 20 : 235
      px.set([v, v, v, 255], (y * w + x) * 4)
    }
  const planes = refinePlanes({ px, w, h })
  // Rough mask is 4 grid columns too wide on the right.
  const rough = new Uint8Array(MASK_RES * MASK_RES)
  for (let y = 0; y < MASK_RES; y++)
    for (let x = 0; x < MASK_RES; x++) {
      if ((x / MASK_RES) * w < trueEdge + 4) rough[y * MASK_RES + x] = 255
    }
  const plain = refineRaster(planes, rough)
  const wide = refineRaster(planes, rough, { wide: 0.2 })
  expect(plain).toHaveLength(MASK_RES * MASK_RES)
  expect(wide).toHaveLength(MASK_RES * MASK_RES)
  const truth = trueEdge * h * ((MASK_RES / w) * (MASK_RES / h))
  const roughCount = fgCount(rough)
  expect(Math.abs(fgCount(wide) - truth)).toBeLessThan(Math.abs(roughCount - truth))
})
