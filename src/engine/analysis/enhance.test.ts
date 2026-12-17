import { describe, expect, test } from 'vitest'
import { invFilm, toLin } from '../math/color'
import { MASK_RES, newMask, newRecipe } from '../model/recipe'
import {
  autoParams, computeStats, fixRecipe, ruleVersions, sceneGuess, subjectLift,
  type ImageStats,
} from './enhance'
import type { PixelGrid } from './mask-grid'

type RGB = readonly [number, number, number]

function solid(w: number, h: number, [r, g, b]: RGB): PixelGrid {
  const px = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) px.set([r, g, b, 255], i * 4)
  return { px, w, h }
}

function frame(w: number, h: number, paint: (x: number, y: number) => RGB): PixelGrid {
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = paint(x, y)
    px.set([r, g, b, 255], (y * w + x) * 4)
  }
  return { px, w, h }
}

function stats(overrides: Partial<ImageStats>): ImageStats {
  return {
    p01: 0.05, p10: 0.15, p50: 0.45, p90: 0.75, p99: 0.9,
    mean: [0.1, 0.1, 0.1], chroma: 0.05,
    neutral: null, neutralFrac: 0, neutralSky: 0,
    fracClip: 0, pCap: 0.9, air: [0.9, 0.9, 0.9],
    fracLo: 0.05, fracHi: 0.05, darkLow: 0.1, hist: new Uint32Array(256),
    ...overrides,
  }
}

function signedZeroToZero(v: number) {
  return v === 0 ? 0 : v
}

describe('computeStats', () => {
  test('matches legacy statistics on a solid mid-grey frame', () => {
    const grid = solid(4, 4, [128, 128, 128])
    const st = computeStats(grid.px, grid.w, grid.h)
    const level = 128 / 255
    const lin = toLin(level)
    const neutral = invFilm(lin)

    expect(st.hist).toHaveLength(256)
    expect(st.hist[128]).toBe(16)
    expect(st.hist.reduce((a, b) => a + b, 0)).toBe(16)
    for (const p of [st.p01, st.p10, st.p50, st.p90, st.p99]) expect(p).toBeCloseTo(level, 12)
    for (const v of st.mean) expect(v).toBeCloseTo(lin, 12)
    expect(st.chroma).toBeLessThan(1e-6)
    expect(st.neutral).not.toBeNull()
    for (const v of st.neutral!) expect(v).toBeCloseTo(neutral, 12)
    expect(st.neutralFrac).toBeCloseTo(1, 5)
    expect(st.neutralSky).toBe(0)
    expect(st.fracClip).toBe(0)
    expect(st.pCap).toBeCloseTo(level, 12)
    // linear 0.2158 is below the airlight clamp floor of 0.35
    expect(st.air).toEqual([0.35, 0.35, 0.35])
    expect(st.fracLo).toBe(0)
    expect(st.fracHi).toBe(0)
    expect(st.darkLow).toBeCloseTo(level, 12)

    const clamped = computeStats(new Uint8ClampedArray(grid.px), grid.w, grid.h)
    expect(clamped).toEqual(st)
  })

  test('tracks clipping, histogram tails, airlight and dark-channel median', () => {
    const white = computeStats(solid(2, 2, [255, 255, 255]).px, 2, 2)
    expect(white.p01).toBe(1)
    expect(white.p50).toBe(1)
    expect(white.p99).toBe(1)
    expect(white.mean).toEqual([1, 1, 1])
    expect(white.neutral).toBeNull()
    expect(white.neutralFrac).toBe(0)
    expect(white.neutralSky).toBe(0)
    expect(white.fracClip).toBe(1)
    expect(white.pCap).toBe(1)
    expect(white.air).toEqual([1, 1, 1])
    expect(white.fracLo).toBe(0)
    expect(white.fracHi).toBe(1)
    expect(white.darkLow).toBe(1)

    const black = computeStats(solid(2, 2, [0, 0, 0]).px, 2, 2)
    expect(black.p50).toBe(0)
    expect(black.neutral).toBeNull()
    expect(black.fracClip).toBe(0)
    expect(black.air).toEqual([0.35, 0.35, 0.35])
    expect(black.fracLo).toBe(1)
    expect(black.fracHi).toBe(0)
    expect(black.darkLow).toBe(0)

    const half = frame(2, 1, x => x === 0 ? [0, 0, 0] : [255, 255, 255])
    const st = computeStats(half.px, 2, 1)
    expect(st.p50).toBe(0)
    expect(st.p90).toBe(1)
    expect(st.fracLo).toBe(0.5)
    expect(st.fracHi).toBe(0.5)
    expect(st.fracClip).toBe(0.5)
    expect(st.pCap).toBe(1)
    expect(st.air).toEqual([1, 1, 1])
    expect(st.darkLow).toBe(0)
  })

  test('white-balance evidence ignores skin and counts top-half blue as neutral sky', () => {
    const skin = computeStats(solid(8, 8, [170, 155, 145]).px, 8, 8)
    expect(skin.neutral).toBeNull()
    expect(skin.neutralFrac).toBe(0)
    expect(skin.neutralSky).toBe(0)

    const skyish = frame(8, 8, (_x, y) => y < 4 ? [140, 150, 170] : [128, 128, 128])
    const st = computeStats(skyish.px, 8, 8)
    expect(st.neutral).not.toBeNull()
    // the blue-grey half has a smaller neutral weight than the pure grey half
    expect(st.neutralFrac).toBeGreaterThan(0.6)
    expect(st.neutralFrac).toBeLessThan(0.65)
    expect(st.neutralSky).toBeGreaterThan(0.15)
    expect(st.neutralSky).toBeLessThan(0.25)
    expect(st.neutral![2]).toBeGreaterThan(st.neutral![0])
  })
})

