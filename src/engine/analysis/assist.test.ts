import { expect, test } from 'vitest'
import { newMask, newRecipe } from '../model/recipe'
import { autoLevel, focusScore, matchVibe } from './assist'
import type { PixelGrid } from './mask-grid'

type RGB = readonly [number, number, number]

function grid(w: number, h: number, paint: (x: number, y: number) => RGB): PixelGrid {
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y)
      px.set([r, g, b, 255], (y * w + x) * 4)
    }
  }
  return { px, w, h }
}

// Grayscale ramp from dark to bright, plus an optional lift applied to every channel.
function ramp(w: number, h: number, lift = 0): PixelGrid {
  return grid(w, h, (x, y) => {
    const v = Math.round(20 + ((x + y) / (w + h - 2)) * 190) + lift
    const c = Math.min(255, v)
    return [c, c, c]
  })
}

// Warm ramp with the same luminance layout as ramp().
function warmRamp(w: number, h: number): PixelGrid {
  return grid(w, h, (x, y) => {
    const v = Math.round(20 + ((x + y) / (w + h - 2)) * 190)
    return [Math.min(255, Math.round(v * 1.15)), Math.round(v * 0.62), Math.round(v * 0.25)]
  })
}

// Multicolour frame with dark/light zones and several hue bands.
function colourful(w: number, h: number): PixelGrid {
  return grid(w, h, (x, y) => {
    const t = (x + y) / (w + h - 2)
    if (t < 0.33) return [30, 50, 110]
    if (t < 0.66) return [70, 160, 120]
    return [235, 150, 70]
  })
}

test('autoLevel finds no horizon on a flat frame and returns null', () => {
  const flat = grid(64, 48, () => [128, 128, 128])
  expect(autoLevel(flat)).toBeNull()
})

test('autoLevel returns 0 for a level horizon and a signed tilt for a sloped one', () => {
  const make = (angle: number) => grid(96, 64, (x, y) => {
    const line = 32 + (x - 48) * Math.tan(angle * Math.PI / 180)
    return y < line ? [205, 215, 225] : [35, 45, 55]
  })
  expect(autoLevel(make(0))).toBe(0)
  const tilt = autoLevel(make(4))
  expect(tilt).not.toBeNull()
  expect(Math.abs((tilt as number) - 4)).toBeLessThanOrEqual(0.5)
  const opposite = autoLevel(make(-4))
  expect(opposite).not.toBeNull()
  expect(Math.abs((opposite as number) + 4)).toBeLessThanOrEqual(0.5)
})

test('focusScore is zero on flat and smooth gradients and high on fine detail', () => {
  const flat = grid(64, 64, () => [120, 120, 120])
  const smooth = grid(64, 64, (x) => {
    const v = Math.round((x / 63) * 255)
    return [v, v, v]
  })
  const checker = grid(64, 64, (x, y) => {
    const v = (x + y) % 2 ? 255 : 0
    return [v, v, v]
  })
  expect(focusScore(flat)).toBe(0)
  expect(focusScore(smooth)).toBeLessThan(1)
  expect(focusScore(checker)).toBeGreaterThan(1000)
  // The score only averages the sharpest eighth of blocks, so a small sharp patch still registers.
  const patch = grid(64, 64, (x, y) => {
    const sharp = x >= 8 && x < 16 && y >= 8 && y < 16 && (x + y) % 2
    const v = sharp ? 255 : 0
    return [v, v, v]
  })
  expect(focusScore(patch)).toBeGreaterThan(0)
  expect(focusScore(patch)).toBeLessThan(focusScore(checker))
})

test('matchVibe of a frame against itself leaves the grade neutral', () => {
  const target = colourful(48, 48)
  const out = matchVibe(target, target, newRecipe())
  expect(out.grade).toEqual({ sh: [0, 0, 0], mid: [0, 0, 0], hi: [0, 0, 0], blend: 55, balance: 0 })
  expect(out.saturation).toBe(0)
  expect(out.vibrance).toBe(0)
  expect(out.hsl).toEqual(Array.from({ length: 8 }, () => [0, 0, 0]))
  expect(out.grain).toBe(0)
  expect(out.grainSize).toBe(30)
  expect(out.grainRough).toBe(50)
  expect(out.vignette).toBe(0)
  expect(out.look).toBe('none')
  expect(out.lookAmt).toBe(100)
})

