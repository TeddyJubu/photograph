import { expect, test } from 'vitest'
import { wbGain } from '../math/color'
import { geoMatrix, m3gl, m3mul, outSize } from '../math/geometry'
import { I3, lookById } from '../model/looks'
import {
  MAX_MASKS, MAX_SPOTS, newAdj, newMask, newRecipe, type HslBand, type Spot,
} from '../model/recipe'
import type { Source } from './engine'
import { buildUniforms, type RenderOptions } from './uniforms'

function source(w: number, h: number, extra: Pick<Source, 'origW' | 'stats'> = {}) {
  return { w, h, ...extra }
}

function closeArray(actual: ArrayLike<number>, expected: readonly number[], digits = 6) {
  expect(actual.length, 'array length').toBe(expected.length)
  for (let i = 0; i < expected.length; i++) expect(actual[i], `index ${i}`).toBeCloseTo(expected[i], digits)
}

function slice4(array: Float32Array, i: number) {
  return Array.from(array.slice(i * 4, i * 4 + 4))
}

test('default recipe produces a complete neutral uniform bundle', () => {
  const img = source(160, 100)
  const p = newRecipe()
  const u = buildUniforms(img, p, { scale: 1 })
  expect(u.H).toEqual(m3gl(geoMatrix(img, p.geo)))
  expect(u.H).toBeInstanceOf(Float32Array)
  expect(u.H.length).toBe(9)
  expect(u.fullW).toBe(160)
  expect(u.fullH).toBe(100)
  expect(u.scale).toBe(1)
  expect(u.srcAspect).toBe(1.6)
  expect(u.ca).toBe(0)
  expect(u.nr).toEqual([0, 0])
  expect(u.light).toEqual([0, 0, 0, 0])
  expect(u.wb).toEqual([1, 1, 1])
  expect(u.detail).toEqual([0, 0, 0, 0])
  expect(u.sharpRadius).toBe(1)
  expect(u.sharpMask).toBe(0)
  expect(u.sharpDetail).toBe(0.25)
  expect(u.sharpSig).toBe(1)
  expect(u.sharpOn).toBe(false)
  expect(u.lens).toEqual([0, 0, 0, 0])
  expect(u.tile).toBeNull()
  expect(u.longPx).toBe(0)
  expect(u.hasTrans).toBe(false)
  expect(u.air).toEqual([0.9, 0.9, 0.9])
  expect(u.sat).toBe(0)
  expect(u.vib).toBe(0)
  expect(Array.from(u.hsl)).toEqual(new Array(24).fill(0))
  expect(u.grS).toEqual([0, 0, 0])
  expect(u.grM).toEqual([0, 0, 0])
  expect(u.grH).toEqual([0, 0, 0])
  expect(u.grBlend).toBe(0.5)
  expect(u.grBal).toBe(0)
  expect(Array.from(u.lookM)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1])
  expect(u.lookAmt).toBe(0)
  expect(u.lookMono).toEqual([0, 0, 0, 0])
  expect(u.lookSat).toBe(0)
  expect(u.lookTS).toEqual([0, 0, 0])
  expect(u.lookTH).toEqual([0, 0, 0])
  expect(u.lookTM).toEqual([0, 0, 0])
  closeArray(u.vig, [0, 0.5, 0, 0.29])
  closeArray(u.grain, [0, 1.4, 0.5])
  expect(u.halation).toBe(0)
  expect(u.bloom).toBe(0)
  expect(u.dust).toEqual([0, 0, 0, 0])
  expect(u.leak).toEqual([0, 0, 0, 0])
  expect(u.fxSeed).toBe(7)
  expect(u.diffuse).toBe(0)
  expect(u.glowFx).toBe(0)
  closeArray(u.tilt, [0, 0.5, 0.22, 0])
  expect(u.motion).toEqual([0, 0])
  expect(u.outSharp).toBe(0)
  expect(u.seed).toBe(0)
  for (const key of ['MA', 'MB', 'MC', 'M1', 'M2', 'M3', 'M4'] as const) {
    expect(u[key]).toBeInstanceOf(Float32Array)
    expect(u[key].length).toBe(MAX_MASKS * 4)
    expect(Array.from(u[key]).every(v => v === 0), key).toBe(true)
  }
  expect(u.nm).toBe(0)
  expect(u.sel).toBe(-1)
  expect(u.ns).toBe(0)
  expect(u.SP.length).toBe(MAX_SPOTS * 4)
  expect(u.SS.length).toBe(MAX_SPOTS * 4)
  expect(Array.from(u.SP).every(v => v === 0)).toBe(true)
  expect(Array.from(u.SS).every(v => v === 0)).toBe(true)
  expect(u._e._look.id).toBe('none')
  expect(u._e._a).toBe(0)
})