describe('autoParams', () => {
  test('flat grey frame gets the legacy hazy defaults', () => {
    const grid = solid(4, 4, [128, 128, 128])
    const t = autoParams(computeStats(grid.px, grid.w, grid.h))
    expect(t.exposure).toBe(-0.1)
    expect(t.whites).toBe(40)
    expect(t.blacks).toBe(-18)
    expect(signedZeroToZero(t.highlights)).toBe(0)
    expect(t.shadows).toBe(0)
    expect(t.contrast).toBe(28)
    expect(t.vibrance).toBe(24)
    expect(t.dehaze).toBe(30)
    expect(t.temp).toBe(0)
    expect(t.tint).toBe(0)
    expect(t.clarity).toBe(6)
    expect(t.texture).toBe(4)
  })

  test('lifts a low-key frame and caps exposure at +1.5', () => {
    const t = autoParams(stats({
      p01: 0.01, p10: 0.05, p50: 0.08, p90: 0.2, p99: 0.3,
      fracHi: 0, fracLo: 0.1, chroma: 0.02, darkLow: 0.02, pCap: 0.3,
    }))
    expect({ ...t, highlights: signedZeroToZero(t.highlights) }).toEqual({
      exposure: 1.5, whites: 40, blacks: -1, highlights: 0, shadows: 65,
      contrast: 27, vibrance: 22, dehaze: 0, temp: 0, tint: 0, clarity: 6, texture: 4,
    })
  })

  test('corrects a warm grey cast but leaves neutral, sky and hazy evidence untouched', () => {
    const warm = stats({
      p01: 0.1, p10: 0.2, p50: 0.4, p90: 0.6, p99: 0.8,
      fracHi: 0.02, fracLo: 0.02, chroma: 0.03, darkLow: 0.1, pCap: 0.8,
      neutral: [0.12, 0.13, 0.16], neutralFrac: 0.2, neutralSky: 0,
    })
    expect(autoParams(warm).temp).toBe(29)
    expect(autoParams(warm).tint).toBe(-10)

    const sky = { ...warm, neutralSky: 0.6 }
    expect(autoParams(sky).temp).toBe(0)
    expect(autoParams(sky).tint).toBe(0)

    const hazyWarm = { ...warm, p10: 0.2, p90: 0.6, darkLow: 0.3 }
    expect(autoParams(hazyWarm).temp).toBe(0)
    expect(autoParams(hazyWarm).tint).toBe(0)

    const neutral = { ...warm, neutral: [0.12, 0.1205, 0.1205] as [number, number, number] }
    expect(autoParams(neutral).temp).toBe(0)
    expect(autoParams(neutral).tint).toBe(0)
  })

  test('high-key and clipped frames follow the brightest-tone branches', () => {
    const highKey = autoParams(stats({
      p01: 0.4, p10: 0.5, p50: 0.75, p90: 0.88, p99: 0.94,
      fracHi: 0.1, fracLo: 0, chroma: 0.02, darkLow: 0.2, pCap: 0.94,
    }))
    expect(highKey).toEqual({
      exposure: -0.15, whites: 8, blacks: -30, highlights: -29, shadows: 0,
      contrast: 14, vibrance: 22, dehaze: 0, temp: 0, tint: 0, clarity: 6, texture: 4,
    })

    const clipped = autoParams(stats({
      p01: 0.02, p10: 0.1, p50: 0.5, p90: 0.9, p99: 1,
      fracHi: 0.3, fracLo: 0.02, chroma: 0.04, darkLow: 0.05, pCap: 0.94,
    }))
    expect(clipped).toEqual({
      exposure: -0.1, whites: -10, blacks: 2, highlights: -70, shadows: 13,
      contrast: -5, vibrance: 14, dehaze: 0, temp: 0, tint: 0, clarity: 6, texture: 4,
    })
  })
})

