import { expect, test } from 'vitest'
import { MASK_RES } from '../model/recipe'
import { keepLargest, proxyPlanes, upsampleMask } from './mask-grid'

test('proxy analysis ignores alpha and keeps the top-left red sample first', () => {
  const px = Uint8Array.of(255, 0, 0, 0, 0, 255, 0, 255, 255, 0, 0, 255)
  const { Y, L, A, B } = proxyPlanes({ px, w: 1, h: 3 })
  expect(Y[0]).toBeCloseTo(0.2126)
  expect(Y[1]).toBeCloseTo(0.7152)
  expect(L[0]).toBeCloseTo(0.627955)
  expect(A[0]).toBeCloseTo(0.224863)
  expect(B[0]).toBeCloseTo(0.125846)
  for (const plane of [Y, L, A, B]) expect(plane[0]).toBe(plane[2])
})

test('bilinear mask raster keeps corner weights and soft transitions', () => {
  const ras = upsampleMask(Float32Array.of(0, 1, 0.25, 0.75), 2, 2)
  const bottom = MASK_RES * (MASK_RES - 1)
  expect([ras[0], ras[MASK_RES - 1], ras[bottom], ras[bottom + MASK_RES - 1]]).toEqual([0, 255, 64, 191])
  expect(ras[MASK_RES / 2]).toBe(128)
})

test('islands at one third the maximum size survive; diagonal neighbors stay separate', () => {
  const pixels = Uint8Array.of(1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0)
  keepLargest(pixels, 6, 3)
  expect([...pixels]).toEqual([1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
})
