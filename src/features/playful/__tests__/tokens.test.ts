import { describe, expect, it } from 'vitest'
import { newMask, newRecipe, type Recipe } from '../../../engine/model/recipe'
import { limits, type Delta } from '../../assistant/context'
import {
  LEAD_PRIORITY,
  describeChange,
  durationForToken,
  selectLeadAndSupport,
  tokensForDelta,
  type BaseTokenKind,
  type EditToken,
  type TokenKind,
} from '../tokens'

const BASE_KEYS = Object.keys(limits) as BaseTokenKind[]

function clone(r: Recipe): Recipe {
  return structuredClone(r)
}

function makeToken(overrides: Partial<EditToken> & Pick<EditToken, 'kind'>): EditToken {
  return {
    sign: 1,
    intensity: 0.5,
    rawDelta: 1,
    ...overrides,
  }
}

describe('tokens: describeChange & tokensForDelta', () => {
  it('returns [] for identical recipe references, equal clones, and unchanged drafts', () => {
    const base = newRecipe()
    expect(describeChange(base, base)).toEqual([])
    expect(describeChange(base, clone(base))).toEqual([])

    const edited = clone(base)
    edited.exposure = 0.6
    edited.contrast = -15
    edited.look = 'nordlys'
    edited.masks.push(newMask('radial', { id: 1 }))
    edited.masks[0].adj.shadows = 20
    expect(describeChange(edited, clone(edited))).toEqual([])
    expect(describeChange(edited, edited)).toEqual([])
  })

  it('handles every assistant Delta key with both signs and clamps intensity to [0.25, 1]', () => {
    const expectedKeys: BaseTokenKind[] = [
      'exposure',
      'contrast',
      'temp',
      'tint',
      'highlights',
      'shadows',
      'whites',
      'blacks',
      'vibrance',
      'saturation',
      'clarity',
      'dehaze',
    ]
    expect([...BASE_KEYS].sort()).toEqual([...expectedKeys].sort())

    for (const key of expectedKeys) {
      const [lo, hi] = limits[key]
      const span = hi - lo
      const tiny = span * 0.001
      const huge = span * 5

      for (const sign of [1, -1] as const) {
        const base = newRecipe()
        const nextTiny = clone(base)
        nextTiny[key] = sign * tiny
        const tokensTiny = describeChange(base, nextTiny)
        expect(tokensTiny).toHaveLength(1)
        expect(tokensTiny[0].kind).toBe(key)
        expect(tokensTiny[0].sign).toBe(sign)
        expect(tokensTiny[0].rawDelta).toBeCloseTo(sign * tiny, 8)
        expect(tokensTiny[0].intensity).toBe(0.25)

        const nextFull = clone(base)
        nextFull[key] = sign * hi
        const tokensFull = describeChange(base, nextFull)
        expect(tokensFull).toHaveLength(1)
        expect(tokensFull[0].kind).toBe(key)
        expect(tokensFull[0].sign).toBe(sign)
        expect(tokensFull[0].intensity).toBe(1)

        const deltaTiny: Delta = { [key]: sign * tiny }
        const dt = tokensForDelta(deltaTiny)
        expect(dt).toHaveLength(1)
        expect(dt[0].kind).toBe(key)
        expect(dt[0].sign).toBe(sign)
        expect(dt[0].intensity).toBe(0.25)

        const deltaHuge: Delta = { [key]: sign * huge }
        const dh = tokensForDelta(deltaHuge)
        expect(dh).toHaveLength(1)
        expect(dh[0].kind).toBe(key)
        expect(dh[0].sign).toBe(sign)
        expect(dh[0].intensity).toBe(1)
      }
    }
  })

  it('ignores null, undefined, zero, and non-finite values in tokensForDelta', () => {
    expect(tokensForDelta(null)).toEqual([])
    expect(tokensForDelta(undefined)).toEqual([])
    expect(tokensForDelta({})).toEqual([])
    expect(tokensForDelta({ exposure: 0, contrast: Number.NaN, temp: Number.POSITIVE_INFINITY })).toEqual([])

    const targeted = tokensForDelta({ exposure: 0.5 }, { target: { u: 1.4, v: -0.2 } })
    expect(targeted).toHaveLength(1)
    expect(targeted[0].target).toEqual({ u: 1, v: 0 })
  })

  it('emits look tokens for switching, removing, lookAmt, and lookMood', () => {
    const base = newRecipe()

    const cool = clone(base)
    cool.look = 'nordlys'
    const coolTokens = describeChange(base, cool)
    expect(coolTokens).toHaveLength(1)
    expect(coolTokens[0]).toMatchObject({ kind: 'look', sign: 1, lookId: 'nordlys', lookFamily: 'Cool' })

    const warm = clone(base)
    warm.look = 'goldenhr'
    const warmTokens = describeChange(base, warm)
    expect(warmTokens[0]).toMatchObject({ kind: 'look', sign: 1, lookId: 'goldenhr', lookFamily: 'Warm' })

    const mono = clone(base)
    mono.look = 'noir'
    const monoTokens = describeChange(base, mono)
    expect(monoTokens[0]).toMatchObject({ kind: 'look', sign: 1, lookId: 'noir', lookFamily: 'Mono' })

    const removed = clone(warm)
    removed.look = 'none'
    const removedTokens = describeChange(warm, removed)
    expect(removedTokens[0]).toMatchObject({ kind: 'look', sign: -1, lookId: 'none' })

    const amtUp = clone(warm)
    amtUp.lookAmt = 95
    expect(describeChange(warm, amtUp)[0]).toMatchObject({
      kind: 'look',
      sign: 1,
      rawDelta: 25,
      lookId: 'goldenhr',
      lookFamily: 'Warm',
    })

    const amtDown = clone(warm)
    amtDown.lookAmt = 30
    expect(describeChange(warm, amtDown)[0]).toMatchObject({
      kind: 'look',
      sign: -1,
      rawDelta: -40,
      lookId: 'goldenhr',
    })

    const moodUp = clone(cool)
    moodUp.lookMood = 40
    expect(describeChange(cool, moodUp)[0]).toMatchObject({
      kind: 'look',
      sign: 1,
      rawDelta: 40,
      lookId: 'nordlys',
    })

    const moodDown = clone(cool)
    moodDown.lookMood = -25
    expect(describeChange(cool, moodDown)[0]).toMatchObject({
      kind: 'look',
      sign: -1,
      rawDelta: -25,
      lookId: 'nordlys',
    })

    // Adjusting amount or mood while look is 'none' does not emit a look token
    const noneAmt = clone(base)
    noneAmt.lookAmt = 20
    noneAmt.lookMood = 30
    expect(describeChange(base, noneAmt)).toEqual([])
  })

  it('detects finishing effects, texture, blur, geo, retouch spots, and mask additions/removals', () => {
    const base = newRecipe()

    const cases: { mutate: (r: Recipe) => void; kind: TokenKind; sign?: 1 | -1 }[] = [
      { mutate: r => { r.texture = 30 }, kind: 'clarity', sign: 1 },
      { mutate: r => { r.vignette = -35 }, kind: 'vignette', sign: -1 },
      { mutate: r => { r.grain = 40 }, kind: 'grain', sign: 1 },
      { mutate: r => { r.bloom = 25 }, kind: 'bloom', sign: 1 },
      { mutate: r => { r.halation = 20 }, kind: 'halation', sign: 1 },
      { mutate: r => { r.glow = 30 }, kind: 'glow', sign: 1 },
      { mutate: r => { r.sharpen = 50 }, kind: 'sharpen', sign: 1 },
      { mutate: r => { r.nr = 40 }, kind: 'nr', sign: 1 },
      { mutate: r => { r.nrColor = 30 }, kind: 'nr', sign: 1 },
      { mutate: r => { r.tilt = 35 }, kind: 'blur', sign: 1 },
      { mutate: r => { r.motion = 25 }, kind: 'blur', sign: 1 },
      { mutate: r => { r.geo.crop = [0.05, 0.05, 0.95, 0.95] }, kind: 'geo', sign: 1 },
      { mutate: r => { r.geo.angle = 6 }, kind: 'geo', sign: 1 },
      { mutate: r => { r.geo.rot = 90 }, kind: 'geo', sign: 1 },
      { mutate: r => { r.geo.flipH = true }, kind: 'geo', sign: 1 },
      { mutate: r => { r.geo.flipV = true }, kind: 'geo', sign: 1 },
      { mutate: r => { r.geo.perspV = 12 }, kind: 'geo', sign: 1 },
      { mutate: r => { r.geo.perspH = -10 }, kind: 'geo', sign: 1 },
      { mutate: r => { r.spots.push({ x: 0.2, y: 0.3, r: 0.02, dx: 0.05, dy: 0, g: 1 }) }, kind: 'retouch', sign: 1 },
      { mutate: r => { r.masks.push(newMask('sky', { id: 10 })) }, kind: 'mask', sign: 1 },
    ]

    for (const c of cases) {
      const next = clone(base)
      c.mutate(next)
      const tokens = describeChange(base, next)
      expect(tokens.some(t => t.kind === c.kind && (c.sign ? t.sign === c.sign : true))).toBe(true)
    }

    // Spot removal and spot modification
    const withSpot = clone(base)
    withSpot.spots.push({ x: 0.2, y: 0.3, r: 0.02, dx: 0.05, dy: 0, g: 1 })
    expect(describeChange(withSpot, base)).toMatchObject([{ kind: 'retouch', sign: -1 }])

    const movedSpot = clone(withSpot)
    movedSpot.spots[0].x = 0.28
    expect(describeChange(withSpot, movedSpot)).toMatchObject([{ kind: 'retouch', sign: 1, rawDelta: 0.6 }])

    // Mask removal preserves removed maskType
    const withMask = clone(base)
    withMask.masks.push(newMask('subject', { id: 22 }))
    expect(describeChange(withMask, base)).toMatchObject([{ kind: 'mask', sign: -1, maskType: 'subject' }])
  })

  it('surfaces mask.adj diffs for Point-and-Say additions and edits with { u, v } target preserved', () => {
    const base = newRecipe()
    const target = { u: 0.32, v: 0.64 }

    // Added mask carrying non-zero adjustments
    const withAdded = clone(base)
    const m = newMask('radial', { id: 1 })
    m.adj.exposure = 0.8
    m.adj.shadows = 35
    withAdded.masks.push(m)

    const addedTokens = describeChange(base, withAdded, { target })
    const kinds = addedTokens.map(t => t.kind)
    expect(kinds).toEqual(['exposure', 'shadows', 'mask'])
    for (const t of addedTokens) {
      expect(t.maskType).toBe('radial')
      expect(t.target).toEqual(target)
    }
    expect(addedTokens[0].sign).toBe(1)
    expect(addedTokens[1].sign).toBe(1)

    // Edited existing mask adj
    const edited = clone(withAdded)
    edited.masks[0].adj.exposure = -0.4
    edited.masks[0].adj.blur = 25
    const editTokens = describeChange(withAdded, edited, { target })
    expect(editTokens.map(t => t.kind)).toEqual(['exposure', 'blur'])
    expect(editTokens[0]).toMatchObject({
      kind: 'exposure',
      sign: -1,
      maskType: 'radial',
      target,
    })
    expect(editTokens[0].rawDelta).toBeCloseTo(-1.2, 8)
    expect(editTokens[1]).toMatchObject({
      kind: 'blur',
      sign: 1,
      rawDelta: 25,
      maskType: 'radial',
      target,
    })
  })
})

