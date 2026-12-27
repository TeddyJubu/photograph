// Safe, local-only helpers shared by the co-editor: bounded slider/mask/look/
// geometry suggestions and a privacy-safe snapshot with objective pixel
// telemetry plus minimal recipe context for a model.
import { autoLevel } from '../../engine/analysis/assist'
import { autoParams, computeStats, sceneGuess, type ImageStats } from '../../engine/analysis/enhance'
import { EngineSession } from '../../engine/gl/engine'
import { clamp, oklab, toLin } from '../../engine/math/color'
import { geoMatrix, m3ap, outSize } from '../../engine/math/geometry'
import { lookIds } from '../../engine/model/looks'
import {
  MAX_MASKS,
  newRecipe,
  type Aspect,
  type Geometry,
  type Mask,
  type MaskType,
  type Recipe,
} from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import { cloneRecipe } from '../../engine/replay'
import type { Card } from './cards'

const range = (min: number, max: number): readonly [number, number] =>
  Object.freeze([min, max] as const)

// Editable global sliders exposed to the assistant. Every bound matches
// rangeOf(key) in src/engine/model/recipe.ts.
export const limits = Object.freeze({
  exposure: range(-5, 5),
  contrast: range(-100, 100),
  temp: range(-100, 100),
  tint: range(-100, 100),
  highlights: range(-100, 100),
  shadows: range(-100, 100),
  whites: range(-100, 100),
  blacks: range(-100, 100),
  vibrance: range(-100, 100),
  saturation: range(-100, 100),
  texture: range(-100, 100),
  clarity: range(-100, 100),
  dehaze: range(-100, 100),
  sharpen: range(0, 150),
  nr: range(0, 100),
  nrColor: range(0, 100),
  vignette: range(-100, 100),
  grain: range(0, 100),
  lookAmt: range(0, 100),
  lookMood: range(-100, 100),
})

// Mask adjustment bounds match sidecar.ts and LayersPanel.tsx:
// exposure is [-4, 4] on masks (not [-5, 5]), and noise/blur are [0, 100].
export const maskLimits = Object.freeze({
  exposure: range(-4, 4),
  contrast: range(-100, 100),
  highlights: range(-100, 100),
  shadows: range(-100, 100),
  whites: range(-100, 100),
  blacks: range(-100, 100),
  temp: range(-100, 100),
  tint: range(-100, 100),
  hue: range(-100, 100),
  saturation: range(-100, 100),
  texture: range(-100, 100),
  clarity: range(-100, 100),
  dehaze: range(-100, 100),
  sharpen: range(-100, 100),
  noise: range(0, 100),
  blur: range(0, 100),
})

export type SliderKey = keyof typeof limits
export type MaskSliderKey = keyof typeof maskLimits
export type Delta = Partial<Record<SliderKey, number>>
export type MaskDelta = Partial<Record<MaskSliderKey, number>>

export type SelectionSummary = {
  coveragePct: number
  bounds: [number, number, number, number]
  meanLuma: number
  frameLuma?: number
  clipHiPct: number
  clipLoPct: number
  chroma: number
  cast: 'warm' | 'cool' | 'green' | 'magenta' | 'neutral'
}

export type Telemetry = {
  size: [number, number]
  aspect: number
  tone: { p01: number; p10: number; p50: number; p90: number; p99: number; spread: number }
  clip: { hi: number; lo: number; blown: number }
  chroma: number
  darkLow: number
  wb?: { tempHint: number; tintHint: number; neutralFrac: number; skyFrac: number }
  scene: { backlit: boolean; night: boolean; hazy: boolean }
  detectors?: Partial<Record<'sky' | 'subject' | 'skin', number>>
  suggestedLevelDeg?: number
}

export const SNAPSHOT_MAX_EDGE = 1280
const SNAPSHOT_QUALITY = 0.88
const MAX_SNAPSHOT_BASE64 = 3_500_000
const TELEMETRY_MAX_EDGE = 256
const SLIDER_KEYS = Object.keys(limits) as SliderKey[]
const MASK_SLIDER_KEYS = Object.keys(maskLimits) as MaskSliderKey[]
const BUILT_IN_LOOKS = new Set<string>(lookIds)
const VALID_MASK_TYPES = new Set<MaskType>([
  'brush', 'linear', 'radial', 'sky', 'subject', 'lum', 'color', 'layer',
])
const NEUTRAL = newRecipe()

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function round(value: number, decimals = 3): number {
  const f = 10 ** decimals
  const out = Math.round(value * f) / f
  return out === 0 ? 0 : out
}

