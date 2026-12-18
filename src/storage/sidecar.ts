// Sidecar recipe validation and versioned `.vignette.json` serialization.
// Ported from legacy index.html sanitizeRecipe / sanitizeMask / restoreP /
// readSidecar / writeSidecar (around lines 2757-2800 and 7034-7050).
import {
  FRAME_ASPECTS,
  FRAME_STYLES,
  MAX_MASKS,
  MAX_SPOTS,
  MASK_RES,
  TEXT_FONTS,
  newMask,
  newRecipe,
  rangeOf,
  type Aspect,
  type Curve,
  type Frame,
  type FrameAspect,
  type GradeZone,
  type HslBand,
  type Mask,
  type MaskAdj,
  type MaskOp,
  type MaskType,
  type Recipe,
  type Sliders,
  type Spot,
  type TextFont,
  type TextLayer,
} from '../engine/model/recipe'
import { lookIds } from '../engine/model/looks'

export type Edits = { recipe: Recipe; rating: number; flag: number; label: string }

const MASK_ADJ: readonly (keyof MaskAdj)[] = [
  'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks',
  'temp', 'tint', 'hue', 'saturation', 'texture', 'clarity', 'dehaze',
  'sharpen', 'noise', 'blur',
]
const MASK_TYPES = new Set<string>(['brush', 'linear', 'radial', 'sky', 'subject', 'lum', 'color', 'layer'])
const MASK_OPS: readonly MaskOp[] = ['add', 'sub', 'int']
const ASPECTS: readonly Aspect[] = ['orig', 'free', '1:1', '4:5', '5:4', '3:2', '2:3', '16:9', '9:16']
const LABELS = ['', 'red', 'amber', 'green', 'blue', 'purple']
const OWNED_APPS = new Set(['photograph', 'vignette', 'com.photograph.app', 'brightloom', 'safelight', 'lumens'])
const HEX_COLOR = /^#[0-9a-f]{6}$/i
const CUSTOM_LOOK = /^(my|cl)-[\w-]{1,60}$/

const SAMPLE = newRecipe()
const SLIDER_KEYS = Object.keys(SAMPLE).filter(
  key => typeof (SAMPLE as unknown as Record<string, unknown>)[key] === 'number',
) as (keyof Sliders)[]

const MASK_BYTES = MASK_RES * MASK_RES
const MASK_B64_MAX = Math.ceil(MASK_BYTES / 3) * 4
const BASE64_RX = /^[A-Za-z0-9+/]*={0,2}$/
const MAX_SIDECAR_CHARS = 24 * 1024 * 1024

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function own(o: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key)
}

function num(v: unknown, lo: number, hi: number, def: number): number {
  let n: number
  try {
    n = Number(v)
  } catch {
    return def
  }
  if (!Number.isFinite(n)) return def
  return n < lo ? lo : n > hi ? hi : n
}

function decodeRaster(v: unknown): Uint8Array | undefined {
  if (v instanceof Uint8Array) return v.length === MASK_BYTES ? v : undefined
  if (typeof v !== 'string' || v.length === 0 || v.length > MASK_B64_MAX || v.length % 4 !== 0 || !BASE64_RX.test(v)) {
    return undefined
  }
  try {
    const binary = atob(v)
    if (binary.length !== MASK_BYTES) return undefined
    const out = new Uint8Array(MASK_BYTES)
    for (let i = 0; i < MASK_BYTES; i++) out[i] = binary.charCodeAt(i)
    return out
  } catch {
    return undefined
  }
}

function encodeRaster(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x4000
  for (let i = 0; i < bytes.length; i += chunk) {
    const part = bytes.subarray(i, Math.min(bytes.length, i + chunk))
    binary += String.fromCharCode(...part)
  }
  return btoa(binary)
}

function cloneCurve(c: Curve): Curve {
  return c.map(p => [p[0], p[1]])
}

