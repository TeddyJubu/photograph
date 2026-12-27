import { lookById } from '../../engine/model/looks'
import { rangeOf, type MaskAdj, type MaskType, type Recipe, type Sliders } from '../../engine/model/recipe'
import { limits, type Delta } from '../assistant/context'

// ponytail: the sliders the lamp animates, pinned so new assistant sliders
// (texture, sharpen, lookAmt…) don't emit tokens without visuals.
export const BASE_KEYS = ['exposure', 'contrast', 'temp', 'tint', 'highlights', 'shadows', 'whites', 'blacks',
  'vibrance', 'saturation', 'clarity', 'dehaze'] as const satisfies readonly (keyof Delta)[]
export type BaseTokenKind = typeof BASE_KEYS[number]

export type TokenKind =
  | BaseTokenKind
  | 'look'
  | 'vignette'
  | 'grain'
  | 'bloom'
  | 'halation'
  | 'glow'
  | 'sharpen'
  | 'nr'
  | 'blur'
  | 'geo'
  | 'mask'
  | 'retouch'

export type EditToken = {
  kind: TokenKind
  sign: 1 | -1
  intensity: number // clamped 0.25..1
  rawDelta: number
  lookId?: string
  lookFamily?: string
  maskType?: MaskType
  target?: { u: number; v: number }
}

export type DescribeOptions = {
  target?: { u: number; v: number }
}

// Higher index = lower priority. Order mirrors the plan:
// look > exposure > temp/tint > contrast > highlights/shadows > vibrance/saturation
// > whites/blacks > clarity/dehaze > vignette/grain > sharpen/nr/blur/bloom > geometry/mask/retouch
export const LEAD_PRIORITY: readonly TokenKind[] = [
  'look',
  'exposure',
  'temp',
  'tint',
  'contrast',
  'highlights',
  'shadows',
  'vibrance',
  'saturation',
  'whites',
  'blacks',
  'clarity',
  'dehaze',
  'vignette',
  'grain',
  'sharpen',
  'nr',
  'blur',
  'bloom',
  'halation',
  'glow',
  'geo',
  'mask',
  'retouch',
]

const PRIORITY_INDEX = new Map<TokenKind, number>(LEAD_PRIORITY.map((kind, i) => [kind, i]))

// Semantic grouping for pairing a lead token with a supporting one: two
// tokens in the same family would read as one adjustment, so only one plays.
export function family(kind: TokenKind) {
  switch (kind) {
    case 'temp': case 'tint': return 'white-balance'
    case 'shadows': case 'highlights': return 'dynamic-range'
    case 'whites': case 'blacks': return 'endpoints'
    case 'vibrance': case 'saturation': return 'color'
    case 'bloom': case 'glow': case 'halation': return 'diffusion'
    default: return kind
  }
}

const MASK_ADJ_MAP: readonly { key: keyof MaskAdj; kind: TokenKind; span: number }[] = [
  { key: 'exposure', kind: 'exposure', span: 5 },
  { key: 'contrast', kind: 'contrast', span: 100 },
  { key: 'highlights', kind: 'highlights', span: 100 },
  { key: 'shadows', kind: 'shadows', span: 100 },
  { key: 'whites', kind: 'whites', span: 100 },
  { key: 'blacks', kind: 'blacks', span: 100 },
  { key: 'temp', kind: 'temp', span: 100 },
  { key: 'tint', kind: 'tint', span: 100 },
  { key: 'saturation', kind: 'saturation', span: 100 },
  { key: 'texture', kind: 'clarity', span: 100 },
  { key: 'clarity', kind: 'clarity', span: 100 },
  { key: 'dehaze', kind: 'dehaze', span: 100 },
  { key: 'sharpen', kind: 'sharpen', span: 100 },
  { key: 'noise', kind: 'nr', span: 100 },
  { key: 'blur', kind: 'blur', span: 100 },
]

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function normIntensity(absDelta: number, span: number): number {
  const safeSpan = span > 0 ? span : 1
  // Divide by half-range so typical assistant edits (e.g. +0.4 EV or +20 shadows)
  // read clearly without flattening everything to the floor.
  return clamp(absDelta / (safeSpan * 0.5), 0.25, 1)
}