test('matchVibe lifts the tone curve for a brighter reference and marks a mono reference', () => {
  const target = ramp(64, 48)
  const reference = ramp(64, 48, 40)
  const out = matchVibe(reference, target, newRecipe())
  const curve = out.curve.rgb
  expect(curve.length).toBeGreaterThanOrEqual(3)
  expect(curve[0][0]).toBe(0)
  expect(curve[0][1]).toBeGreaterThan(0)
  expect(curve[curve.length - 1]).toEqual([1, 1])
  for (let i = 1; i < curve.length; i++) {
    expect(curve[i][0]).toBeGreaterThan(curve[i - 1][0])
    expect(curve[i][1]).toBeGreaterThan(curve[i - 1][1])
  }
  for (const [x, y] of curve) expect(y).toBeGreaterThanOrEqual(x - 1e-9)
  expect(out.saturation).toBe(-100)
  expect(out.grade).toEqual({ sh: [0, 0, 0], mid: [0, 0, 0], hi: [0, 0, 0], blend: 55, balance: 0 })
  expect(out.hsl).toEqual(Array.from({ length: 8 }, () => [0, 0, 0]))
})

test('matchVibe transfers a warm reference into the grading wheels and saturation', () => {
  const target = ramp(48, 48)
  const reference = warmRamp(48, 48)
  const out = matchVibe(reference, target, newRecipe())
  expect(out.saturation).toBe(45)
  expect(out.vibrance).toBe(0)
  for (const zone of [out.grade.sh, out.grade.mid, out.grade.hi]) {
    expect(zone[1]).toBeGreaterThan(0)
    expect(zone[0]).toBeGreaterThanOrEqual(0)
    expect(zone[0]).toBeLessThanOrEqual(110)
    expect(zone[2]).toBe(0)
  }
  expect(out.grade.blend).toBe(55)
  expect(out.grade.balance).toBe(0)
  expect(out.look).toBe('none')
  expect(out.lookAmt).toBe(100)
})

test('matchVibe preserves non-transfer recipe fields, mask buffers and the input recipe', () => {
  const current = newRecipe()
  current.exposure = 0.4
  current.contrast = 12
  current.look = 'marigold'
  current.lookAmt = 25
  current.grain = 70
  current.geo.angle = 2.5
  current.geo.crop = [0.1, 0.2, 0.8, 0.7]
  const raster = new Uint8Array(16).fill(9)
  const base = new Uint8Array(8).fill(3)
  current.masks = [newMask('radial', { raster, base })]
  current.spots = [{ x: 0.5, y: 0.5, r: 0.02, dx: 0.05, dy: 0, g: 1 }]
  current.frame.style = 'white'
  current.text = [{ t: 'hi', font: 'sans', size: 7, x: 0.5, y: 0.8, color: '#ffffff', align: 'center' }]
  const before = JSON.stringify(current, (k, v) => k === 'raster' || k === 'base' ? undefined : v)

  const out = matchVibe(warmRamp(48, 48), ramp(48, 48), current)
  expect(out).not.toBe(current)
  expect(out.exposure).toBe(0.4)
  expect(out.contrast).toBe(12)
  expect(out.geo).toEqual(current.geo)
  expect(out.geo).not.toBe(current.geo)
  expect(out.masks[0].raster).toBe(raster)
  expect(out.masks[0].base).toBe(base)
  expect(out.spots).toEqual(current.spots)
  expect(out.frame.style).toBe('white')
  expect(out.text).toEqual(current.text)
  expect(out.look).toBe('none')
  expect(out.lookAmt).toBe(100)
  expect(out.grain).not.toBe(70)
  expect(JSON.stringify(current, (k, v) => k === 'raster' || k === 'base' ? undefined : v)).toBe(before)
})
