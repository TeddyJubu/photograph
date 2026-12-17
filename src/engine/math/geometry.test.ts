import { expect, test } from 'vitest'
import type { Geometry } from '../model/recipe'
import {
  ASPECTS, aspectValue, cropInside, fitCrop, frameSize, geoMatrix, m3ap, m3gl, m3inv, m3mul, outSize,
} from './geometry'

const img = { w: 200, h: 100 }
const base: Geometry = { crop: [0, 0, 1, 1], angle: 0, rot: 0, flipH: false, flipV: false, perspV: 0, perspH: 0 }

function corners(M: ArrayLike<number>) {
  return [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => m3ap(M, x, y))
}

function closeNumbers(actual: ArrayLike<number>, expected: readonly number[], digits = 6) {
  expect(actual.length).toBe(expected.length)
  for (let i = 0; i < expected.length; i++) expect(actual[i]).toBeCloseTo(expected[i], digits)
}

test('crop maps output uv into the crop window and m3gl transposes for GLSL', () => {
  const M = geoMatrix(img, { ...base, crop: [0.1, 0.2, 0.5, 0.6] })
  closeNumbers(M, [0.5, 0, 0.1, 0, 0.6, 0.2, 0, 0, 1])
  closeNumbers(corners(M).flat(), [0.1, 0.2, 0.6, 0.2, 0.1, 0.8, 0.6, 0.8])
  closeNumbers(m3gl(M), [0.5, 0, 0, 0, 0.6, 0, 0.1, 0.2, 1])
})

test('flipH and flipV mirror the source sampling independently', () => {
  expect(corners(geoMatrix(img, { ...base, flipH: true }))).toEqual([[1, 0], [0, 0], [1, 1], [0, 1]])
  expect(corners(geoMatrix(img, { ...base, flipV: true }))).toEqual([[0, 1], [1, 1], [0, 0], [1, 0]])
  expect(corners(geoMatrix(img, { ...base, flipH: true, flipV: true }))).toEqual([[1, 1], [0, 1], [1, 0], [0, 0]])
})

test('quarter turns rotate the asymmetric 2:1 frame through all four orientations', () => {
  expect(frameSize(img, { ...base, rot: 1 })).toEqual([100, 200])
  expect(frameSize(img, { ...base, rot: 2 })).toEqual([200, 100])
  expect(corners(geoMatrix(img, { ...base, rot: 1 }))).toEqual([[0, 1], [0, 0], [1, 1], [1, 0]])
  expect(corners(geoMatrix(img, { ...base, rot: 2 }))).toEqual([[1, 1], [0, 1], [1, 0], [0, 0]])
  expect(corners(geoMatrix(img, { ...base, rot: 3 }))).toEqual([[1, 0], [1, 1], [0, 0], [0, 1]])
  expect(corners(geoMatrix(img, { ...base, rot: 4 }))).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]])
})

test('perspective bends the frame asymmetrically in V and H', () => {
  const pv = corners(geoMatrix(img, { ...base, perspV: 100 }))
  expect(pv[0][0]).toBeCloseTo(-0.1896551724, 8)
  expect(pv[0][1]).toBeCloseTo(-0.1896551724, 8)
  expect(pv[1][0]).toBeCloseTo(1.1896551724, 8)
  expect(pv[1][1]).toBeCloseTo(-0.1896551724, 8)
  expect(pv[2][0]).toBeCloseTo(0.1078431373, 8)
  expect(pv[2][1]).toBeCloseTo(0.8921568627, 8)
  expect(pv[3][0]).toBeCloseTo(0.8921568627, 8)
  expect(pv[3][1]).toBeCloseTo(0.8921568627, 8)

  const ph = corners(geoMatrix(img, { ...base, perspH: 100 }))
  expect(ph[0][0]).toBeCloseTo(-0.1896551724, 8)
  expect(ph[0][1]).toBeCloseTo(-0.1896551724, 8)
  expect(ph[1][0]).toBeCloseTo(0.8921568627, 8)
  expect(ph[1][1]).toBeCloseTo(0.1078431373, 8)
  expect(ph[2][0]).toBeCloseTo(-0.1896551724, 8)
  expect(ph[2][1]).toBeCloseTo(1.1896551724, 8)
  expect(ph[3][0]).toBeCloseTo(0.8921568627, 8)
  expect(ph[3][1]).toBeCloseTo(0.8921568627, 8)
})

test('legacy geometry literals without persp/aspect behave as zero perspective', () => {
  const legacy: Geometry = { crop: [0.1, 0.2, 0.5, 0.6], angle: 0, rot: 0, flipH: false, flipV: false }
  closeNumbers(geoMatrix(img, legacy), [0.5, 0, 0.1, 0, 0.6, 0.2, 0, 0, 1])
  expect(geoMatrix(img, legacy)).toEqual(geoMatrix(img, { ...legacy, perspV: 0, perspH: 0, aspect: 'orig' }))
})