test('all scalar sliders and render options map to legacy uniform values', () => {
  const img = source(160, 100, { origW: 320 })
  const p = newRecipe()
  Object.assign(p, {
    exposure: 0.8, contrast: -25, highlights: -60, shadows: 30,
    temp: 20, tint: -10, texture: 50, clarity: 25, dehaze: 10,
    sharpen: 20, sharpRadius: 2, sharpDetail: 60, sharpMask: 40, nr: 40, nrColor: 20,
    lensDist: 30, lensVig: -20, defringeP: 15, defringeG: 5,
    saturation: 12, vibrance: 24, vignette: 40, vigMid: 30, vigRound: 60, vigFeather: 20,
    grain: 30, grainSize: 50, grainRough: 70, ca: 50, halation: 20, bloom: 10,
    dust: 25, scratches: 35, leak: 45, leakType: 3, leakRot: 90, leakMode: 2,
    diffuse: 15, glow: 55, tilt: 40, tiltPos: 20, tiltWidth: 50, tiltAngle: -30,
    motion: 60, motionAngle: 45, fxSeed: 123,
  })
  const o: RenderOptions = { scale: 0.5, srcScale: 2, outSharp: 0.5, seed: 9 }
  const u = buildUniforms(img, p, o)
  expect(u.scale).toBe(0.5)
  expect(u.ca).toBeCloseTo(0.007)
  expect(u.nr).toEqual([0.4, 0.2])
  closeArray(u.light, [0.8, -0.25, -0.6, 0.3])
  closeArray(u.wb, wbGain(0.2, -0.1))
  closeArray(u.detail, [0.45, 0.2, 0.1, 0.3])
  expect(u.sharpRadius).toBe(2)
  expect(u.sharpMask).toBeCloseTo(0.2)
  expect(u.sharpDetail).toBeCloseTo(0.6)
  expect(u.sharpSig).toBeCloseTo(1)
  expect(u.sharpOn).toBe(true)
  closeArray(u.lens, [0.3, -0.2, 0.15, 0.05])
  expect(u.sat).toBeCloseTo(0.12)
  expect(u.vib).toBeCloseTo(0.24)
  closeArray(u.vig, [0.4, 0.36, 0.6, 0.14])
  closeArray(u.grain, [0.3, 2.1, 0.7])
  expect(u.halation).toBeCloseTo(0.2)
  expect(u.bloom).toBeCloseTo(0.1)
  expect(u.dust).toEqual([0.25, 0, 0.35, 0])
  closeArray(u.leak, [0.45, 3, Math.PI / 2, 2])
  expect(u.fxSeed).toBe(123)
  expect(u.diffuse).toBeCloseTo(0.15)
  expect(u.glowFx).toBeCloseTo(0.55)
  closeArray(u.tilt, [0.4, 0.2, 0.34, -30 * Math.PI / 180])
  closeArray(u.motion, [0.6, 45 * Math.PI / 180])
  expect(u.outSharp).toBe(0.5)
  expect(u.seed).toBe(9)
  expect(u._e.exposure).toBe(0.8)
})

