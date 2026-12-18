import { expect, test } from 'vitest'
import { newAdj, newMask, newRecipe, rangeOf, type Geometry } from './recipe'

test('newRecipe returns independent nested objects', () => {
  const a = newRecipe(), b = newRecipe()
  a.curve.rgb[1][1] = 0.2
  a.hsl[0][0] = 25
  a.grade.sh[2] = 30
  a.geo.crop[2] = 0.5
  a.geo.flipH = true
  expect(b.curve.rgb[1][1]).toBe(1)
  expect(b.hsl[0][0]).toBe(0)
  expect(b.grade.sh[2]).toBe(0)
  expect(b.geo.crop[2]).toBe(1)
  expect(b.geo.flipH).toBe(false)
})

test('rangeOf matches the legacy ranges and keeps [-100, 100] as default', () => {
  expect(rangeOf('exposure')).toEqual([-5, 5])
  expect(rangeOf('sharpen')).toEqual([0, 150])
  expect(rangeOf('sharpRadius')).toEqual([0.5, 3])
  expect(rangeOf('leakType')).toEqual([0, 5])
  expect(rangeOf('leakRot')).toEqual([0, 360])
  expect(rangeOf('leakMode')).toEqual([0, 2])
  expect(rangeOf('tiltAngle')).toEqual([-90, 90])
  expect(rangeOf('motionAngle')).toEqual([0, 180])
  expect(rangeOf('fxSeed')).toEqual([0, 999])
  expect(rangeOf('grainSize')).toEqual([0, 100])
  expect(rangeOf('lookAmt')).toEqual([0, 100])
  expect(rangeOf('temp')).toEqual([-100, 100])
  expect(rangeOf('clarity')).toEqual([-100, 100])
})

test('geometry accepts legacy fixture literals without perspective or aspect', () => {
  const legacy: Geometry = { crop: [0.125, 0.25, 0.75, 0.5], rot: 1, angle: 7, flipH: true, flipV: false }
  expect(legacy.perspV).toBeUndefined()
  expect(newRecipe().geo.perspV).toBe(0)
  expect(newRecipe().geo.aspect).toBe('orig')
})

test('newAdj and newMask match the legacy mask defaults', () => {
  expect(newAdj()).toEqual({
    exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
    temp: 0, tint: 0, hue: 0, saturation: 0, texture: 0, clarity: 0, dehaze: 0,
    sharpen: 0, noise: 0, blur: 0,
  })
  const linear = newMask('linear')
  expect(linear.p0).toEqual([0.5, 0.2])
  expect(linear.p1).toEqual([0.5, 0.55])
  const radial = newMask('radial')
  expect(radial.c).toEqual([0.5, 0.5])
  expect(radial.r).toEqual([0.3, 0.3])
  expect(radial.feather).toBe(55)
  expect(newMask('sky').feather).toBe(15)
  expect(newMask('lum')).toMatchObject({ lo: 60, hi: 100, smooth: 30 })
  expect(newMask('color')).toMatchObject({ lab: [0.6, 0, 0], tol: 30 })
  const raster = new Uint8Array([1, 2, 3])
  const brush = newMask('brush', { raster, opacity: 40 })
  expect(brush.raster).toBe(raster)
  expect(brush.opacity).toBe(40)
  expect(brush.on).toBe(true)
})

test('newMask supports adjustment layers and optional group invert', () => {
  const layer = newMask('layer')
  expect(layer).toEqual({
    type: 'layer', name: 'Adjustment layer', on: true, invert: false, opacity: 100, adj: newAdj(),
  })
  expect('groupInvert' in layer).toBe(false)
  expect('p0' in layer).toBe(false)
  expect('c' in layer).toBe(false)
  expect('lab' in layer).toBe(false)

  const inverted = newMask('layer', { groupInvert: true })
  expect(inverted.groupInvert).toBe(true)

  for (const type of ['brush', 'linear', 'radial', 'sky', 'subject', 'lum', 'color'] as const) {
    expect('groupInvert' in newMask(type)).toBe(false)
  }
})