function sanitizeMask(s: unknown): Mask | null {
  if (!isRecord(s) || typeof s.type !== 'string' || !MASK_TYPES.has(s.type)) return null
  const m = newMask(s.type as MaskType)
  const pt = (p: unknown, def: [number, number]): [number, number] =>
    Array.isArray(p) ? [num(p[0], -1, 2, def[0]), num(p[1], -1, 2, def[1])] : [def[0], def[1]]

  if (typeof s.name === 'string') m.name = s.name.slice(0, 40)
  m.on = s.on !== false
  m.invert = !!s.invert
  m.opacity = num(s.opacity, 0, 100, 100)
  if (s.touch) m.touch = true
  if (s.groupInvert) m.groupInvert = true
  if (typeof s.op === 'string' && (MASK_OPS as readonly string[]).includes(s.op)) m.op = s.op as MaskOp

  if (m.type === 'linear') {
    m.p0 = pt(s.p0, m.p0 ?? [0.5, 0.2])
    m.p1 = pt(s.p1, m.p1 ?? [0.5, 0.55])
  }
  if (m.type === 'radial') {
    m.c = pt(s.c, m.c ?? [0.5, 0.5])
    const r = m.r ?? [0.3, 0.3]
    m.r = Array.isArray(s.r) ? [num(s.r[0], 0.01, 3, 0.3), num(s.r[1], 0.01, 3, 0.3)] : [r[0], r[1]]
    m.rot = num(s.rot, -180, 180, 0)
    m.feather = num(s.feather, 0, 100, 55)
  }
  if (m.type === 'sky' || m.type === 'subject') m.feather = num(s.feather, 0, 100, 15)
  if (m.type === 'lum') {
    const lo = num(s.lo, 0, 100, 60)
    m.lo = lo
    m.hi = Math.max(lo, num(s.hi, 0, 100, 100))
    m.smooth = num(s.smooth, 0, 100, 30)
  }
  if (m.type === 'color') {
    if (Array.isArray(s.lab)) {
      m.lab = [num(s.lab[0], 0, 1, 0.6), num(s.lab[1], -0.5, 0.5, 0), num(s.lab[2], -0.5, 0.5, 0)]
    }
    m.tol = num(s.tol, 1, 100, 30)
  }
  if (isRecord(s.adj)) {
    for (const k of MASK_ADJ) {
      if (!own(s.adj, k)) continue
      const lo = k === 'exposure' ? -4 : k === 'noise' || k === 'blur' ? 0 : -100
      const hi = k === 'exposure' ? 4 : 100
      m.adj[k] = num(s.adj[k], lo, hi, 0)
    }
  }

  // New in v2: refined-mask edge controls and bounded mask rasters.
  if (own(s, 'refined')) m.refined = !!s.refined
  if (own(s, 'edgeShift')) m.edgeShift = num(s.edgeShift, -50, 50, 0)
  if (own(s, 'edgeFeather')) m.edgeFeather = num(s.edgeFeather, 0, 100, 0)
  if (own(s, 'raster')) {
    const raster = decodeRaster(s.raster)
    if (raster) m.raster = raster
  }
  if (own(s, 'base')) {
    const base = decodeRaster(s.base)
    if (base) m.base = base
  }
  return m
}