test('tile, full, longPx and selection options flow through', () => {
  const img = source(160, 100)
  const p = newRecipe()
  p.geo = { crop: [0.1, 0.2, 0.5, 0.4], angle: 12, rot: 1, flipH: true, flipV: false, perspV: 25, perspH: -15, aspect: 'orig' }
  const tile: [number, number, number, number] = [0.25, 0.5, 0.5, 0.5]
  const u = buildUniforms(img, p, { scale: 0.75, tile, longPx: 2048, sel: 3 })
  const tileMatrix = [tile[2], 0, tile[0], 0, tile[3], tile[1], 0, 0, 1]
  const expectedH = m3gl(m3mul(geoMatrix(img, p.geo, false), tileMatrix))
  closeArray(u.H, Array.from(expectedH))
  expect(u.fullW).toBe(outSize(img, p.geo, false)[0])
  expect(u.fullH).toBe(outSize(img, p.geo, false)[1])
  expect(u.tile).toEqual(tile)
  expect(u.longPx).toBe(2048)
  expect(u.sel).toBe(3)
  expect(u.scale).toBe(0.75)

  const plain = buildUniforms(img, p, { scale: 1 })
  expect(Array.from(plain.H)).not.toEqual(Array.from(u.H))
  const full = buildUniforms(img, p, { scale: 1, full: true, sel: null })
  expect(full.fullW).toBe(100)
  expect(full.fullH).toBe(160)
  expect(full.H).toEqual(m3gl(geoMatrix(img, p.geo, true)))
  expect(full.sel).toBe(-1)
  const fullTiled = buildUniforms(img, p, { scale: 1, full: true, tile })
  closeArray(fullTiled.H, Array.from(m3gl(m3mul(geoMatrix(img, p.geo, true), tileMatrix))))
})

test('looks drive matrices, mono, saturation and family/split tones', () => {
  const img = source(160, 100)
  const p = newRecipe()
  Object.assign(p, { look: 'goldenhr', lookAmt: 100, lookMood: 0 })
  const u = buildUniforms(img, p, { scale: 1 })
  const L = lookById('goldenhr')
  closeArray(u.lookM, Array.from(m3gl(L.mtx ?? I3)))
  expect(u.lookAmt).toBe(1)
  expect(u.lookMono).toEqual([0, 0, 0, 0])
  expect(u.lookSat).toBeCloseTo(0.04)
  expect(u.lookTS).toEqual([0.010, 0.008, 0])
  expect(u.lookTH).toEqual([0.004, 0.014, 0])
  expect(u.lookTM).toEqual([0.012, 0.036, 0])
  expect(u._e.temp).toBe(15)
  expect(u._e.tint).toBe(3)
  expect(u._e.contrast).toBe(6)
  expect(u._e.highlights).toBe(-20)
  expect(u._e.shadows).toBe(14)
  expect(u._e.grain).toBe(8)
  expect(u._e.grainSize).toBe(18)
  expect(u._e.grainRough).toBe(30)
  expect(u.halation).toBeCloseTo(0.08)
  expect(u.bloom).toBeCloseTo(0.08)
  expect(p.temp).toBe(0)
  expect(p.grain).toBe(0)

  const mono = newRecipe()
  Object.assign(mono, { look: 'noir', lookAmt: 100, lookMood: 0 })
  const um = buildUniforms(img, mono, { scale: 1 })
  expect(Array.from(um.lookM)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1])
  expect(um.lookMono).toEqual([0.4, 0.5, 0.1, 1])
  expect(um.lookSat).toBe(0)
  expect(um.lookTS).toEqual([0, 0, 0])
  expect(um.lookTH).toEqual([0, 0, 0])
  expect(um.lookTM).toEqual([0, 0, 0])

  const teal = newRecipe()
  Object.assign(teal, { look: 'tealhour', lookAmt: 50, lookMood: 0 })
  const ut = buildUniforms(img, teal, { scale: 1 })
  expect(ut.lookAmt).toBe(0.5)
  expect(ut.lookTS).toEqual([-0.036, -0.022, 0])
  expect(ut.lookTH).toEqual([0.010, 0.024, 0])
  expect(ut.lookTM).toEqual([-0.042, -0.02, 0])
  expect(Array.from(ut.lookM)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1])
})