describe('tokens: ordering, pairing, and duration', () => {
  it('orders tokens according to LEAD_PRIORITY', () => {
    expect(LEAD_PRIORITY.indexOf('look')).toBeLessThan(LEAD_PRIORITY.indexOf('exposure'))
    expect(LEAD_PRIORITY.indexOf('exposure')).toBeLessThan(LEAD_PRIORITY.indexOf('temp'))
    expect(LEAD_PRIORITY.indexOf('temp')).toBeLessThan(LEAD_PRIORITY.indexOf('tint'))
    expect(LEAD_PRIORITY.indexOf('tint')).toBeLessThan(LEAD_PRIORITY.indexOf('contrast'))
    expect(LEAD_PRIORITY.indexOf('contrast')).toBeLessThan(LEAD_PRIORITY.indexOf('highlights'))
    expect(LEAD_PRIORITY.indexOf('shadows')).toBeLessThan(LEAD_PRIORITY.indexOf('vibrance'))
    expect(LEAD_PRIORITY.indexOf('saturation')).toBeLessThan(LEAD_PRIORITY.indexOf('whites'))
    expect(LEAD_PRIORITY.indexOf('blacks')).toBeLessThan(LEAD_PRIORITY.indexOf('clarity'))
    expect(LEAD_PRIORITY.indexOf('dehaze')).toBeLessThan(LEAD_PRIORITY.indexOf('vignette'))
    expect(LEAD_PRIORITY.indexOf('grain')).toBeLessThan(LEAD_PRIORITY.indexOf('sharpen'))
    expect(LEAD_PRIORITY.indexOf('bloom')).toBeLessThan(LEAD_PRIORITY.indexOf('geo'))
    expect(LEAD_PRIORITY.indexOf('geo')).toBeLessThan(LEAD_PRIORITY.indexOf('mask'))
    expect(LEAD_PRIORITY.indexOf('mask')).toBeLessThan(LEAD_PRIORITY.indexOf('retouch'))

    const ordered = tokensForDelta({
      dehaze: 15,
      blacks: -10,
      contrast: 20,
      tint: 5,
      temp: -12,
      exposure: 0.5,
      saturation: 8,
      shadows: 14,
    })
    expect(ordered.map(t => t.kind)).toEqual([
      'exposure',
      'temp',
      'tint',
      'contrast',
      'shadows',
      'saturation',
      'blacks',
      'dehaze',
    ])

    const base = newRecipe()
    const next = clone(base)
    next.spots.push({ x: 0.5, y: 0.5, r: 0.03, dx: 0.02, dy: 0, g: 1 })
    next.exposure = 0.4
    next.look = 'noir'
    next.geo.angle = 3
    expect(describeChange(base, next).map(t => t.kind)).toEqual(['look', 'exposure', 'geo', 'retouch'])
  })

  it('selectLeadAndSupport never pairs two tokens from the same family and returns at most 2', () => {
    expect(selectLeadAndSupport([])).toBeNull()

    const solo = makeToken({ kind: 'exposure' })
    expect(selectLeadAndSupport([solo])).toEqual({ lead: solo })

    const sameGels = selectLeadAndSupport([
      makeToken({ kind: 'temp', sign: 1 }),
      makeToken({ kind: 'tint', sign: -1 }),
    ])
    expect(sameGels).toEqual({ lead: expect.objectContaining({ kind: 'temp' }) })

    const skipped = selectLeadAndSupport([
      makeToken({ kind: 'highlights', sign: -1 }),
      makeToken({ kind: 'shadows', sign: 1 }),
      makeToken({ kind: 'vibrance', sign: 1 }),
      makeToken({ kind: 'exposure', sign: 1 }),
    ])
    expect(skipped?.lead.kind).toBe('highlights')
    expect(skipped?.support?.kind).toBe('vibrance')
    expect(Object.keys(skipped!)).toHaveLength(2)

    const glowOnly = selectLeadAndSupport([
      makeToken({ kind: 'bloom' }),
      makeToken({ kind: 'halation' }),
      makeToken({ kind: 'glow' }),
    ])
    expect(glowOnly?.support).toBeUndefined()
  })

  it('bounds durationForToken cleanly within 1000..1800 ms', () => {
    expect(durationForToken(makeToken({ kind: 'exposure', intensity: 0 }))).toBe(1200)
    expect(durationForToken(makeToken({ kind: 'exposure', intensity: -5 }))).toBe(1200)
    expect(durationForToken(makeToken({ kind: 'exposure', intensity: 0.25 }))).toBe(1200)
    expect(durationForToken(makeToken({ kind: 'exposure', intensity: 0.5 }))).toBe(1400)
    expect(durationForToken(makeToken({ kind: 'exposure', intensity: 1 }))).toBe(1800)
    expect(durationForToken(makeToken({ kind: 'exposure', intensity: 4 }))).toBe(1800)

    for (const intensity of [-1, 0, 0.25, 0.4, 0.65, 0.9, 1, 2]) {
      const d = durationForToken(makeToken({ kind: 'contrast', intensity }))
      expect(d).toBeGreaterThanOrEqual(1000)
      expect(d).toBeLessThanOrEqual(1800)
    }
  })
})