export function isBuiltInLook(value: unknown): value is string {
  return typeof value === 'string' && BUILT_IN_LOOKS.has(value)
}

function additiveGlobal(current: number, delta: number, key: SliderKey): number {
  const base = isFiniteNumber(current) ? current : 0
  const [min, max] = limits[key]
  const next = clamp(base + delta, min, max)
  return next === 0 ? 0 : next
}

function additiveMask(current: number, delta: number, key: MaskSliderKey): number {
  const base = isFiniteNumber(current) ? current : 0
  const [min, max] = maskLimits[key]
  const next = clamp(base + delta, min, max)
  return next === 0 ? 0 : next
}

// Additive delta range for a slider: symmetric around zero so models and users
// can roll back positive-only engine sliders (e.g. lookAmt -10, blur -20),
// while the resulting recipe value stays strictly within [min, max].
export function deltaRange(bounds: readonly [number, number]): readonly [number, number] {
  const [min, max] = bounds
  return [min < 0 ? min : -max, max]
}

function colorCast(meanA: number, meanB: number, chroma: number): SelectionSummary['cast'] {
  if (chroma < 0.015) return 'neutral'
  if (Math.abs(meanB) >= Math.abs(meanA) * 1.15) return meanB > 0 ? 'warm' : 'cool'
  return meanA < 0 ? 'green' : 'magenta'
}

// Compute privacy-safe numeric statistics for a Point-and-Say mask inside the
// cropped output frame so the model knows region size, bounds, tone, and cast.
export function summarizeSelection(
  image: Pick<OpenPhoto, 'source' | 'grid'>,
  recipe: Recipe,
  selection?: Mask,
): SelectionSummary | undefined {
  const raster = selection?.raster
  const grid = image?.grid
  if (!raster || !grid || grid.w < 4 || grid.h < 4 || grid.px.length < grid.w * grid.h * 4) {
    return undefined
  }
  const side = Math.round(Math.sqrt(raster.length))
  if (side < 4 || side * side !== raster.length) return undefined

  const inv = geoMatrix(image.source, recipe.geo)
  const samples = 64
  let weightSum = 0
  let count = 0
  let sumY = 0
  let sumHi = 0
  let sumLo = 0
  let sumA = 0
  let sumB = 0
  let sumC = 0
  let minU = 1, minV = 1, maxU = 0, maxV = 0
  const total = samples * samples

  for (let sy = 0; sy < samples; sy++) {
    const v = (sy + 0.5) / samples
    for (let sx = 0; sx < samples; sx++) {
      const u = (sx + 0.5) / samples
      const [x, y] = m3ap(inv, u, v)
      if (x < 0 || x >= 1 || y < 0 || y >= 1) continue
      const mx = clamp(Math.floor(x * side), 0, side - 1)
      const my = clamp(Math.floor(y * side), 0, side - 1)
      const w = raster[my * side + mx] / 255
      if (w < 0.25) continue

      const gx = clamp(Math.floor(x * grid.w), 0, grid.w - 1)
      const gy = clamp(Math.floor(y * grid.h), 0, grid.h - 1)
      const i = (gy * grid.w + gx) * 4
      const r = grid.px[i]
      const g = grid.px[i + 1]
      const b = grid.px[i + 2]
      const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
      const lab = oklab(toLin(r / 255), toLin(g / 255), toLin(b / 255))

      weightSum += w
      count++
      sumY += luma * w
      if (luma >= 250 / 255) sumHi += w
      if (luma <= 10 / 255) sumLo += w
      sumA += lab[1] * w
      sumB += lab[2] * w
      sumC += Math.hypot(lab[1], lab[2]) * w
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }
  }

  if (!count || weightSum <= 0) return undefined
  const frameStats = computeStats(grid.px, grid.w, grid.h)
  const meanA = sumA / weightSum
  const meanB = sumB / weightSum
  const chroma = sumC / weightSum
  return {
    coveragePct: round((count / total) * 100, 1),
    bounds: [round(minU, 2), round(minV, 2), round(maxU, 2), round(maxV, 2)],
    meanLuma: round(sumY / weightSum, 2),
    frameLuma: round(frameStats.p50, 2),
    clipHiPct: round((sumHi / weightSum) * 100, 1),
    clipLoPct: round((sumLo / weightSum) * 100, 1),
    chroma: round(chroma, 3),
    cast: colorCast(meanA, meanB, chroma),
  }
}