describe('sceneGuess and subjectLift', () => {
  test('classifies backlit, night and hazy scenes', () => {
    expect(sceneGuess(stats({ p99: 0.9, p50: 0.2, p10: 0.05, fracClip: 0 }))).toEqual({
      backlit: true, night: false, hazy: false,
    })
    expect(sceneGuess(stats({ p99: 0.7, p50: 0.4, p10: 0.2, fracClip: 0.1, p01: 0.15 }))).toEqual({
      backlit: true, night: false, hazy: true,
    })
    expect(sceneGuess(stats({ p99: 0.4, p50: 0.1, p90: 0.4, p10: 0.08, p01: 0.02, fracClip: 0 }))).toEqual({
      backlit: false, night: true, hazy: true,
    })
    expect(sceneGuess(stats({ p99: 0.9, p50: 0.5, p90: 0.8, p10: 0.2, p01: 0.2, fracClip: 0 }))).toEqual({
      backlit: false, night: false, hazy: false,
    })
  })

  test('lifts subjects to the legacy exposure targets', () => {
    expect(subjectLift({ ym: 0.4 }, { backlit: true })).toEqual({ exposure: 0.8, shadows: 22, contrast: 8 })
    expect(subjectLift({ ym: 0.2 }, { backlit: true })).toEqual({ exposure: 1.5, shadows: 22, contrast: 8 })
    expect(subjectLift({ ym: 0.8 }, { backlit: true })).toEqual({ exposure: 0.6, shadows: 22, contrast: 8 })
    expect(subjectLift({ ym: 0.4 }, { backlit: false })).toEqual({ exposure: 0.6, contrast: 6, clarity: 6 })
    expect(subjectLift({ ym: 0.8 }, { backlit: false })).toEqual({ exposure: 0.15, contrast: 6, clarity: 6 })
    expect(subjectLift({}, { backlit: false })).toEqual({ exposure: 0.6, contrast: 6, clarity: 6 })
  })
})