export function sanitizeRecipe(input: unknown): Recipe {
  const P = newRecipe()
  if (!isRecord(input)) return P
  const d = input

  for (const k of SLIDER_KEYS) {
    if (!own(d, k)) continue
    const r = rangeOf(k)
    P[k] = num(d[k], r[0], r[1], P[k])
  }

  const curve = (c: unknown, def: Curve): Curve => {
    if (!Array.isArray(c) || c.length < 2 || c.length > 12) return cloneCurve(def)
    const o: Curve = []
    for (const p of c) {
      if (!Array.isArray(p)) return cloneCurve(def)
      o.push([num(p[0], 0, 1, 0), num(p[1], 0, 1, 0)])
    }
    o.sort((a, b) => a[0] - b[0])
    for (let i = 1; i < o.length; i++) {
      if (o[i][0] - o[i - 1][0] < 0.004) o[i][0] = Math.min(1, o[i - 1][0] + 0.004)
    }
    return o
  }
  if (isRecord(d.curve)) {
    for (const ch of ['rgb', 'r', 'g', 'b'] as const) {
      if (own(d.curve, ch)) P.curve[ch] = curve(d.curve[ch], P.curve[ch])
    }
  }

  if (Array.isArray(d.hsl)) {
    for (let i = 0; i < 8; i++) {
      const band = d.hsl[i]
      if (Array.isArray(band)) {
        P.hsl[i] = [num(band[0], -100, 100, 0), num(band[1], -100, 100, 0), num(band[2], -100, 100, 0)] as HslBand
      }
    }
  }

  if (isRecord(d.grade)) {
    const g = d.grade
    for (const z of ['sh', 'mid', 'hi'] as const) {
      const arr = g[z]
      if (Array.isArray(arr)) {
        P.grade[z] = [
          ((num(arr[0], -3600, 3600, 0) % 360) + 360) % 360,
          num(arr[1], 0, 100, 0),
          num(arr[2], -100, 100, 0),
        ] as GradeZone
      }
    }
    if (own(g, 'blend')) P.grade.blend = num(g.blend, 0, 100, 50)
    if (own(g, 'balance')) P.grade.balance = num(g.balance, -100, 100, 0)
  }

  if (typeof d.look === 'string' && (lookIds.includes(d.look) || CUSTOM_LOOK.test(d.look))) P.look = d.look

  if (isRecord(d.geo)) {
    const g = d.geo
    const G = P.geo
    if (Array.isArray(g.crop) && g.crop.length === 4) {
      const x = num(g.crop[0], 0, 0.98, 0)
      const y = num(g.crop[1], 0, 0.98, 0)
      G.crop = [x, y, num(g.crop[2], 0.02, 1 - x, 1 - x), num(g.crop[3], 0.02, 1 - y, 1 - y)]
    }
    G.angle = num(g.angle, -45, 45, G.angle)
    G.rot = ((Math.round(num(g.rot, -8, 8, G.rot)) % 4) + 4) % 4
    G.flipH = !!g.flipH
    G.flipV = !!g.flipV
    G.perspV = num(g.perspV, -100, 100, G.perspV ?? 0)
    G.perspH = num(g.perspH, -100, 100, G.perspH ?? 0)
    if (typeof g.aspect === 'string' && (ASPECTS as readonly string[]).includes(g.aspect)) G.aspect = g.aspect as Aspect
  }

  if (Array.isArray(d.spots)) {
    P.spots = d.spots.slice(0, MAX_SPOTS).filter(isRecord).map(o => {
      const q: Spot = {
        x: num(o.x, 0, 1, 0.5),
        y: num(o.y, 0, 1, 0.5),
        r: num(o.r, 0.003, 0.2, 0.02),
        dx: num(o.dx, -0.5, 0.5, 0.05),
        dy: num(o.dy, -0.5, 0.5, 0),
        g: num(o.g, 0.5, 2, 1),
      }
      if (o.c) q.c = 1
      return q
    })
  }

  if (isRecord(d.frame)) {
    const f = d.frame
    const F = P.frame
    if (typeof f.style === 'string' && FRAME_STYLES.some(x => x[0] === f.style)) F.style = f.style as Frame['style']
    F.size = num(f.size, 0, 30, F.size)
    if (typeof f.color === 'string' && HEX_COLOR.test(f.color)) F.color = f.color.toLowerCase()
    if (typeof f.aspect === 'string' && (FRAME_ASPECTS as readonly string[]).includes(f.aspect)) {
      F.aspect = f.aspect as FrameAspect
    }
    F.date = !!f.date
    if (typeof f.dateText === 'string') F.dateText = f.dateText.replace(/[^0-9 '.\/-]/g, '').slice(0, 12)
  }

  if (Array.isArray(d.text)) {
    P.text = d.text
      .slice(0, 4)
      .filter((t): t is Record<string, unknown> => isRecord(t) && typeof t.t === 'string')
      .map(t => {
        const layer: TextLayer = {
          t: (t.t as string).slice(0, 80),
          font: TEXT_FONTS.some(f => f[0] === t.font) ? (t.font as TextFont) : 'sans',
          size: num(t.size, 2, 30, 7),
          x: num(t.x, 0, 1, 0.5),
          y: num(t.y, 0, 1, 0.85),
          color: typeof t.color === 'string' && HEX_COLOR.test(t.color) ? t.color.toLowerCase() : '#ffffff',
          align: t.align === 'left' || t.align === 'center' || t.align === 'right' ? t.align : 'center',
          ls: num(t.ls, 0, 0.6, 0),
          up: !!t.up,
        }
        return layer
      })
  }

  if (Array.isArray(d.masks)) {
    P.masks = []
    for (const s of d.masks.slice(0, MAX_MASKS)) {
      const m = sanitizeMask(s)
      if (m) P.masks.push(m)
    }
  }

  return P
}

function sanitizeRating(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0
  return Math.min(5, Math.max(0, Math.round(v)))
}

function sanitizeFlag(v: unknown): number {
  return v === 1 ? 1 : v === -1 ? -1 : 0
}

function sanitizeLabel(v: unknown): string {
  return typeof v === 'string' && LABELS.includes(v) ? v : ''
}

function defaultEdits(): Edits {
  return { recipe: newRecipe(), rating: 0, flag: 0, label: '' }
}

export function parseSidecar(text: string): Edits {
  return tryParseSidecar(text) ?? defaultEdits()
}

// An explicit import must distinguish an unreadable file from an intentional reset.
export function tryParseSidecar(text: string): Edits | null {
  if (typeof text !== 'string' || text.length > MAX_SIDECAR_CHARS) return null
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(raw) || !isRecord(raw.recipe)) return null
  if (own(raw, 'app') && (typeof raw.app !== 'string' || !OWNED_APPS.has(raw.app.toLowerCase()))) return null
  if (own(raw, 'v') && raw.v !== 1 && raw.v !== 2) return null
  return {
    recipe: sanitizeRecipe(raw.recipe),
    rating: sanitizeRating(raw.rating),
    flag: sanitizeFlag(raw.flag),
    label: sanitizeLabel(raw.label),
  }
}

export function serializeSidecar(edits: Edits): string {
  const source: Record<string, unknown> = isRecord(edits) ? edits : {}
  const recipe = sanitizeRecipe(source.recipe)
  const masks = recipe.masks.map(m => {
    const { raster, base, ...rest } = m
    return {
      ...rest,
      ...(raster instanceof Uint8Array ? { raster: encodeRaster(raster) } : {}),
      ...(base instanceof Uint8Array ? { base: encodeRaster(base) } : {}),
    }
  })
  const payload = {
    app: 'Photograph',
    v: 2,
    recipe: { ...recipe, masks },
    rating: sanitizeRating(source.rating),
    flag: sanitizeFlag(source.flag),
    label: sanitizeLabel(source.label),
    saved: new Date().toISOString(),
  }
  return JSON.stringify(payload, null, 1)
}