// Describe a Point-and-Say target using only normalized coordinates in the
// cropped frame the user clicked, plus optional objective region statistics.
export function describePoint(
  point?: { readonly u: number; readonly v: number } | null,
  summary?: SelectionSummary,
): string {
  const parts: string[] = []
  if (point && isFiniteNumber(point.u) && isFiniteNumber(point.v)) {
    const u = clamp(point.u, 0, 1)
    const v = clamp(point.v, 0, 1)
    parts.push(`Selected point in the cropped image (normalized coordinates): u=${u.toFixed(3)}, v=${v.toFixed(3)}.`)
  }
  if (summary) {
    const [u0, v0, u1, v1] = summary.bounds
    const rel = summary.frameLuma !== undefined ? ` (frame median ${summary.frameLuma.toFixed(2)})` : ''
    parts.push(
      `Selected region stats: ~${summary.coveragePct.toFixed(1)}% of frame, bounds u=[${u0.toFixed(2)}, ${u1.toFixed(2)}], v=[${v0.toFixed(2)}, ${v1.toFixed(2)}], mean luma ${summary.meanLuma.toFixed(2)}${rel}, dark ${summary.clipLoPct.toFixed(1)}%, blown ${summary.clipHiPct.toFixed(1)}%, chroma ${summary.chroma.toFixed(3)}, cast ${summary.cast}.`,
    )
  }
  return parts.join(' ')
}

// Keep the selected mask in the effective recipe used for context and preview.
// The shallow copy preserves mask identity, so id-less selections still match.
export function withSelection(base: Recipe, selection?: Mask): Recipe {
  if (!selection) return base
  if (!Array.isArray(base.masks)) throw new RangeError('Recipe has no masks.')
  if (findExistingMaskIndex(base.masks, selection) >= 0) return base
  if (base.masks.length >= MAX_MASKS) throw new RangeError('Recipe exceeds the mask limit.')
  return { ...base, masks: [...base.masks, selection] }
}

function findExistingMaskIndex(masks: readonly Mask[], selection: Mask): number {
  const byReference = masks.indexOf(selection)
  if (byReference >= 0) return byReference
  if (selection && typeof selection === 'object' && selection.id != null) {
    const matches: number[] = []
    masks.forEach((mask, index) => {
      if (mask && mask.id === selection.id) matches.push(index)
    })
    if (matches.length === 1) return matches[0]
  }
  return -1
}

// Return only finite, recognized sliders that can change the target. MaskAdj
// has no vibrance/nr/nrColor/vignette/grain/lookAmt/lookMood channels, and
// mask exposure is bounded to [-4, 4].
export function applicableDelta(delta: Delta | MaskDelta | null | undefined, selection?: Mask): Delta | MaskDelta {
  if (!delta || typeof delta !== 'object') return {}
  const patch = delta as Record<string, unknown>
  if (selection) {
    const adj = selection.adj as unknown as Record<string, number> | undefined
    const out: MaskDelta = {}
    for (const key of MASK_SLIDER_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
      const value = patch[key]
      if (!isFiniteNumber(value)) continue
      if (!adj || !(key in adj)) continue
      const [min, max] = deltaRange(maskLimits[key])
      const clamped = clamp(value, min, max)
      out[key] = clamped === 0 ? 0 : clamped
    }
    return out
  }
  const out: Delta = {}
  for (const key of SLIDER_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
    const value = patch[key]
    if (!isFiniteNumber(value)) continue
    const [min, max] = deltaRange(limits[key])
    const clamped = clamp(value, min, max)
    out[key] = clamped === 0 ? 0 : clamped
  }
  return out
}