test('hsl bands add the look response scaled by amount and clamp to [-1, 1]', () => {
  const img = source(160, 100)
  const p = newRecipe()
  p.hsl = Array.from({ length: 8 }, (): HslBand => [0, 0, 0])
  p.hsl[0] = [100, 0, -100]
  p.hsl[2] = [-95, 95, 0]
  p.look = 'tealhour'
  p.lookAmt = 50
  p.lookMood = 0
  const u = buildUniforms(img, p, { scale: 1 })
  expect(u.hsl.length).toBe(24)
  closeArray(u.hsl, [
    1, 0.03, -1,
    0, 0.02, 0.01,
    -1, 0.8, -0.05,
    0.2, -0.18, -0.06,
    0.05, 0.07, -0.03,
    -0.12, 0.03, -0.02,
    0, -0.1, 0,
    0, -0.05, 0,
  ])
  p.lookAmt = 0
  const off = buildUniforms(img, p, { scale: 1 })
  closeArray(off.hsl.slice(0, 3), [1, 0, -1])
  closeArray(off.hsl.slice(3, 6), [0, 0, 0])
  closeArray(off.hsl.slice(6, 9), [-0.95, 0.95, 0])
  expect(Array.from(off.hsl.slice(9)).every(v => v === 0)).toBe(true)
})

test('grade zones convert hue, strength and lift to cosine/sine vectors', () => {
  const img = source(160, 100)
  const p = newRecipe()
  p.grade = { sh: [90, 50, 10], mid: [180, 100, -20], hi: [-90, 20, 40], blend: 75, balance: -40 }
  const u = buildUniforms(img, p, { scale: 1 })
  closeArray(u.grS, [0, 0.0425, 0.1])
  closeArray(u.grM, [-0.085, 0, -0.2])
  closeArray(u.grH, [0, -0.017, 0.4])
  expect(u.grBlend).toBeCloseTo(0.75)
  expect(u.grBal).toBeCloseTo(-0.4)
})

