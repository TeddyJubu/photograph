// Safe, local-only helpers shared by the co-editor: bounded slider suggestions
// and a small EXIF-free snapshot plus minimal recipe context for a model.
import { computeStats } from '../../engine/analysis/enhance'
import { EngineSession } from '../../engine/gl/engine'
import { clamp } from '../../engine/math/color'
import { outSize } from '../../engine/math/geometry'
import { MAX_MASKS, newRecipe, type Mask, type Recipe } from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import { cloneRecipe } from '../../engine/replay'
import type { Card } from './cards'

const range = (min: number, max: number): readonly [number, number] =>
  Object.freeze([min, max] as const)

// Legacy index.html:2267-2275 ranges. Exposure is [-5, 5]; every other slider
// in this safe patch set falls back to the legacy [-100, 100] default.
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
  clarity: range(-100, 100),
  dehaze: range(-100, 100),
})

export type Delta = Partial<Record<keyof typeof limits, number>>

type SliderKey = keyof typeof limits
const SLIDER_KEYS = Object.keys(limits) as SliderKey[]

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function additive(current: number, delta: number, key: SliderKey): number {
  const base = isFiniteNumber(current) ? current : 0
  const [min, max] = limits[key]
  const next = clamp(base + delta, min, max)
  return next === 0 ? 0 : next
}

// Describe a Point-and-Say target using only normalized coordinates in the
// cropped frame the user clicked. Extra point fields such as seq are ignored.
export function describePoint(point?: { readonly u: number; readonly v: number } | null): string {
  if (!point || !isFiniteNumber(point.u) || !isFiniteNumber(point.v)) return ''
  const u = clamp(point.u, 0, 1)
  const v = clamp(point.v, 0, 1)
  return `Selected point in the cropped image (normalized coordinates): u=${u.toFixed(3)}, v=${v.toFixed(3)}.`
}

// Keep the selected mask in the effective recipe used for context and preview.
// The shallow copy preserves mask identity, so id-less selections still match.
export function withSelection(base: Recipe, selection?: Mask): Recipe {
  if (!selection) return base
  if (!Array.isArray(base.masks)) throw new RangeError('Recipe has no masks.')
  if (base.masks.includes(selection)) return base
  if (base.masks.length >= MAX_MASKS) throw new RangeError('Recipe exceeds the mask limit.')
  return { ...base, masks: [...base.masks, selection] }
}

// Return only finite, recognized sliders that can change the target. MaskAdj
// has no vibrance channel, so a vibrance-only delta becomes empty.
export function applicableDelta(delta: Delta | null | undefined, selection?: Mask): Delta {
  const patch = delta && typeof delta === 'object' ? delta : ({} as Delta)
  const out: Delta = {}
  const adj = selection?.adj as unknown as Record<string, number> | undefined
  for (const key of SLIDER_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
    const value = patch[key]
    if (!isFiniteNumber(value)) continue
    if (selection && (!adj || !(key in adj))) continue
    out[key] = value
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
// Values are additive and clamped to legacy ranges. When a mask is selected,
// only that mask's adjustments change; a stale or overflowing selection is
// rejected rather than silently applied globally or appended.
export function suggestion(base: Recipe, delta: Delta, selection?: Mask): Recipe {
  const out = cloneRecipe(base)
  const patch = delta && typeof delta === 'object' ? delta : ({} as Delta)

  if (selection != null) {
    if (!Array.isArray(base.masks)) throw new RangeError('Recipe has no masks.')
    if (base.masks.length > MAX_MASKS) throw new RangeError('Recipe exceeds the mask limit.')
    const index = findSelectedMask(base.masks, selection)
    if (index >= MAX_MASKS) throw new RangeError('Selected mask exceeds the mask limit.')
    const mask = out.masks[index]
    if (!mask || !mask.adj) throw new RangeError('Selected mask is not editable.')
    for (const key of SLIDER_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
      const value = patch[key]
      if (!isFiniteNumber(value)) continue
      // MaskAdj has no vibrance channel; skip it instead of touching globals.
      if (!(key in mask.adj)) continue
      const adj = mask.adj as unknown as Record<string, number>
      adj[key] = additive(adj[key], value, key)
    }
    return out
  }

  for (const key of SLIDER_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
    const value = patch[key]
    if (!isFiniteNumber(value)) continue
    out[key] = additive(out[key], value, key)
  }
  return out
}

const SNAPSHOT_MAX_EDGE = 768
const SNAPSHOT_QUALITY = 0.86
const NEUTRAL = newRecipe()

function contextFor(recipe: Recipe): string {
  const sliders: Partial<Record<SliderKey, number>> = {}
  for (const key of SLIDER_KEYS) {
    const value = recipe[key]
    if (!isFiniteNumber(value)) continue
    const diff = value - NEUTRAL[key]
    if (!isFiniteNumber(diff) || diff === 0) continue
    const [min, max] = limits[key]
    const bounded = clamp(diff, min, max)
    if (bounded !== 0) sliders[key] = bounded
  }
  const masks = Array.isArray(recipe.masks) ? recipe.masks : []
  let enabled = 0
  for (const mask of masks) if (mask && mask.on) enabled++
  return JSON.stringify({ sliders, masks: { total: masks.length, enabled } })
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

// Render the current edit through a private EngineSession so the viewer session
// and its recipe stay untouched. Returns the canvas for comparisons, bare
// base64 JPEG, bounded JSON context and luminance statistics.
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

    if (image.cpu) {
      const after = session.render2D(w, h).after
      ctx.drawImage(after, 0, 0, w, h)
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
    }

    const { p01, p50, p99, fracClip, fracLo, fracHi } = computeStats(ctx.getImageData(0, 0, w, h).data, w, h)
    const jpeg = bareJpeg(canvas.toDataURL('image/jpeg', SNAPSHOT_QUALITY))
    return { jpeg, context: contextFor(recipe), canvas, stats: { p01, p50, p99, fracClip, fracLo, fracHi } }
  } finally {
    try {
      session.dispose()
    } catch {
      // Cleanup is best effort; the snapshot result or render error stands.
    }
  }
}

// Side-by-side (portrait) or stacked (landscape) 768x768 comparison of two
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