function findSelectedMask(masks: readonly Mask[], selection: Mask): number {
  const byReference = masks.indexOf(selection)
  if (byReference >= 0) return byReference
  if (selection && typeof selection === 'object' && selection.id != null) {
    const matches: number[] = []
    masks.forEach((mask, index) => {
      if (mask && mask.id === selection.id) matches.push(index)
    })
    if (matches.length === 1) return matches[0]
    if (matches.length > 1) throw new RangeError('Selected mask is ambiguous.')
  }
  throw new RangeError('Selected mask is not part of this recipe.')
}

// Returns a fresh recipe with only the recognized numeric sliders changed.
// Values are additive and clamped to exact engine ranges (exposure [-5, 5]
// globally, [-4, 4] on masks). When a mask is selected, only that mask's
// adjustments change; a stale or overflowing selection is rejected rather than
// silently applied globally or appended.
export function suggestion(base: Recipe, delta: Delta | MaskDelta, selection?: Mask): Recipe {
  const out = cloneRecipe(base)
  const patch = delta && typeof delta === 'object' ? (delta as Record<string, unknown>) : {}

  if (selection != null) {
    if (!Array.isArray(base.masks)) throw new RangeError('Recipe has no masks.')
    if (base.masks.length > MAX_MASKS) throw new RangeError('Recipe exceeds the mask limit.')
    const index = findSelectedMask(base.masks, selection)
    if (index >= MAX_MASKS) throw new RangeError('Selected mask exceeds the mask limit.')
    const mask = out.masks[index]
    if (!mask || !mask.adj) throw new RangeError('Selected mask is not editable.')
    for (const key of MASK_SLIDER_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
      const value = patch[key]
      if (!isFiniteNumber(value)) continue
      if (!(key in mask.adj)) continue
      const adj = mask.adj as unknown as Record<string, number>
      adj[key] = additiveMask(adj[key], value, key)
    }
    return out
  }

  for (const key of SLIDER_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
    const value = patch[key]
    if (!isFiniteNumber(value)) continue
    out[key] = additiveGlobal(out[key], value, key)
  }
  return out
}

function geoSummary(geo: Geometry): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {}
  if (isFiniteNumber(geo.angle) && Math.abs(geo.angle) >= 0.05) out.angle = round(geo.angle, 1)
  if (geo.rot) out.rot = geo.rot
  const aspect = geo.aspect as Aspect | undefined
  if (aspect && aspect !== 'orig') out.aspect = aspect
  const cropped = geo.crop.some((v, i) => Math.abs(v - NEUTRAL.geo.crop[i]) > 1e-3)
  if (cropped) out.cropped = true
  if (isFiniteNumber(geo.perspV) && geo.perspV !== 0) out.perspV = Math.round(geo.perspV)
  if (isFiniteNumber(geo.perspH) && geo.perspH !== 0) out.perspH = Math.round(geo.perspH)
  if (geo.flipH) out.flipH = true
  if (geo.flipV) out.flipV = true
  return Object.keys(out).length ? out : undefined
}

function statsToTelemetry(
  st: ImageStats,
  ow: number,
  oh: number,
  detectors?: Telemetry['detectors'],
  suggestedLevelDeg?: number,
): Telemetry {
  const auto = autoParams(st)
  const scene = sceneGuess(st)
  const telemetry: Telemetry = {
    size: [Math.round(ow), Math.round(oh)],
    aspect: round(ow / Math.max(1, oh), 2),
    tone: {
      p01: round(st.p01),
      p10: round(st.p10),
      p50: round(st.p50),
      p90: round(st.p90),
      p99: round(st.p99),
      spread: round(st.p90 - st.p10),
    },
    clip: {
      hi: round(st.fracHi),
      lo: round(st.fracLo),
      blown: round(st.fracClip),
    },
    chroma: round(st.chroma),
    darkLow: round(st.darkLow),
    scene: {
      backlit: scene.backlit,
      night: scene.night,
      hazy: scene.hazy,
    },
  }
  if (st.neutral) {
    telemetry.wb = {
      tempHint: auto.temp,
      tintHint: auto.tint,
      neutralFrac: round(st.neutralFrac),
      skyFrac: round(st.neutralSky),
    }
  }
  if (detectors && Object.keys(detectors).length > 0) telemetry.detectors = detectors
  if (isFiniteNumber(suggestedLevelDeg) && Math.abs(suggestedLevelDeg) >= 0.5) {
    telemetry.suggestedLevelDeg = round(suggestedLevelDeg, 1)
  }
  return telemetry
}