test('mask packing follows legacy types, dead masks, geometry and adjustment scaling', () => {
  const img = source(160, 100)
  const p = newRecipe()
  const raster = new Uint8Array([1, 2, 3])
  const richAdj = {
    ...newAdj(), exposure: -0.35, contrast: 10, highlights: -20, shadows: 30,
    temp: 5, tint: -4, saturation: 15, clarity: 25, dehaze: 12, sharpen: 40,
    blur: 10, texture: 20, whites: -10, blacks: 8, hue: 6, noise: 30,
  }
  p.masks = [
    newMask('linear', { invert: true, opacity: 80, p0: [0.2, 0.3], p1: [0.7, 0.9], op: 'add', adj: richAdj }),
    newMask('radial', { op: 'sub', c: [0.4, 0.6], r: [0.2, 0.3], rot: 90, feather: 55, adj: { ...newAdj(), blur: -20, noise: -5 } }),
    newMask('lum', { op: 'int', lo: 20, hi: 80, smooth: 40, opacity: 50 }),
    newMask('color', { op: 'add', lab: [0.5, 0.1, -0.2], tol: 50 }),
    newMask('brush', { raster }),
    newMask('sky'),
    newMask('subject', { raster, op: 'sub' }),
    newMask('radial', { on: false, invert: true, opacity: 90, c: [0.1, 0.2], r: [0.3, 0.4], rot: 0, feather: 55, op: 'int' }),
    newMask('linear'),
  ]
  const u = buildUniforms(img, p, { scale: 1, sel: 5 })
  expect(u.nm).toBe(9)
  expect(u.sel).toBe(5)
  closeArray(slice4(u.MA, 0), [2, 0, 1, 0.8])
  closeArray(slice4(u.MA, 1), [3, 1, 0, 1])
  closeArray(slice4(u.MA, 2), [4, 2, 0, 0.5])
  closeArray(slice4(u.MA, 3), [5, 3, 0, 1])
  closeArray(slice4(u.MA, 4), [1, 4, 0, 1])
  closeArray(slice4(u.MA, 5), [0, 5, 0, 0])
  closeArray(slice4(u.MA, 6), [1, 6, 0, 1])
  closeArray(slice4(u.MA, 7), [0, 7, 0, 0])
  closeArray(slice4(u.MA, 8), [2, 8, 0, 1])

  closeArray(slice4(u.MB, 0), [0.2, 0.3, 0.7, 0.9])
  closeArray(slice4(u.MB, 1), [0.4, 0.6, 0.2, 0.3])
  closeArray(u.MC.slice(4, 8), [Math.PI / 2, 0.55, 0, 2])
  closeArray(slice4(u.MB, 2), [0.2, 0.8, 0.13, 0])
  closeArray(slice4(u.MB, 3), [0.5, 0.1, -0.2, 0])
  closeArray(slice4(u.MC, 3), [0.18, 0, 0, 1])
  closeArray(slice4(u.MB, 4), [0, 0, 0, 0])
  closeArray(slice4(u.MB, 5), [0, 0, 0, 0])
  closeArray(slice4(u.MB, 6), [0, 0, 0, 0])
  closeArray(slice4(u.MB, 7), [0.1, 0.2, 0.3, 0.4])
  closeArray(u.MC.slice(28, 32), [0, 0.55, 0, 3])

  closeArray(u.M1.slice(0, 4), [-0.35, 0.1, -0.2, 0.3])
  closeArray(u.M2.slice(0, 4), [0.05, -0.04, 0.15, 0.2])
  closeArray(u.M3.slice(0, 4), [0.12, 0.6, 0.1, 0.2])
  closeArray(u.M4.slice(0, 4), [-0.1, 0.08, 0.06, 0.3])
  expect(u.M3[4 + 2]).toBe(0)
  expect(u.M4[4 + 3]).toBe(0)

  expect(u.MC[0 * 4 + 3]).toBe(0)
  expect(u.MC[1 * 4 + 3]).toBe(2)
  expect(u.MC[2 * 4 + 3]).toBe(3)
  expect(u.MC[3 * 4 + 3]).toBe(1)
  expect(u.MC[4 * 4 + 3]).toBe(0)
  expect(u.MC[6 * 4 + 3]).toBe(2)
  expect(u.MC[7 * 4 + 3]).toBe(3)
  expect(u.MC[8 * 4 + 3]).toBe(0)
  expect(Array.from(raster)).toEqual([1, 2, 3])

  const noRaster = buildUniforms(img, p, { scale: 1, noRaster: true })
  closeArray(slice4(noRaster.MA, 4), [0, 4, 0, 0])
  closeArray(slice4(noRaster.MA, 6), [0, 6, 0, 0])
  closeArray(slice4(noRaster.MA, 0), [2, 0, 1, 0.8])
  closeArray(slice4(noRaster.MA, 2), [4, 2, 0, 0.5])
})

test('adjustment layers map to type 6 and groupInvert packs into MC z', () => {
  const img = source(160, 100)
  const p = newRecipe()
  p.masks = [
    newMask('layer', {
      groupInvert: true, opacity: 80, adj: { ...newAdj(), exposure: 0.4, blur: 25 },
    }),
    newMask('brush', { op: 'add', raster: new Uint8Array([1]) }),
    newMask('radial', { op: 'sub' }),
    newMask('layer', { groupInvert: false }),
  ]
  const u = buildUniforms(img, p, { scale: 1, sel: 0 })
  expect(u.nm).toBe(4)
  expect(u.sel).toBe(0)
  closeArray(slice4(u.MA, 0), [6, 0, 0, 0.8])
  closeArray(slice4(u.MA, 1), [1, 1, 0, 1])
  closeArray(slice4(u.MA, 2), [3, 2, 0, 1])
  closeArray(slice4(u.MA, 3), [6, 3, 0, 1])
  closeArray(slice4(u.MB, 0), [0, 0, 0, 0])
  closeArray(slice4(u.MC, 0), [0, 0, 1, 0])
  closeArray(slice4(u.MC, 1), [0, 0, 0, 1])
  closeArray(slice4(u.MC, 2), [0, 0.55, 0, 2])
  closeArray(slice4(u.MC, 3), [0, 0, 0, 0])
  closeArray(u.M1.slice(0, 4), [0.4, 0, 0, 0])
  expect(u.M3[0 * 4 + 2]).toBeCloseTo(0.25)
  expect(u.sharpOn).toBe(false)
  expect(u.hasTrans).toBe(false)

  const noRaster = buildUniforms(img, p, { scale: 1, noRaster: true })
  closeArray(slice4(noRaster.MA, 0), [6, 0, 0, 0.8])
  closeArray(slice4(noRaster.MA, 1), [0, 1, 0, 0])
  closeArray(slice4(noRaster.MA, 2), [3, 2, 0, 1])

  const linearGroup = newRecipe()
  linearGroup.masks = [newMask('linear', { groupInvert: true }), newMask('radial', { op: 'int' })]
  const ul = buildUniforms(img, linearGroup, { scale: 1 })
  closeArray(slice4(ul.MC, 0), [0, 0, 1, 0])
  expect(ul.sharpOn).toBe(false)
})