describe('fixRecipe', () => {
  test('flat grey gets a neutral pacific edit and keeps framing and spots only', () => {
    const current = newRecipe()
    current.geo.crop = [0.1, 0.1, 0.8, 0.8]
    current.geo.angle = 3
    current.spots = [{ x: 0.4, y: 0.5, r: 0.02, dx: 0.1, dy: 0, g: 1 }]
    current.masks = [newMask('brush')]
    current.exposure = 2
    const grid = solid(64, 48, [128, 128, 128])
    const result = fixRecipe(grid, current)
    const p = result.p

    expect(p.exposure).toBe(-0.1)
    expect(p.whites).toBe(40)
    expect(p.blacks).toBe(-18)
    expect(p.highlights).toBe(-15)
    expect(p.shadows).toBe(10)
    expect(p.contrast).toBe(28)
    expect(p.vibrance).toBe(24)
    expect(p.clarity).toBe(6)
    expect(p.texture).toBe(4)
    expect(p.dehaze).toBe(30)
    expect(p.temp).toBe(0)
    expect(p.tint).toBe(0)
    expect(p.vignette).toBe(-10)
    expect(p.look).toBe('pacific')
    expect(p.lookAmt).toBe(70)
    expect(p.nr).toBe(0)
    expect(p.nrColor).toBe(0)
    expect(p.masks).toEqual([])
    expect(p.geo).toEqual(current.geo)
    expect(p.geo).not.toBe(current.geo)
    expect(p.spots).toEqual(current.spots)
    expect(p.spots).not.toBe(current.spots)
    expect(result.caption).toBe('Balanced light and colour. Pacific 160 at 70%.')
    expect(result.maskIx).toBe(-1)
    // current is untouched
    expect(current.masks).toHaveLength(1)
    expect(current.exposure).toBe(2)
  })

  test('blue sky becomes a sky mask with saturday look and held-back sky', () => {
    const grid = frame(64, 48, (_x, y) => y < 24 ? [110, 165, 225] : [40, 40, 40])
    const result = fixRecipe(grid, newRecipe())
    const p = result.p
    expect(p.masks).toHaveLength(1)
    expect(p.masks[0].type).toBe('sky')
    expect(p.masks[0].raster).toHaveLength(MASK_RES * MASK_RES)
    expect(p.masks[0].adj.exposure).toBe(-0.15)
    expect(p.masks[0].adj.dehaze).toBe(15)
    expect(p.masks[0].adj.saturation).toBe(8)
    expect(p.look).toBe('saturday')
    expect(p.lookAmt).toBe(70)
    expect(p.blacks).toBeGreaterThanOrEqual(-12)
    expect(p.whites).toBeLessThanOrEqual(20)
    expect(p.highlights).toBeLessThanOrEqual(-15)
    expect(result.maskIx).toBe(0)
    expect(result.caption).toContain('sky held back')
    expect(result.caption.endsWith('Saturday 64 at 70%.')).toBe(true)
  })

  test('dark figure against a light field becomes a lifted subject mask', () => {
    const grid = frame(64, 48, (x, y) => (x >= 12 && x < 26 && y >= 10) ? [30, 40, 60] : [200, 200, 200])
    const result = fixRecipe(grid, newRecipe())
    const p = result.p
    expect(p.masks).toHaveLength(1)
    expect(p.masks[0].type).toBe('subject')
    expect(p.masks[0].adj.exposure).toBe(0.6)
    expect(p.masks[0].adj.contrast).toBe(6)
    expect(p.masks[0].adj.clarity).toBe(6)
    expect(p.look).toBe('pacific')
    expect(result.maskIx).toBe(0)
    expect(result.caption).toBe('Brighter subject. Pacific 160 at 70%.')
  })

  test('green frame picks verde and dark frame picks lamplight with noise reduction', () => {
    const green = fixRecipe(solid(64, 48, [60, 120, 50]), newRecipe())
    expect(green.p.look).toBe('verde')
    expect(green.p.lookAmt).toBe(70)
    expect(green.p.masks).toEqual([])
    expect(green.caption).toBe('Brighter. Verde 400 at 70%.')
    expect(green.maskIx).toBe(-1)

    const night = fixRecipe(solid(64, 48, [20, 20, 20]), newRecipe())
    expect(night.p.look).toBe('lamplight')
    expect(night.p.lookAmt).toBe(70)
    expect(night.p.nr).toBe(35)
    expect(night.p.nrColor).toBe(50)
    expect(night.p.masks).toEqual([])
    expect(night.caption).toBe('Brighter, shadows opened. Lamplight 800 at 70%.')
    expect(night.maskIx).toBe(-1)
  })
})