function downsampleRgba(
  src: Uint8Array | Uint8ClampedArray,
  sw: number,
  sh: number,
  maxEdge = TELEMETRY_MAX_EDGE,
): { px: Uint8Array; w: number; h: number } | undefined {
  if (sw < 4 || sh < 4 || src.length < sw * sh * 4) return undefined
  const scale = Math.min(1, maxEdge / Math.max(sw, sh))
  const w = Math.max(4, Math.round(sw * scale))
  const h = Math.max(4, Math.round(sh * scale))
  if (w === sw && h === sh) {
    return { px: src instanceof Uint8Array ? src : new Uint8Array(src.buffer, src.byteOffset, src.byteLength), w, h }
  }
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    const sy = Math.min(sh - 1, Math.floor((y + 0.5) * sh / h))
    for (let x = 0; x < w; x++) {
      const sx = Math.min(sw - 1, Math.floor((x + 0.5) * sw / w))
      const si = (sy * sw + sx) * 4
      const di = (y * w + x) * 4
      px[di] = src[si]
      px[di + 1] = src[si + 1]
      px[di + 2] = src[si + 2]
      px[di + 3] = 255
    }
  }
  return { px, w, h }
}

function contextFor(recipe: Recipe, image?: Telemetry): string {
  const sliders: Partial<Record<SliderKey, number>> = {}
  for (const key of SLIDER_KEYS) {
    const value = recipe[key]
    if (!isFiniteNumber(value)) continue
    const diff = value - NEUTRAL[key]
    if (!isFiniteNumber(diff) || diff === 0) continue
    const [min, max] = limits[key]
    const bounded = clamp(diff, min, max)
    if (bounded !== 0) sliders[key] = round(bounded, 2)
  }
  const masks = Array.isArray(recipe.masks) ? recipe.masks : []
  let enabled = 0
  const types: MaskType[] = []
  for (const mask of masks) {
    if (!mask || !mask.on) continue
    enabled++
    if (VALID_MASK_TYPES.has(mask.type) && !types.includes(mask.type)) types.push(mask.type)
  }
  const maskInfo: { total: number; enabled: number; types?: MaskType[] } = { total: masks.length, enabled }
  if (types.length > 0) maskInfo.types = types

  const payload: Record<string, unknown> = { sliders, masks: maskInfo }
  // Only expose known built-in look IDs so custom user look names never leave the device.
  if (recipe.look && recipe.look !== 'none' && isBuiltInLook(recipe.look)) {
    payload.look = { id: recipe.look, amount: Math.round(recipe.lookAmt), mood: Math.round(recipe.lookMood) }
  }
  const geo = geoSummary(recipe.geo)
  if (geo) payload.geo = geo
  if (Array.isArray(recipe.spots) && recipe.spots.length > 0) payload.spots = recipe.spots.length
  if (image) payload.image = image
  return JSON.stringify(payload)
}

// Remove any APP1 Exif segment from an encoded JPEG. A fresh canvas normally
// emits no Exif at all; this keeps the guarantee even if an encoder adds one.
function bareJpeg(dataUrl: string): string {
  const prefix = 'data:image/jpeg;base64,'
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) {
    throw new Error('JPEG snapshot encoding failed.')
  }
  const raw = dataUrl.slice(prefix.length).replace(/\s+/g, '')
  if (!raw) throw new Error('JPEG snapshot encoding failed.')
  if (typeof atob !== 'function' || typeof btoa !== 'function') return raw
  try {
    const binary = atob(raw)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return raw
    const parts: Uint8Array[] = [bytes.subarray(0, 2)]
    let removed = false
    let p = 2
    while (p < bytes.length) {
      if (bytes[p] !== 0xff) {
        parts.push(bytes.subarray(p))
        break
      }
      let m = p + 1
      while (m < bytes.length && bytes[m] === 0xff) m++
      if (m >= bytes.length) {
        parts.push(bytes.subarray(p))
        break
      }
      const marker = bytes[m]
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        parts.push(bytes.subarray(p, m + 1))
        p = m + 1
        continue
      }
      if (marker === 0xda) {
        parts.push(bytes.subarray(p))
        break
      }
      if (m + 2 >= bytes.length) {
        parts.push(bytes.subarray(p))
        break
      }
      const length = (bytes[m + 1] << 8) | bytes[m + 2]
      if (length < 2 || m + 1 + length > bytes.length) {
        parts.push(bytes.subarray(p))
        break
      }
      const end = m + 1 + length
      const isExif =
        marker === 0xe1 &&
        length >= 8 &&
        bytes[m + 3] === 0x45 &&
        bytes[m + 4] === 0x78 &&
        bytes[m + 5] === 0x69 &&
        bytes[m + 6] === 0x66 &&
        bytes[m + 7] === 0x00 &&
        bytes[m + 8] === 0x00
      if (isExif) removed = true
      else parts.push(bytes.subarray(p, end))
      p = end
    }
    if (!removed) return raw
    let total = 0
    for (const part of parts) total += part.length
    const out = new Uint8Array(total)
    let offset = 0
    for (const part of parts) {
      out.set(part, offset)
      offset += part.length
    }
    let binaryOut = ''
    for (let i = 0; i < out.length; i++) binaryOut += String.fromCharCode(out[i])
    return btoa(binaryOut)
  } catch {
    return raw
  }
}