test('masks truncate at MAX_MASKS', () => {
  const img = source(160, 100)
  const p = newRecipe()
  p.masks = Array.from({ length: 12 }, (_, i) => newMask('linear', { id: i + 1 }))
  const u = buildUniforms(img, p, { scale: 1 })
  expect(u.nm).toBe(MAX_MASKS)
  closeArray(slice4(u.MA, 9), [2, 9, 0, 1])
  expect(u.MA.length).toBe(MAX_MASKS * 4)
  expect(Array.from(u.MB.slice(MAX_MASKS * 4 - 4)).every(v => v !== 0)).toBe(true)
})

test('heal spots pack position, radius, tone gain, offset and clone flag', () => {
  const img = source(160, 100)
  const p = newRecipe()
  const spots: Spot[] = [
    { x: 0.1, y: 0.2, r: 0.03, dx: 0.05, dy: -0.02, g: 1.5 },
    { x: 0.5, y: 0.6, r: 0.04, dx: -0.1, dy: 0.2, g: 0.8, c: 1 },
    { x: 0.3, y: 0.4, r: 0.02, dx: 0.01, dy: 0.02, g: 0.5, c: 0 },
  ]
  p.spots = spots
  const u = buildUniforms(img, p, { scale: 1 })
  expect(u.ns).toBe(3)
  closeArray(slice4(u.SP, 0), [0.1, 0.2, 0.03, 1.5])
  closeArray(slice4(u.SS, 0), [0.05, -0.02, 0, 0])
  closeArray(slice4(u.SP, 1), [0.5, 0.6, 0.04, 1])
  closeArray(slice4(u.SS, 1), [-0.1, 0.2, 1, 0])
  closeArray(slice4(u.SP, 2), [0.3, 0.4, 0.02, 0.5])
  closeArray(slice4(u.SS, 2), [0.01, 0.02, 0, 0])
  expect(Array.from(u.SP.slice(12)).every(v => v === 0)).toBe(true)

  const many = newRecipe()
  many.spots = Array.from({ length: 50 }, (_, i) => ({
    x: i / 50, y: i / 100, r: 0.01, dx: 0.001 * i, dy: -0.001 * i, g: 1,
  }))
  const um = buildUniforms(img, many, { scale: 1 })
  expect(um.ns).toBe(MAX_SPOTS)
  expect(um.SP.length).toBe(MAX_SPOTS * 4)
  expect(um.SS.length).toBe(MAX_SPOTS * 4)
  closeArray(slice4(um.SP, MAX_SPOTS - 1), [47 / 50, 47 / 100, 0.01, 1])
})