function makeToken(
  kind: TokenKind,
  rawDelta: number,
  span: number,
  extra?: Pick<EditToken, 'lookId' | 'lookFamily' | 'maskType' | 'target'>,
): EditToken {
  const sign: 1 | -1 = rawDelta < 0 ? -1 : 1
  const token: EditToken = {
    kind,
    sign,
    intensity: normIntensity(Math.abs(rawDelta), span),
    rawDelta,
  }
  if (extra?.lookId !== undefined) token.lookId = extra.lookId
  if (extra?.lookFamily !== undefined) token.lookFamily = extra.lookFamily
  if (extra?.maskType !== undefined) token.maskType = extra.maskType
  if (extra?.target) token.target = { u: clamp(extra.target.u, 0, 1), v: clamp(extra.target.v, 0, 1) }
  return token
}

function sortByPriority(tokens: EditToken[]): EditToken[] {
  return tokens.sort((a, b) => {
    const pa = PRIORITY_INDEX.get(a.kind) ?? 999
    const pb = PRIORITY_INDEX.get(b.kind) ?? 999
    if (pa !== pb) return pa - pb
    return b.intensity - a.intensity
  })
}

function sliderSpan(key: keyof Sliders): number {
  const [lo, hi] = rangeOf(key)
  return hi - lo
}

/**
 * Map an Assistant Delta patch directly into ordered EditTokens.
 */
export function tokensForDelta(delta: Delta | null | undefined, options?: DescribeOptions): EditToken[] {
  if (!delta || typeof delta !== 'object') return []
  const tokens: EditToken[] = []
  for (const key of BASE_KEYS) {
    const value = delta[key]
    if (!isFiniteNum(value) || value === 0) continue
    const [lo, hi] = limits[key]
    tokens.push(makeToken(key, value, (hi - lo) * 0.5, { target: options?.target }))
  }
  return sortByPriority(tokens)
}

function geoChanged(prev: Recipe['geo'], next: Recipe['geo']): number {
  let diff = 0
  for (let i = 0; i < 4; i++) diff = Math.max(diff, Math.abs(next.crop[i] - prev.crop[i]))
  diff = Math.max(diff, Math.abs(next.angle - prev.angle) / 45)
  if (next.rot !== prev.rot) diff = Math.max(diff, 0.5)
  if (next.flipH !== prev.flipH || next.flipV !== prev.flipV) diff = Math.max(diff, 0.45)
  diff = Math.max(diff, Math.abs((next.perspV ?? 0) - (prev.perspV ?? 0)) / 100)
  diff = Math.max(diff, Math.abs((next.perspH ?? 0) - (prev.perspH ?? 0)) / 100)
  return diff
}

function spotsChanged(prev: Recipe['spots'], next: Recipe['spots']): number {
  if (next.length !== prev.length) return next.length > prev.length ? 1 : -1
  for (let i = 0; i < next.length; i++) {
    const a = prev[i], b = next[i]
    if (a.x !== b.x || a.y !== b.y || a.r !== b.r || a.dx !== b.dx || a.dy !== b.dy || a.g !== b.g) return 0.6
  }
  return 0
}

/**
 * Pure diff over two Recipe snapshots. Emits ordered EditTokens (highest priority first).
 * Captures top-level sliders, newly added or edited mask adjustments (for Point-and-Say),
 * looks, finishing effects, geometry, masks, and retouch spots.
 */