function encodePreview(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, source: HTMLCanvasElement): string {
  let jpeg = bareJpeg(canvas.toDataURL('image/jpeg', SNAPSHOT_QUALITY))
  if (jpeg.length <= MAX_SNAPSHOT_BASE64) return jpeg
  jpeg = bareJpeg(canvas.toDataURL('image/jpeg', 0.76))
  if (jpeg.length <= MAX_SNAPSHOT_BASE64) return jpeg
  const scale = Math.min(1, 1024 / Math.max(source.width, source.height))
  if (scale < 1) {
    const smaller = document.createElement('canvas')
    smaller.width = Math.max(1, Math.round(source.width * scale))
    smaller.height = Math.max(1, Math.round(source.height * scale))
    const sctx = smaller.getContext('2d')
    if (sctx) {
      sctx.drawImage(source, 0, 0, smaller.width, smaller.height)
      return bareJpeg(smaller.toDataURL('image/jpeg', 0.78))
    }
  }
  void ctx
  return jpeg
}

// Render the current edit through a private EngineSession so the viewer session
// and its recipe stay untouched. Returns the canvas for comparisons, bare
// base64 JPEG, bounded JSON context (objective pixel telemetry plus
// privacy-safe recipe state) and luminance statistics.
export async function snapshot(image: OpenPhoto, recipe: Recipe): Promise<{
  jpeg: string
  context: string
  canvas: HTMLCanvasElement
  stats: Pick<ReturnType<typeof computeStats>, 'p01' | 'p50' | 'p99' | 'fracClip' | 'fracLo' | 'fracHi'>
}> {
  if (typeof document === 'undefined') throw new Error('Snapshot canvas is unavailable.')
  const [ow, oh] = outSize(image.source, recipe.geo)
  const scale = Math.min(1, SNAPSHOT_MAX_EDGE / Math.max(ow, oh))
  const w = Math.max(1, Math.round(ow * scale))
  const h = Math.max(1, Math.round(oh * scale))

  const session = new EngineSession(image.source)
  try {
    Object.assign(session.recipe, cloneRecipe(recipe))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas context unavailable')

    let sampled: { px: Uint8Array; w: number; h: number } | undefined
    if (image.cpu) {
      const after = session.render2D(w, h).after
      ctx.drawImage(after, 0, 0, w, h)
      try {
        if (typeof after.getContext === 'function') {
          const actx = after.getContext('2d')
          if (actx && typeof actx.getImageData === 'function') {
            const raw = actx.getImageData(0, 0, w, h)
            sampled = downsampleRgba(raw.data, w, h)
          }
        }
      } catch { /* Fallback to image.grid below if canvas readback is unavailable. */ }
    } else {
      const pixels = session.renderGL(w, h, { scale, sel: -1, seed: 0 })
      if (!pixels || pixels.length !== w * h * 4) throw new Error('Snapshot render failed.')
      const rgba = new Uint8ClampedArray(pixels.length)
      rgba.set(pixels)
      for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255
      const imageData = typeof ImageData === 'function'
        ? new ImageData(rgba, w, h)
        : ({ data: rgba, width: w, height: h } as unknown as ImageData)
      ctx.putImageData(imageData, 0, 0)
      sampled = downsampleRgba(rgba, w, h)
    }

    if (!sampled && image.grid && image.grid.w >= 4 && image.grid.h >= 4 && image.grid.px.length >= image.grid.w * image.grid.h * 4) {
      sampled = downsampleRgba(image.grid.px, image.grid.w, image.grid.h)
    }

    let telemetry: Telemetry | undefined
    if (sampled) {
      const detectors: Partial<Record<'sky' | 'subject' | 'skin', number>> = {}
      if (typeof session.detectMask === 'function') {
        for (const kind of ['sky', 'subject', 'skin'] as const) {
          try {
            const cover = session.detectMask(kind).cover
            if (isFiniteNumber(cover) && cover >= 0.01) detectors[kind] = round(cover, 2)
          } catch { /* Detector unavailable on this proxy. */ }
        }
      }
      let levelDeg: number | undefined
      if (
        !recipe.geo.rot && !recipe.geo.flipH && !recipe.geo.flipV
        && Math.abs(recipe.geo.angle) < 0.05
        && image.grid && image.grid.w >= 8 && image.grid.h >= 8
        && image.grid.px.length >= image.grid.w * image.grid.h * 4
      ) {
        try {
          const found = autoLevel(image.grid)
          if (found !== null && isFiniteNumber(found)) levelDeg = found
        } catch { /* Ignore horizon detection errors. */ }
      }
      telemetry = statsToTelemetry(computeStats(sampled.px, sampled.w, sampled.h), ow, oh, detectors, levelDeg)
    }

    const { p01, p50, p99, fracClip, fracLo, fracHi } = computeStats(ctx.getImageData(0, 0, w, h).data, w, h)
    const jpeg = encodePreview(canvas, ctx, canvas)
    return { jpeg, context: contextFor(recipe, telemetry), canvas, stats: { p01, p50, p99, fracClip, fracLo, fracHi } }
  } finally {
    try {
      session.dispose()
    } catch {
      // Cleanup is best effort; the snapshot result or render error stands.
    }
  }
}