describe('ruleVersions', () => {
  test('applies Natural, Warm light and Moody onto fresh defaults while keeping framing, masks and spots', () => {
    const grid = solid(64, 48, [128, 128, 128])
    const current = newRecipe()
    current.geo.crop = [0.05, 0.1, 0.8, 0.75]
    current.geo.rot = 2
    const mask = newMask('sky', { raster: new Uint8Array(MASK_RES * MASK_RES).fill(7) })
    current.masks = [mask]
    current.spots = [{ x: 0.25, y: 0.3, r: 0.03, dx: 0.05, dy: -0.02, g: 1.1 }]
    current.exposure = 1.3
    current.look = 'marigold'

    const st = computeStats(grid.px, grid.w, grid.h)
    const t = autoParams(st), sc = sceneGuess(st)
    const hs = {
      highlights: Math.min(t.highlights || 0, st.p99 > 0.92 ? -50 : -15),
      shadows: Math.max(t.shadows || 0, sc.backlit ? 55 : 14),
    }
    const b = { ...t, ...hs }
    const versions = ruleVersions(grid, current)

    expect(versions.map(v => v.name)).toEqual(['Natural', 'Warm light', 'Moody'])
    expect(versions.map(v => v.note)).toEqual([
      'Balanced exposure and true colour, nothing added.',
      'Golden highlights, soft blacks, a little grain.',
      'Darker, cooler, deeper contrast and a heavy vignette.',
    ])
    const [natural, warm, moody] = versions
    for (const v of versions) {
      expect(v.p.geo).toEqual(current.geo)
      expect(v.p.geo).not.toBe(current.geo)
      expect(v.p.spots).toEqual(current.spots)
      expect(v.p.spots).not.toBe(current.spots)
      expect(v.p.masks).toEqual(current.masks)
      expect(v.p.masks).not.toBe(current.masks)
      expect(v.p.masks[0]).not.toBe(mask)
      expect(v.p.masks[0].raster).toBe(mask.raster)
    }
    // current stays untouched
    expect(current.exposure).toBe(1.3)
    expect(current.look).toBe('marigold')

    expect(natural.p.exposure).toBe(b.exposure)
    expect(natural.p.whites).toBe(b.whites)
    expect(natural.p.blacks).toBe(b.blacks)
    expect(natural.p.contrast).toBe(b.contrast)
    expect(natural.p.vibrance).toBe(b.vibrance)
    expect(natural.p.clarity).toBe(b.clarity)
    expect(natural.p.texture).toBe(b.texture)
    expect(natural.p.dehaze).toBe(b.dehaze)
    expect(natural.p.temp).toBe(b.temp)
    expect(natural.p.tint).toBe(b.tint)
    expect(natural.p.highlights).toBe(hs.highlights)
    expect(natural.p.shadows).toBe(hs.shadows)
    expect(natural.p.vignette).toBe(-8)
    expect(natural.p.look).toBe('none')
    expect(natural.p.lookAmt).toBe(70)
    expect(natural.p.grain).toBe(0)
    expect(natural.p.saturation).toBe(0)
    expect(natural.p.curve.rgb).toEqual([[0, 0], [1, 1]])
    expect(natural.p.grade).toEqual({ sh: [0, 0, 0], mid: [0, 0, 0], hi: [0, 0, 0], blend: 50, balance: 0 })

    expect(warm.p.look).toBe('apricot')
    expect(warm.p.lookAmt).toBe(70)
    expect(warm.p.temp).toBe(b.temp + 6)
    expect(warm.p.vignette).toBe(-20)
    expect(warm.p.grain).toBe(16)
    expect(warm.p.curve.rgb).toEqual([[0, 0.04], [0.3, 0.3], [0.75, 0.78], [1, 0.97]])
    expect(warm.p.curve.r).toEqual([[0, 0], [1, 1]])
    expect(warm.p.grade).toEqual({
      sh: [240, 10, 0], mid: [0, 0, 0], hi: [62, 16, 0], blend: 55, balance: 0,
    })
    expect(warm.p.highlights).toBe(hs.highlights)
    expect(warm.p.shadows).toBe(hs.shadows)
    expect(warm.p.exposure).toBe(b.exposure)
    expect(warm.p.contrast).toBe(b.contrast)

    expect(moody.p.look).toBe('nordlys')
    expect(moody.p.lookAmt).toBe(60)
    expect(moody.p.exposure).toBeCloseTo(b.exposure - 0.4, 12)
    expect(moody.p.contrast).toBe(b.contrast + 22)
    expect(moody.p.temp).toBe(b.temp - 14)
    expect(moody.p.saturation).toBe(-12)
    expect(moody.p.clarity).toBe(18)
    expect(moody.p.vignette).toBe(-34)
    expect(moody.p.grain).toBe(0)
    expect(moody.p.curve.rgb).toEqual([[0, 0], [1, 1]])
    expect(moody.p.grade).toEqual({
      sh: [212, 22, 0], mid: [0, 0, 0], hi: [48, 10, 0], blend: 50, balance: -10,
    })
    expect(moody.p.highlights).toBe(hs.highlights)
    expect(moody.p.shadows).toBe(hs.shadows)

    const again = ruleVersions(grid, current)
    expect(again).toEqual(versions)
  })
})