test('combined crop, rotation, angle, flip and perspective match the legacy matrix', () => {
  const geo: Geometry = {
    crop: [0.125, 0.25, 0.5, 0.4], angle: 17, rot: 3, flipH: true, flipV: false, perspV: 35, perspH: -20,
  }
  const M = geoMatrix(img, geo)
  expect(Array.from(M)).toEqual([
    -0.0923561128, -0.3328398143, 0.7772919685,
    -0.4974155646, 0.2835794519, 0.695824516,
    -0.0385263733, 0.0993641762, 0.9667921698,
  ].map(v => expect.closeTo(v, 8)))
  const c = corners(M)
  expect(c[0][0]).toBeCloseTo(0.8039907571, 8)
  expect(c[0][1]).toBeCloseTo(0.7197250224, 8)
  expect(c[1][0]).toBeCloseTo(0.7378660921, 8)
  expect(c[1][1]).toBeCloseTo(0.2137415298, 8)
  expect(c[2][0]).toBeCloseTo(0.4168733375, 8)
  expect(c[2][1]).toBeCloseTo(0.9186307164, 8)
  expect(c[3][0]).toBeCloseTo(0.3426292058, 8)
  expect(c[3][1]).toBeCloseTo(0.4690291409, 8)
})

test('outSize follows crop, rotation, full and the 8px floor', () => {
  expect(outSize(img, { ...base, crop: [0.1, 0.2, 0.5, 0.6] })).toEqual([100, 60])
  expect(outSize(img, { ...base, rot: 1, crop: [0.125, 0.25, 0.5, 0.4] })).toEqual([50, 80])
  expect(outSize(img, { ...base, rot: 1, crop: [0.125, 0.25, 0.5, 0.4] }, true)).toEqual([100, 200])
  expect(outSize(img, { ...base, crop: [0.1, 0.2, 0.5, 0.6] }, true)).toEqual([200, 100])
  expect(outSize(img, { ...base, crop: [0, 0, 0.01, 0.01] })).toEqual([8, 8])
})

test('m3mul, m3inv and m3ap compose and invert row-major matrices', () => {
  const M = geoMatrix(img, { crop: [0.1, 0.2, 0.5, 0.6], angle: 12, rot: 1, flipH: true, flipV: true, perspV: 20, perspH: -10 })
  const I = m3mul(M, m3inv(M))
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    expect(I[r * 3 + c]).toBeCloseTo(r === c ? 1 : 0, 8)
  }
  const t: [number, number, number, number, number, number, number, number, number] = [1, 0, 5, 0, 1, 7, 0, 0, 1]
  expect(m3ap(t, 2, 3)).toEqual([7, 10])
})

test('cropInside, fitCrop and aspectValue port the legacy crop helpers', () => {
  expect(cropInside(img, base, [0.1, 0.2, 0.5, 0.6])).toBe(true)
  const tilted: Geometry = { ...base, angle: 30 }
  expect(cropInside(img, tilted, [0, 0, 1, 1])).toBe(false)
  const fitted = fitCrop(img, tilted, [0, 0, 1, 1])
  expect(cropInside(img, tilted, fitted)).toBe(true)
  expect(fitted[0] + fitted[2] / 2).toBeCloseTo(0.5, 6)
  expect(fitted[1] + fitted[3] / 2).toBeCloseTo(0.5, 6)
  expect(fitted[2]).toBeLessThan(1)
  expect(fitted[3]).toBeLessThan(1)
  const already = fitCrop(img, base, [0.1, 0.2, 0.5, 0.6])
  expect(already).toEqual([0.1, 0.2, 0.5, 0.6])
  expect(already).not.toBe(fitCrop(img, base, [0.1, 0.2, 0.5, 0.6]))

  expect(aspectValue(img, { ...base, aspect: 'orig' })).toBe(2)
  expect(aspectValue(img, { ...base, rot: 1, aspect: 'orig' })).toBe(0.5)
  expect(aspectValue(img, base)).toBe(2)
  expect(aspectValue(img, { ...base, aspect: 'free' })).toBe(0)
  expect(aspectValue(img, { ...base, aspect: '16:9' })).toBe(16 / 9)
  expect(aspectValue(img, { ...base, aspect: '4:5' })).toBe(0.8)
  expect(ASPECTS.map(a => a[0])).toEqual(['orig', 'free', '1:1', '4:5', '5:4', '3:2', '2:3', '16:9', '9:16'])
})