// Side-by-side (portrait) or stacked (landscape) square comparison of two
// snapshots, centered and contained without cropping. Returns bare base64.
export function comparison(before: HTMLCanvasElement, after: HTMLCanvasElement): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SNAPSHOT_MAX_EDGE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas context unavailable')
  ctx.fillStyle = '#e0ded9'
  ctx.fillRect(0, 0, SNAPSHOT_MAX_EDGE, SNAPSHOT_MAX_EDGE)
  const fit = (src: HTMLCanvasElement, dx: number, dy: number, dw: number, dh: number) => {
    const scale = Math.min(dw / Math.max(1, src.width), dh / Math.max(1, src.height))
    const w = src.width * scale
    const h = src.height * scale
    ctx.drawImage(src, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h)
  }
  const half = SNAPSHOT_MAX_EDGE / 2
  if (before.width >= before.height) {
    fit(before, 0, 0, SNAPSHOT_MAX_EDGE, half)
    fit(after, 0, half, SNAPSHOT_MAX_EDGE, half)
  } else {
    fit(before, 0, 0, half, SNAPSHOT_MAX_EDGE)
    fit(after, half, 0, half, SNAPSHOT_MAX_EDGE)
  }
  return bareJpeg(canvas.toDataURL('image/jpeg', SNAPSHOT_QUALITY))
}

// Every preview, apply and review render of a card goes through here so the
// delta, optional look/crop tool and target mask all stay consistent.
export function editRecipe(recipe: Recipe, card: { tool?: Card['tool'] }, delta: Delta, area?: Mask): Recipe {
  const next = suggestion(withSelection(recipe, area), delta, area)
  const t = card.tool
  if (t?.type === 'look') { next.look = t.id; next.lookAmt = t.amount; next.lookMood = 0 }
  if (t?.type === 'crop') {
    const [x, y, w, h] = recipe.geo.crop
    const [l, top, rw, rh] = t.rect
    next.geo.crop = [x + w * l, y + h * top, w * rw, h * rh]
    next.geo.aspect = 'free'
  }
  return next
}