export function describeChange(prev: Recipe, next: Recipe, options?: DescribeOptions): EditToken[] {
  if (prev === next) return []
  const target = options?.target
  const byKind = new Map<TokenKind, EditToken>()

  const record = (token: EditToken) => {
    const existing = byKind.get(token.kind)
    if (!existing || token.intensity > existing.intensity) byKind.set(token.kind, token)
  }

  // Look change
  if (prev.look !== next.look || (next.look !== 'none' && (prev.lookAmt !== next.lookAmt || prev.lookMood !== next.lookMood))) {
    const look = lookById(next.look)
    const raw = prev.look !== next.look
      ? (next.look === 'none' ? -Math.max(1, prev.lookAmt) : Math.max(1, next.lookAmt))
      : ((next.lookAmt - prev.lookAmt) || (next.lookMood - prev.lookMood))
    if (raw !== 0) {
      record(makeToken('look', raw, 100, {
        lookId: next.look,
        lookFamily: look.fam ?? 'Classic',
        target,
      }))
    }
  }

  // Top-level assistant base sliders
  for (const key of BASE_KEYS) {
    const d = next[key] - prev[key]
    if (isFiniteNum(d) && d !== 0) {
      record(makeToken(key, d, sliderSpan(key) * 0.5, { target }))
    }
  }

  // Extra top-level recipe sliders
  const textureDiff = next.texture - prev.texture
  if (isFiniteNum(textureDiff) && textureDiff !== 0) {
    record(makeToken('clarity', textureDiff, sliderSpan('texture') * 0.5, { target }))
  }

  const extraSliders: readonly { key: keyof Sliders; kind: TokenKind }[] = [
    { key: 'vignette', kind: 'vignette' },
    { key: 'grain', kind: 'grain' },
    { key: 'bloom', kind: 'bloom' },
    { key: 'halation', kind: 'halation' },
    { key: 'glow', kind: 'glow' },
    { key: 'sharpen', kind: 'sharpen' },
    { key: 'nr', kind: 'nr' },
    { key: 'nrColor', kind: 'nr' },
    { key: 'tilt', kind: 'blur' },
    { key: 'motion', kind: 'blur' },
  ]
  for (const { key, kind } of extraSliders) {
    const d = next[key] - prev[key]
    if (isFiniteNum(d) && d !== 0) {
      record(makeToken(kind, d, sliderSpan(key) * 0.5, { target }))
    }
  }

  // Geometry
  const gDiff = geoChanged(prev.geo, next.geo)
  if (gDiff > 0) record(makeToken('geo', gDiff, 1, { target }))

  // Spots (retouch / heal / clone)
  const sDiff = spotsChanged(prev.spots, next.spots)
  if (sDiff !== 0) record(makeToken('retouch', sDiff, 1, { target }))

  // Masks and per-mask adjustment diffs (covers Point-and-Say applies cleanly)
  const prevLen = prev.masks.length
  const nextLen = next.masks.length
  if (nextLen !== prevLen) {
    const added = nextLen > prevLen ? next.masks[nextLen - 1] : prev.masks[prevLen - 1]
    record(makeToken('mask', nextLen > prevLen ? 1 : -1, 1, {
      maskType: added?.type,
      target,
    }))
    // If a mask was added with non-zero adjustments (e.g. Point-and-Say or Background Blur),
    // also surface its slider tokens while keeping the target anchor.
    if (nextLen > prevLen) {
      for (let i = prevLen; i < nextLen; i++) {
        const adj = next.masks[i]?.adj
        if (!adj) continue
        for (const spec of MASK_ADJ_MAP) {
          const val = adj[spec.key]
          if (isFiniteNum(val) && val !== 0) {
            record(makeToken(spec.kind, val, spec.span, { maskType: next.masks[i].type, target }))
          }
        }
      }
    }
  }
  const shared = Math.min(prevLen, nextLen)
  for (let i = 0; i < shared; i++) {
    const pa = prev.masks[i]?.adj
    const na = next.masks[i]?.adj
    if (!pa || !na || pa === na) continue
    for (const spec of MASK_ADJ_MAP) {
      const d = na[spec.key] - pa[spec.key]
      if (isFiniteNum(d) && d !== 0) {
        record(makeToken(spec.kind, d, spec.span, { maskType: next.masks[i].type, target }))
      }
    }
  }

  return sortByPriority(Array.from(byKind.values()))
}

/**
 * Pick the lead token plus at most one supporting token from a different
 * semantic family so the caption describes two distinct adjustments.
 */
export function selectLeadAndSupport(tokens: readonly EditToken[]): { lead: EditToken; support?: EditToken } | null {
  if (!tokens.length) return null
  const lead = tokens[0]
  const leadFamily = family(lead.kind)
  const support = tokens.slice(1).find(token => family(token.kind) !== leadFamily)
  return support ? { lead, support } : { lead }
}

export function durationForToken(token: EditToken): number {
  const k = clamp(token.intensity, 0.25, 1)
  return Math.round(1000 + k * 800)
}