test('sharpOn and sharpSig account for masks, original size and source scale', () => {
  const img = source(100, 50)
  const p = newRecipe()
  expect(buildUniforms(img, p, { scale: 1 }).sharpOn).toBe(false)
  p.sharpen = 0.1
  expect(buildUniforms(img, p, { scale: 1 }).sharpOn).toBe(true)
  p.sharpen = 0
  p.masks = [newMask('linear', { adj: { ...newAdj(), sharpen: 30 } })]
  expect(buildUniforms(img, p, { scale: 1 }).sharpOn).toBe(true)
  p.masks[0].on = false
  expect(buildUniforms(img, p, { scale: 1 }).sharpOn).toBe(false)
  p.masks = [newMask('linear', { adj: newAdj() })]
  expect(buildUniforms(img, p, { scale: 1 }).sharpOn).toBe(false)

  const q = newRecipe()
  q.sharpRadius = 1
  expect(buildUniforms(img, q, { scale: 2 }).sharpSig).toBe(2)
  expect(buildUniforms(source(100, 50, { origW: 400 }), q, { scale: 2 }).sharpSig).toBeCloseTo(0.5)
  expect(buildUniforms(source(100, 50, { origW: 4000 }), q, { scale: 2 }).sharpSig).toBe(0.5)
  expect(buildUniforms(source(100, 50, { origW: 400 }), q, { scale: 2, srcScale: 2 }).sharpSig).toBeCloseTo(1)
  q.sharpRadius = 2
  expect(buildUniforms(source(100, 50, { origW: 200 }), q, { scale: 0.5 }).sharpSig).toBeCloseTo(0.5)
})

test('airlight comes from source stats and falls back without mutating the source', () => {
  const img = source(160, 100, { stats: { p50: 0.2, air: [0.4, 0.5, 0.6] } })
  const p = newRecipe()
  const u = buildUniforms(img, p, { scale: 1 })
  expect(u.air).toEqual([0.4, 0.5, 0.6])
  expect(buildUniforms(source(160, 100, { stats: { p50: 0.2 } }), p, { scale: 1 }).air).toEqual([0.9, 0.9, 0.9])
  expect(buildUniforms(source(160, 100), p, { scale: 1 }).air).toEqual([0.9, 0.9, 0.9])
  expect(img.w).toBe(160)
  expect(img.h).toBe(100)
})

test('buildUniforms is pure and returns independent arrays per call', () => {
  const img = source(160, 100)
  const p1 = newRecipe()
  Object.assign(p1, { look: 'noir', lookAmt: 60, lookMood: 0, temp: 12, saturation: 20 })
  p1.masks = [newMask('linear', { p0: [0.1, 0.2], p1: [0.8, 0.9], adj: { ...newAdj(), exposure: 0.5 } })]
  p1.spots = [{ x: 0.2, y: 0.3, r: 0.02, dx: 0.01, dy: 0.02, g: 1 }]
  const p2 = newRecipe()
  const u1 = buildUniforms(img, p1, { scale: 1 })
  const u2 = buildUniforms(img, p1, { scale: 1 })
  const u3 = buildUniforms(img, p2, { scale: 1 })
  for (const key of ['H', 'hsl', 'lookM', 'MA', 'MB', 'MC', 'M1', 'M2', 'M3', 'M4', 'SP', 'SS'] as const) {
    expect(u1[key], key).not.toBe(u2[key])
    expect(u1[key], key).not.toBe(u3[key])
  }
  expect(u1._e).not.toBe(p1)
  expect(u1._e).not.toBe(u2._e)
  expect(u1.lookTS).not.toBe(u2.lookTS)

  const before = JSON.stringify(p1)
  u1.MA[0] = 99
  u1.M1[0] = 99
  u1.SP[0] = 99
  u1.hsl[0] = 99
  u1.lookM[0] = 99
  u1.H[0] = 99
  u1.lookTS[0] = 99
  expect(u2.MA[0]).toBe(2)
  expect(u2.M1[0]).toBeCloseTo(0.5)
  expect(u2.SP[0]).toBeCloseTo(0.2)
  expect(u2.hsl[0]).toBe(0)
  expect(Array.from(u2.lookM)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1])
  expect(u2.lookTS[0]).toBe(0)
  expect(u3.MA[0]).toBe(0)
  expect(JSON.stringify(p1)).toBe(before)
  expect(p1.masks[0].p0).toEqual([0.1, 0.2])
  expect(p1.masks[0].adj.exposure).toBe(0.5)
})
