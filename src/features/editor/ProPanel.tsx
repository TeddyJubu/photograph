// Pro develop panel: histogram, masks (all types), brush, heal/clone, eyedropper,
// HSL mixer, 3-way grading, tone curves, snapshots and history.
// Every recipe edit is an immutable clone passed to `change`; brush strokes copy the
// mask raster into a fresh Uint8Array; object selection and auto masks run on a
// separate EngineSession so the parent's preview session is never touched.
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Input } from '@ui-sdk/react/input'
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Toggle } from '@ui-sdk/react/toggle'
import {
  Aperture, Bandage, Brush, ChevronDown, Circle, Cloud, Eraser, Eye, EyeOff, Fingerprint,
  MousePointer2, MoveUpRight, Palette, Pipette, RotateCcw, Stamp, SunMedium, Target,
  Trash2, TriangleAlert, UserRound, Wand2,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { setMaskEdge } from '../../engine/analysis/refinement'
import { EngineSession } from '../../engine/gl/engine'
import { clamp, oklab, splineEval, toLin, toSRGB } from '../../engine/math/color'
import { geoMatrix, m3ap, outSize } from '../../engine/math/geometry'
import {
  MASK_RES, MAX_MASKS, MAX_SPOTS, newMask,
  type Curve, type Mask, type MaskAdj, type MaskOp, type MaskType, type Recipe, type Spot,
} from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import { cloneRecipe } from '../../engine/replay'
import { Button, Chip, IconButton, Note, SectionTitle, Slider } from '../../ui'
import type { ProProps, Tool } from './contract'
import './pro.css'

// ---------------------------------------------------------------------------
// Constants and pure helpers (ported from legacy index.html where noted)
// ---------------------------------------------------------------------------

type TabId = 'masks' | 'colour' | 'curve' | 'history'
type CurveCh = 'rgb' | 'r' | 'g' | 'b'
type AddKind = MaskType | 'skin' | 'background' | 'object'

const TOOLS: { id: Tool; name: string; icon: LucideIcon }[] = [
  { id: 'view', name: 'View', icon: MousePointer2 },
  { id: 'brush', name: 'Brush', icon: Brush },
  { id: 'heal', name: 'Heal', icon: Bandage },
  { id: 'clone', name: 'Clone', icon: Stamp },
  { id: 'object', name: 'Object', icon: Target },
  { id: 'eyedropper', name: 'Picker', icon: Pipette },
]

const ADD_MASKS: { kind: AddKind; name: string; icon: LucideIcon; title: string }[] = [
  { kind: 'brush', name: 'Brush', icon: Brush, title: 'Paint a mask by hand' },
  { kind: 'linear', name: 'Linear', icon: MoveUpRight, title: 'Linear gradient' },
  { kind: 'radial', name: 'Radial', icon: Circle, title: 'Radial gradient' },
  { kind: 'sky', name: 'Sky', icon: Cloud, title: 'Detect the sky' },
  { kind: 'subject', name: 'Subject', icon: UserRound, title: 'Detect the subject' },
  { kind: 'skin', name: 'Skin', icon: Fingerprint, title: 'Skin tones, edges refined' },
  { kind: 'lum', name: 'Luma', icon: SunMedium, title: 'Luminance range' },
  { kind: 'color', name: 'Color', icon: Palette, title: 'Color range' },
  { kind: 'object', name: 'Object', icon: Target, title: 'Click an object in the photo to select it' },
  { kind: 'background', name: 'Blur BG', icon: Aperture, title: 'Lens blur behind the subject' },
]

// Legacy index.html:2244-2245. OKLab hue centres, same table as the shader.
const BANDS: readonly (readonly [string, number])[] = [
  ['Red', 28], ['Orange', 58], ['Yellow', 100], ['Green', 142],
  ['Aqua', 196], ['Blue', 256], ['Purple', 304], ['Magenta', 340],
]
const HSL_MODES = ['hue', 'saturation', 'luminance'] as const

const ZONES: readonly (readonly ['sh' | 'mid' | 'hi', string])[] = [
  ['sh', 'Shadows'], ['mid', 'Midtones'], ['hi', 'Highlights'],
]

const CURVE_COLORS: Record<CurveCh, string> = { rgb: '#f5efe2', r: '#e2564a', g: '#58b368', b: '#5a8fe0' }
const CURVE_NAMES: Record<CurveCh, string> = { rgb: 'RGB', r: 'red', g: 'green', b: 'blue' }

type AdjSpec = { key: keyof MaskAdj; label: string; min: number; max: number; step?: number; digits?: number }
const ADJ: AdjSpec[] = [
  { key: 'exposure', label: 'Exposure', min: -4, max: 4, step: 0.01, digits: 2 },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100 },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100 },
  { key: 'whites', label: 'Whites', min: -100, max: 100 },
  { key: 'blacks', label: 'Blacks', min: -100, max: 100 },
  { key: 'temp', label: 'Warmth', min: -100, max: 100 },
  { key: 'tint', label: 'Tint', min: -100, max: 100 },
  { key: 'hue', label: 'Hue', min: -100, max: 100 },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
  { key: 'texture', label: 'Texture', min: -100, max: 100 },
  { key: 'clarity', label: 'Clarity', min: -100, max: 100 },
  { key: 'dehaze', label: 'Dehaze', min: -100, max: 100 },
  { key: 'sharpen', label: 'Sharpness', min: -100, max: 100 },
  { key: 'noise', label: 'Noise', min: 0, max: 100 },
  { key: 'blur', label: 'Blur', min: 0, max: 100 },
]

const PARAM_SLIDERS: readonly (readonly ['pcHi' | 'pcLi' | 'pcDa' | 'pcSh', string])[] = [
  ['pcHi', 'Highlights'], ['pcLi', 'Lights'], ['pcDa', 'Darks'], ['pcSh', 'Shadows'],
]
const SPLIT_SLIDERS: readonly (readonly ['pcS1' | 'pcS2' | 'pcS3', string, number, number, number])[] = [
  ['pcS1', 'Split 1', 5, 45, 25], ['pcS2', 'Split 2', 30, 70, 50], ['pcS3', 'Split 3', 55, 95, 75],
]

const OP_PREFIX: Record<MaskOp, string> = { add: '+ ', sub: '− ', int: '∩ ' }
const OP_NAMES: Record<MaskOp, string> = { add: 'adds to', sub: 'is cut out of', int: 'intersects' }

function errText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / Math.max(b - a, 1e-6), 0, 1)
  return t * t * (3 - 2 * t)
}

// Legacy index.html:2304-2316. OKLab -> linear sRGB -> CSS colour.
function unoklab(L: number, a: number, b: number): [number, number, number] {
  let l = L + 0.3963377774 * a + 0.2158037573 * b
  let m = L - 0.1055613458 * a - 0.0638541728 * b
  let s = L - 0.0894841775 * a - 1.2914855480 * b
  l = l * l * l; m = m * m * m; s = s * s * s
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ]
}
function hueCss(deg: number, L = 0.72, C = 0.13): string {
  const a = deg * Math.PI / 180
  const c = unoklab(L, C * Math.cos(a), C * Math.sin(a))
  return `rgb(${c.map(v => Math.round(toSRGB(v) * 255)).join(',')})`
}
function labCss(lab: readonly [number, number, number]): string {
  const c = unoklab(lab[0], lab[1], lab[2])
  return `rgb(${c.map(v => Math.round(toSRGB(v) * 255)).join(',')})`
}

const invFilm = (d: number) => { const b = 1 - d; return 0.5 * 25 * (-b + Math.sqrt(b * b + 4 * d / 25)) }
// Legacy index.html:2311-2315. Temp/tint slider units that make an sRGB colour neutral.
function wbFromColor(r8: number, g8: number, b8: number): [number, number] {
  const R = invFilm(toLin(r8 / 255)) + 1e-4
  const G = invFilm(toLin(g8 / 255)) + 1e-4
  const B = invFilm(toLin(b8 / 255)) + 1e-4
  const t = (Math.log2(B) - Math.log2(R)) / 1.2
  const ti = 2 * (Math.log2(G) - Math.log2(R) - 0.5 * t)
  return [clamp(Math.round(t * 100), -100, 100), clamp(Math.round(ti * 100), -100, 100)]
}

// Legacy index.html:2319-2335. Parametric curve applied under the RGB point curve.
function paramCurve(p: Recipe): (x: number) => number {
  const a = [p.pcSh, p.pcDa, p.pcLi, p.pcHi].map(v => v / 100)
  if (!a.some(v => v)) return x => x
  const ed = [0, p.pcS1 / 100, p.pcS2 / 100, p.pcS3 / 100, 1]
  return x => {
    let y = x
    for (let i = 0; i < 4; i++) {
      const l = i ? ed[i] - (ed[i] - ed[i - 1]) * 0.5 : 0
      const r = i < 3 ? ed[i + 1] + (ed[i + 2] - ed[i + 1]) * 0.5 : 1
      if (x <= l || x >= r) continue
      const t = (x - l) / (r - l)
      y += a[i] * 0.16 * Math.sin(Math.PI * t) ** 1.5
    }
    return clamp(y, 0, 1)
  }
}

function isIdentityCurve(c: Curve): boolean {
  return c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 1 && c[1][1] === 1
}

// Legacy index.html:5456-5459. Mean of a 5x5 patch of the analysis grid at source UV.
function proxyColorAt(grid: { px: Uint8Array; w: number; h: number }, s: readonly [number, number]): [number, number, number] | null {
  const { px, w, h } = grid
  const cx = clamp(Math.round(s[0] * w), 0, w - 1), cy = clamp(Math.round(s[1] * h), 0, h - 1)
  let r = 0, g = 0, b = 0, n = 0
  for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) {
    if (x < 0 || y < 0 || x >= w || y >= h) continue
    const i = (y * w + x) * 4
    r += px[i]; g += px[i + 1]; b += px[i + 2]; n++
  }
  return n ? [r / n, g / n, b / n] : null
}

// Legacy index.html:2886-2896. Pick the calmest nearby source patch for a heal spot.
function healSource(grid: { px: Uint8Array; w: number; h: number }, asp: number, x: number, y: number, r: number) {
  const { px, w, h } = grid
  const lum = (u: number, v: number) => {
    const X = clamp(Math.round(u * (w - 1)), 0, w - 1), Y = clamp(Math.round(v * (h - 1)), 0, h - 1), i = (Y * w + X) * 4
    return toLin(px[i] / 255) * 0.2126 + toLin(px[i + 1] / 255) * 0.7152 + toLin(px[i + 2] / 255) * 0.0722
  }
  const ring = (cx: number, cy: number, rr: number) => {
    let s = 0, s2 = 0, n = 0
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * 6.2832, v = lum(cx + Math.cos(a) * rr / asp, cy + Math.sin(a) * rr)
      s += v; s2 += v * v; n++
    }
    return [s / n, Math.sqrt(Math.max(0, s2 / n - s * s / n / n))] as const
  }
  const patch = (cx: number, cy: number) => {
    let s = 0, s2 = 0, n = 0
    for (let k = 0; k < 9; k++) {
      const v = lum(cx + ((k % 3) - 1) * r * 0.5 / asp, cy + (((k / 3) | 0) - 1) * r * 0.5)
      s += v; s2 += v * v; n++
    }
    return [s / n, Math.sqrt(Math.max(0, s2 / n - s * s / n / n))] as const
  }
  const around = ring(x, y, r * 1.5)
  let best: { cost: number; dx: number; dy: number; m: number } | null = null
  for (const d of [2.4, 3.4]) for (let k = 0; k < 12; k++) {
    const a = k / 12 * 6.2832, dx = Math.cos(a) * r * d / asp, dy = Math.sin(a) * r * d, sx = x + dx, sy = y + dy
    if (sx < 0.01 || sx > 0.99 || sy < 0.01 || sy > 0.99) continue
    const p = patch(sx, sy), cost = p[1] * 3 + Math.abs(p[0] - around[0]) + d * 0.002
    if (!best || cost < best.cost) best = { cost, dx, dy, m: p[0] }
  }
  if (!best) best = { cost: 0, dx: r * 2.4 / asp, dy: 0, m: around[0] }
  return { dx: best.dx, dy: best.dy, g: clamp(around[0] / Math.max(best.m, 1e-4), 0.7, 1.4) }
}

type BrushState = { size: number; feather: number; flow: number; erase: boolean }

// Legacy index.html:5474-5485. Stamps one dab into the given (already copied) raster.
function stampBrush(d: Uint8Array, img: { w: number; h: number }, s: readonly [number, number], brush: BrushState): boolean {
  const rp = brush.size / 100 * Math.max(img.w, img.h) * 0.25
  const rx = rp / img.w * MASK_RES, ry = rp / img.h * MASK_RES
  if (rx <= 0 || ry <= 0) return false
  const cx = s[0] * MASK_RES, cy = s[1] * MASK_RES
  if (cx < -rx || cy < -ry || cx > MASK_RES + rx || cy > MASK_RES + ry) return false
  const x0 = clamp(Math.floor(cx - rx - 1), 0, MASK_RES - 1), x1 = clamp(Math.ceil(cx + rx + 1), 0, MASK_RES - 1)
  const y0 = clamp(Math.floor(cy - ry - 1), 0, MASK_RES - 1), y1 = clamp(Math.ceil(cy + ry + 1), 0, MASK_RES - 1)
  const hard = 1 - brush.feather / 100, flow = brush.flow / 100 * 0.45, er = brush.erase
  let changed = false
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dd = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry)
    if (dd >= 1) continue
    let a = dd <= hard ? 1 : 1 - (dd - hard) / (1 - hard + 1e-4)
    a = a * a * (3 - 2 * a) * flow
    const i = y * MASK_RES + x
    const v = Math.round(er ? d[i] * (1 - a) : d[i] + (255 - d[i]) * a)
    if (v !== d[i]) { d[i] = v; changed = true }
  }
  return changed
}

function maskCover(raster?: Uint8Array): number {
  if (!raster || !raster.length) return 0
  let s = 0
  for (let i = 0; i < raster.length; i++) s += raster[i]
  return s / raster.length / 255
}

function maskIcon(type: MaskType): ReactNode {
  const Icon = type === 'brush' ? Brush : type === 'linear' ? MoveUpRight : type === 'radial' ? Circle
    : type === 'sky' ? Cloud : type === 'subject' ? UserRound : type === 'lum' ? SunMedium : Palette
  return <Icon aria-hidden="true" />
}

function hslGrad(hue: number, mode: number): string {
  if (mode === 0) return `linear-gradient(90deg, ${hueCss(hue - 36)}, ${hueCss(hue)}, ${hueCss(hue + 36)})`
  if (mode === 1) return `linear-gradient(90deg, #8d867c, ${hueCss(hue, 0.7, 0.19)})`
  return `linear-gradient(90deg, ${hueCss(hue, 0.3, 0.1)}, ${hueCss(hue, 0.9, 0.1)})`
}

function setVec(mask: Mask, field: 'p0' | 'p1' | 'c' | 'r', axis: 0 | 1, v: number) {
  const cur = mask[field] ?? (field === 'r' ? [0.3, 0.3] : field === 'c' ? [0.5, 0.5] : field === 'p1' ? [0.5, 0.55] : [0.5, 0.2])
  mask[field] = axis === 0 ? [v, cur[1]] : [cur[0], v]
}

function fmtNum(v: number, digits: number, bipolar: boolean): string {
  const x = Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v
  return (bipolar && x > 0 ? '+' : '') + x.toFixed(digits)
}

// Readout formatter for the shared Slider: signed for bipolar ranges.
const fmtFor = (min: number, max: number, digits = 0) => (v: number) => fmtNum(v, digits, min < 0 && max > 0)
const fmtSigned = fmtFor(-100, 100)

// ---------------------------------------------------------------------------
// Mask preview thumbnail (raster or analytic, mirroring the shader weights)
// ---------------------------------------------------------------------------

function MaskPreview({ mask, aspect }: { mask: Mask; aspect: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const on = mask.on
  const raster = mask.raster
  const type = mask.type
  const invert = mask.invert
  const feather = mask.feather ?? 55
  const rot = mask.rot ?? 0
  const p0x = mask.p0?.[0] ?? 0.5, p0y = mask.p0?.[1] ?? 0.2
  const p1x = mask.p1?.[0] ?? 0.5, p1y = mask.p1?.[1] ?? 0.55
  const cx = mask.c?.[0] ?? 0.5, cy = mask.c?.[1] ?? 0.5
  const rx = mask.r?.[0] ?? 0.3, ry = mask.r?.[1] ?? 0.3
  const lo = mask.lo ?? 60, hi = mask.hi ?? 100, sm = mask.smooth ?? 30
  const lab0 = mask.lab?.[0] ?? 0.6, labA = mask.lab?.[1] ?? 0, labB = mask.lab?.[2] ?? 0
  const swatch = type === 'color' ? labCss([lab0, labA, labB]) : ''

  const draw = useCallback(() => {
    const cv = ref.current
    if (!cv) return
    const rect = cv.getBoundingClientRect()
    if (rect.width < 2 || rect.height < 2) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const W = Math.max(2, Math.round(rect.width * dpr)), H = Math.max(2, Math.round(rect.height * dpr))
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
    const x = cv.getContext('2d')
    if (!x) return
    x.fillStyle = '#161310'
    x.fillRect(0, 0, W, H)
    if (type === 'color') {
      const g = x.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.min(W, H) * 0.46)
      g.addColorStop(0, swatch)
      g.addColorStop(0.72, swatch)
      g.addColorStop(1, 'rgba(22,19,16,0)')
      x.globalAlpha = on ? 1 : 0.35
      x.fillStyle = g
      x.beginPath(); x.arc(W / 2, H / 2, Math.min(W, H) * 0.46, 0, Math.PI * 2); x.fill()
      x.globalAlpha = 1
      return
    }
    const S = 84
    const id = x.createImageData(S, S)
    const f = clamp(feather / 100, 0.01, 1)
    const th = rot * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th)
    const dX = (p1x - p0x) * aspect, dY = p1y - p0y
    const dd = Math.max(dX * dX + dY * dY, 1e-7)
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / S, v = (py + 0.5) / S
      let w = 0
      if (raster) {
        const gx = Math.min(MASK_RES - 1, Math.floor(u * MASK_RES)), gy = Math.min(MASK_RES - 1, Math.floor(v * MASK_RES))
        w = raster[gy * MASK_RES + gx] / 255
      } else if (type === 'linear') {
        const t = ((u * aspect - p0x * aspect) * dX + (v - p0y) * dY) / dd
        w = 1 - smooth(0, 1, t)
      } else if (type === 'radial') {
        const qx0 = u * aspect - cx * aspect, qy0 = v - cy
        const qx = (cs * qx0 + sn * qy0) / Math.max(rx, 1e-4)
        const qy = (-sn * qx0 + cs * qy0) / Math.max(ry, 1e-4)
        w = 1 - smooth(1 - f, 1, Math.hypot(qx, qy))
      } else if (type === 'lum') {
        const L = u
        w = smooth(lo / 100 - sm / 100, lo / 100, L) * (1 - smooth(hi / 100, hi / 100 + sm / 100, L))
      }
      if (invert) w = 1 - w
      const i = (py * S + px) * 4
      const k = on ? w : w * 0.35
      id.data[i] = Math.round(246 * k)
      id.data[i + 1] = Math.round(235 * k)
      id.data[i + 2] = Math.round(214 * k)
      id.data[i + 3] = 255
    }
    const tmp = document.createElement('canvas')
    tmp.width = S; tmp.height = S
    tmp.getContext('2d')!.putImageData(id, 0, 0)
    x.imageSmoothingEnabled = true
    x.drawImage(tmp, 0, 0, W, H)
  }, [raster, type, invert, feather, rot, p0x, p0y, p1x, p1y, cx, cy, rx, ry, lo, hi, sm, aspect, on, swatch])

  useEffect(() => {
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const cv = ref.current
    if (!cv) return
    const ro = new ResizeObserver(() => draw())
    ro.observe(cv)
    return () => ro.disconnect()
  }, [draw])

  return <canvas ref={ref} className="pro-preview" style={{ aspectRatio: `${clamp(aspect, 0.4, 3)}` }} role="img" aria-label={`${mask.name} preview`} />
}

// ---------------------------------------------------------------------------
// 3-way grading wheel
// ---------------------------------------------------------------------------

function drawWheel(cv: HTMLCanvasElement, hue: number, sat: number) {
  const rect = cv.getBoundingClientRect()
  if (rect.width < 4) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const W = Math.max(4, Math.round(rect.width * dpr))
  if (cv.width !== W || cv.height !== W) { cv.width = W; cv.height = W }
  const x = cv.getContext('2d')
  if (!x) return
  const c = W / 2, R = c - 2 * dpr
  x.clearRect(0, 0, W, W)
  x.lineWidth = 3.2 * dpr
  for (let a = 0; a < 360; a += 3) {
    x.strokeStyle = hueCss(a, 0.68, 0.14)
    x.beginPath(); x.arc(c, c, R - 1.6 * dpr, -(a + 1.8) * Math.PI / 180, -(a - 1.8) * Math.PI / 180); x.stroke()
  }
  x.fillStyle = '#17130f'
  x.beginPath(); x.arc(c, c, R - 4.5 * dpr, 0, Math.PI * 2); x.fill()
  x.strokeStyle = 'rgba(255,244,224,.14)'; x.lineWidth = 1
  x.beginPath()
  x.moveTo(c - R + 6 * dpr, c); x.lineTo(c + R - 6 * dpr, c)
  x.moveTo(c, c - R + 6 * dpr); x.lineTo(c, c + R - 6 * dpr)
  x.stroke()
  x.beginPath(); x.arc(c, c, (R - 6 * dpr) / 2, 0, Math.PI * 2); x.stroke()
  const rr = sat / 100 * (R - 9 * dpr)
  const px = c + Math.cos(hue * Math.PI / 180) * rr, py = c - Math.sin(hue * Math.PI / 180) * rr
  if (sat > 0) {
    x.strokeStyle = hueCss(hue, 0.7, 0.16); x.lineWidth = 1.5 * dpr
    x.beginPath(); x.moveTo(c, c); x.lineTo(px, py); x.stroke()
  }
  x.fillStyle = sat > 0 ? hueCss(hue, 0.72, 0.05 + sat / 100 * 0.14) : '#8b857c'
  x.strokeStyle = '#fffaf0'; x.lineWidth = 1.5 * dpr
  x.beginPath(); x.arc(px, py, 4.5 * dpr, 0, Math.PI * 2); x.fill(); x.stroke()
}

function GradeWheel({ name, hue, sat, onDrag, onReset }: {
  name: string
  hue: number
  sat: number
  onDrag: (hue: number, sat: number, preview: boolean) => void
  onReset: () => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [drag, setDrag] = useState<[number, number] | null>(null)
  const dragRef = useRef<[number, number] | null>(null)
  const active = useRef(false)
  const lastTap = useRef(0)
  const shownH = drag ? drag[0] : hue
  const shownS = drag ? drag[1] : sat

  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const draw = () => drawWheel(cv, shownH, shownS)
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(draw)
    ro.observe(cv)
    return () => ro.disconnect()
  }, [shownH, shownS])

  const setLocal = (v: [number, number] | null) => { dragRef.current = v; setDrag(v) }
  const values = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect()
    const c = r.width / 2, dx = e.clientX - r.left - c, dy = -(e.clientY - r.top - c), R = Math.max(1, c - 11)
    let h = Math.atan2(dy, dx) * 180 / Math.PI
    if (h < 0) h += 360
    return [Math.round(h) % 360, Math.round(clamp(Math.hypot(dx, dy) / R, 0, 1) * 100)]
  }

  return (
    <div className="pro-wheel">
      <canvas ref={ref} className="pro-wheel-cv" role="slider" tabIndex={0}
        aria-label={`${name} tint wheel`} aria-orientation="horizontal"
        aria-valuemin={0} aria-valuemax={360} aria-valuenow={hue}
        aria-valuetext={sat ? `hue ${hue}°, strength ${sat} of 100` : 'neutral, no tint'}
        title="Drag to tint, double-click to reset. Arrow left and right change hue, up and down change strength, Delete resets."
        onPointerDown={e => {
          if (e.button) return
          e.preventDefault()
          const now = performance.now()
          if (now - lastTap.current < 320) { lastTap.current = 0; onReset(); return }
          lastTap.current = now
          e.currentTarget.setPointerCapture(e.pointerId)
          active.current = true
          const v = values(e)
          setLocal(v); onDrag(v[0], v[1], true)
        }}
        onPointerMove={e => {
          if (!active.current) return
          const v = values(e)
          setLocal(v); onDrag(v[0], v[1], true)
        }}
        onPointerUp={() => {
          if (!active.current) return
          active.current = false
          const v = dragRef.current
          setLocal(null)
          if (v) onDrag(v[0], v[1], false)
        }}
        onPointerCancel={() => { if (!active.current) return; active.current = false; setLocal(null) }}
        onKeyDown={(e: ReactKeyboardEvent<HTMLCanvasElement>) => {
          const step = e.shiftKey ? 15 : 5
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            onDrag((hue + (e.key === 'ArrowLeft' ? -step : step) + 360) % 360, sat || 20, false)
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            onDrag(hue, clamp(sat + (e.key === 'ArrowUp' ? step : -step), 0, 100), false)
          } else if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault()
            onReset()
          }
        }}
      />
      <span className="pro-wheel-name">{name}</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tone curve editor
// ---------------------------------------------------------------------------

function drawCurveCanvas(cv: HTMLCanvasElement, recipe: Recipe, channel: CurveCh, pts: Curve, sel: number, lumHist: Uint32Array) {
  const rect = cv.getBoundingClientRect()
  if (rect.width < 8 || rect.height < 8) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const W = Math.max(8, Math.round(rect.width * dpr)), H = Math.max(8, Math.round(rect.height * dpr))
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
  const x = cv.getContext('2d')
  if (!x) return
  const pad = 9 * dpr, w = W - pad * 2, h = H - pad * 2
  x.clearRect(0, 0, W, H)
  x.fillStyle = '#161310'
  x.fillRect(0, 0, W, H)
  // luminance histogram behind
  let mx = 1
  for (let i = 2; i < 254; i++) mx = Math.max(mx, lumHist[i] || 0)
  x.fillStyle = 'rgba(255,244,224,.09)'
  x.beginPath()
  x.moveTo(pad, pad + h)
  for (let i = 0; i < 256; i++) x.lineTo(pad + i / 255 * w, pad + h - Math.min(1, Math.sqrt((lumHist[i] || 0) / mx)) * h * 0.9)
  x.lineTo(pad + w, pad + h)
  x.fill()
  // grid + diagonal
  x.lineWidth = 1
  x.strokeStyle = 'rgba(255,244,224,.08)'
  x.beginPath()
  for (let i = 0; i <= 4; i++) {
    const px = Math.round(pad + w * i / 4) + 0.5, py = Math.round(pad + h * i / 4) + 0.5
    x.moveTo(px, pad); x.lineTo(px, pad + h)
    x.moveTo(pad, py); x.lineTo(pad + w, py)
  }
  x.stroke()
  x.strokeStyle = 'rgba(255,244,224,.16)'
  x.beginPath(); x.moveTo(pad, pad + h); x.lineTo(pad + w, pad); x.stroke()
  // curves
  const pc = paramCurve(recipe)
  const plot = (ch: CurveCh, alpha: number, lw: number) => {
    const f0 = splineEval(recipe.curve[ch])
    const f = ch === 'rgb' ? (t: number) => f0(pc(t)) : f0
    x.strokeStyle = CURVE_COLORS[ch]
    x.globalAlpha = alpha
    x.lineWidth = lw * dpr
    x.beginPath()
    for (let i = 0; i <= 128; i++) {
      const t = i / 128, y = clamp(f(t), 0, 1)
      const px = pad + t * w, py = pad + h - y * h
      if (i) x.lineTo(px, py); else x.moveTo(px, py)
    }
    x.stroke()
    x.globalAlpha = 1
  }
  for (const ch of ['r', 'g', 'b', 'rgb'] as const) {
    if (ch !== channel && !isIdentityCurve(recipe.curve[ch])) plot(ch, 0.36, 1)
  }
  // active channel (with local drag override)
  {
    const f0 = splineEval(pts)
    const f = channel === 'rgb' ? (t: number) => f0(pc(t)) : f0
    x.strokeStyle = CURVE_COLORS[channel]
    x.lineWidth = 1.75 * dpr
    x.beginPath()
    for (let i = 0; i <= 128; i++) {
      const t = i / 128, y = clamp(f(t), 0, 1)
      const px = pad + t * w, py = pad + h - y * h
      if (i) x.lineTo(px, py); else x.moveTo(px, py)
    }
    x.stroke()
  }
  pts.forEach((p, i) => {
    const px = pad + p[0] * w, py = pad + h - p[1] * h
    const s = (i === sel ? 4.6 : 3.5) * dpr
    x.fillStyle = i === sel ? '#fffaf0' : '#161310'
    x.strokeStyle = CURVE_COLORS[channel]
    x.lineWidth = 1.5 * dpr
    x.beginPath(); x.rect(px - s, py - s, s * 2, s * 2); x.fill(); x.stroke()
  })
}

function CurveEditor({ recipe, channel, histVersion, getHist, onPreview, onCommit }: {
  recipe: Recipe
  channel: CurveCh
  histVersion: number
  getHist: () => Uint32Array
  onPreview: (pts: Curve) => void
  onCommit: (pts: Curve) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [local, setLocalState] = useState<Curve | null>(null)
  const localRef = useRef<Curve | null>(null)
  const [sel, setSel] = useState(-1)
  const drag = useRef<{ index: number; moved: boolean } | null>(null)
  const lastTap = useRef({ t: 0, i: -1 })
  const setLocal = (v: Curve | null) => { localRef.current = v; setLocalState(v) }
  const pts = local ?? recipe.curve[channel]

  useEffect(() => {
    localRef.current = null
    setLocalState(null)
    setSel(-1)
    drag.current = null
  }, [channel])

  const draw = useCallback(() => {
    const cv = ref.current
    if (!cv) return
    drawCurveCanvas(cv, recipe, channel, local ?? recipe.curve[channel], sel, getHist())
  }, [recipe, channel, local, sel, getHist, histVersion])

  useEffect(() => {
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const cv = ref.current
    if (!cv) return
    const ro = new ResizeObserver(() => draw())
    ro.observe(cv)
    return () => ro.disconnect()
  }, [draw])

  const pos = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect()
    const pad = 9
    return [
      clamp((e.clientX - r.left - pad) / Math.max(1, r.width - pad * 2), 0, 1),
      clamp(1 - (e.clientY - r.top - pad) / Math.max(1, r.height - pad * 2), 0, 1),
    ]
  }
  const near = (x: number, y: number, w: number, h: number) => {
    let bi = -1, bd = Infinity
    pts.forEach((p, i) => {
      const d = Math.hypot((p[0] - x) * w, (p[1] - y) * h)
      if (d < bd) { bd = d; bi = i }
    })
    return bd < 14 ? bi : -1
  }

  const onKey = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const n = pts.length
    const fine = e.shiftKey ? 0.05 : 0.01
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      const dir = e.key === 'ArrowRight' ? 1 : -1
      setSel(sel < 0 ? (dir > 0 ? 0 : n - 1) : clamp(sel + dir, 0, n - 1))
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      if (sel < 0 || !pts[sel]) { setSel(0); return }
      const dy = e.key === 'ArrowUp' ? fine : -fine
      const y = clamp(pts[sel][1] + dy, 0, 1)
      onCommit(pts.map((q, k) => k === sel ? [q[0], Math.round(y * 1e4) / 1e4] as [number, number] : q) as Curve)
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (sel <= 0 || sel >= n - 1) return
      e.preventDefault()
      onCommit(pts.filter((_, k) => k !== sel) as Curve)
      setSel(sel - 1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (n >= 12) return
      let gi = 0, gap = -1
      for (let k = 0; k < n - 1; k++) {
        const g = pts[k + 1][0] - pts[k][0]
        if (g > gap) { gap = g; gi = k }
      }
      const x = (pts[gi][0] + pts[gi + 1][0]) / 2
      const y = clamp(splineEval(pts)(x), 0, 1)
      const next = pts.slice() as Curve
      next.splice(gi + 1, 0, [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4])
      setSel(gi + 1)
      onCommit(next)
    }
  }
  const instructions = 'Arrow left and right select a point, up and down move it (Shift for larger steps), Enter adds a point, Delete removes the selected point. Pointer: click to add, drag to shape, double-click a point to remove it.'
  const status = sel >= 0 && pts[sel]
    ? `Point ${sel + 1} of ${pts.length}: input ${Math.round(pts[sel][0] * 100)}%, output ${Math.round(pts[sel][1] * 100)}%`
    : ''

  return (
    <>
    <canvas ref={ref} className="pro-curve" role="application" tabIndex={0}
      aria-label={`Tone curve, ${CURVE_NAMES[channel]} channel. ${instructions}`} title={instructions}
      onKeyDown={onKey}
      onPointerDown={e => {
        if (e.button) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        const r = e.currentTarget.getBoundingClientRect()
        const [x, y] = pos(e)
        let i = near(x, y, r.width, r.height)
        const now = performance.now()
        if (i >= 0 && now - lastTap.current.t < 360 && i === lastTap.current.i && i > 0 && i < pts.length - 1) {
          const next = pts.filter((_, k) => k !== i) as Curve
          lastTap.current = { t: 0, i: -1 }
          setLocal(null)
          setSel(-1)
          onCommit(next)
          return
        }
        lastTap.current = { t: now, i }
        if (i < 0) {
          if (pts.length >= 12) return
          let k = pts.findIndex(p => p[0] > x)
          if (k < 0) k = pts.length
          if (k === 0) k = 1
          const next = pts.slice() as Curve
          next.splice(k, 0, [x, y])
          i = k
          setLocal(next)
          setSel(k)
          drag.current = { index: k, moved: true }
          return
        }
        setSel(i)
        drag.current = { index: i, moved: false }
      }}
      onPointerMove={e => {
        const d = drag.current
        if (!d) return
        const base = localRef.current ?? recipe.curve[channel]
        const i = d.index
        if (!base[i]) return
        const [x, y] = pos(e)
        const lo = i === 0 ? 0 : base[i - 1][0] + 0.012
        const hi = i === base.length - 1 ? 1 : base[i + 1][0] - 0.012
        let nx: number
        if (i === 0) nx = Math.min(clamp(x, 0, 0.5), hi)
        else if (i === base.length - 1) nx = Math.max(clamp(x, 0.5, 1), lo)
        else nx = clamp(x, lo, hi)
        const next = base.map((q, k) => k === i ? [nx, y] as [number, number] : q) as Curve
        d.moved = true
        setLocal(next)
        onPreview(next)
      }}
      onPointerUp={() => {
        const d = drag.current
        drag.current = null
        if (!d || !d.moved) return
        const final = localRef.current ?? recipe.curve[channel]
        setLocal(null)
        onCommit(final)
      }}
      onPointerCancel={() => { drag.current = null; setLocal(null) }}
    />
    <span className="pro-sr" role="status" aria-live="polite">{status}</span>
    </>
  )
}

// ---------------------------------------------------------------------------
// ProPanel
// ---------------------------------------------------------------------------

export function ProPanel({ image, recipe, change, notify, tool, setTool, point, steps, snaps, setSnaps }: ProProps) {
  const [sel, setSel] = useState(-1)
  const [tab, setTab] = useState<TabId>('masks')
  const [hslMode, setHslMode] = useState(0)
  const [curveCh, setCurveCh] = useState<CurveCh>('rgb')
  const [brush, setBrush] = useState<BrushState>({ size: 12, feather: 60, flow: 70, erase: false })
  const [healSize, setHealSize] = useState(2.2)
  const [snapName, setSnapName] = useState('')
  const [clip, setClip] = useState({ sh: false, hi: false })
  const [scopeV, setScopeV] = useState(0)

  const sideRef = useRef<{ image: OpenPhoto; session: EngineSession } | null>(null)
  const lastSeq = useRef(-1)
  const stroke = useRef<{
    timer: ReturnType<typeof setTimeout> | undefined
    latest: Recipe | null
    label: string
    epoch: number
  }>({ timer: undefined, latest: null, label: 'Brush stroke', epoch: 0 })
  const changeRef = useRef(change)
  const pointRef = useRef<(u: number, v: number) => void>(() => {})
  const histRef = useRef<HTMLCanvasElement>(null)
  const scope = useRef({
    r: new Uint32Array(256), g: new Uint32Array(256), b: new Uint32Array(256), l: new Uint32Array(256),
    n: 1, cl: 0, ch: 0, ready: false,
  })

  const count = recipe.masks.length
  const cur = count ? Math.min(Math.max(sel, 0), count - 1) : -1
  const selected = cur >= 0 ? recipe.masks[cur] : undefined
  const spots = recipe.spots ?? []
  const aspect = image.source.w / image.source.h

  // ----- side session: selection, detection and the edited-frame histogram -----

  const getSide = useCallback((): EngineSession | null => {
    if (image.cpu) return null
    const current = sideRef.current
    if (current && current.image === image) return current.session
    try { current?.session.dispose() } catch { /* best effort */ }
    sideRef.current = null
    try {
      const session = new EngineSession(image.source)
      sideRef.current = { image, session }
      return session
    } catch {
      return null
    }
  }, [image])

  const getLumHist = useCallback(() => scope.current.l, [])

  const syncSide = (session: EngineSession) => {
    session.recipe.geo = JSON.parse(JSON.stringify(recipe.geo)) as Recipe['geo']
    session.recipe.masks = recipe.masks.slice()
  }

  // ----- brush stroke lifecycle -----

  const cancelStroke = useCallback(() => {
    const s = stroke.current
    if (s.timer) { clearTimeout(s.timer); s.timer = undefined }
    s.latest = null
    s.epoch++
  }, [])

  const flushStroke = useCallback(() => {
    const s = stroke.current
    if (s.timer) { clearTimeout(s.timer); s.timer = undefined }
    if (!s.latest) return
    const latest = s.latest
    s.latest = null
    changeRef.current(latest, s.label)
  }, [])

  // ----- immutable recipe edits -----

  function emit(next: Recipe, label: string, preview = false) {
    cancelStroke()
    change(next, label, preview)
  }

  function patch(fn: (draft: Recipe) => void, label: string, preview = false) {
    const next = cloneRecipe(recipe)
    fn(next)
    emit(next, label, preview)
  }

  function patchMask(fn: (mask: Mask) => void, label: string, preview = false) {
    if (cur < 0) return
    const next = cloneRecipe(recipe)
    const mask = next.masks[cur]
    if (!mask) return
    fn(mask)
    emit(next, label, preview)
  }

  // ----- tools -----

  function ensureBrush() {
    if (selected?.type === 'brush') return
    const existing = recipe.masks.findIndex(m => m.type === 'brush')
    if (existing >= 0) { setSel(existing); return }
    if (recipe.masks.length >= MAX_MASKS) {
      notify(`A photo can carry ${MAX_MASKS} masks. Delete one to add another.`)
      return
    }
    const next = cloneRecipe(recipe)
    const mask = newMask('brush', { raster: new Uint8Array(MASK_RES * MASK_RES) })
    next.masks.push(mask)
    emit(next, 'Add mask: ' + mask.name)
    setSel(next.masks.length - 1)
  }

  function toolHint(next: Tool): string {
    if (next === 'brush') return 'Paint on the photo to build the mask. Turn on Erase to remove.'
    if (next === 'heal') return 'Click a blemish to heal it. Click a spot again to remove it.'
    if (next === 'clone') return 'Click to clone from a nearby source. Click a spot again to remove it.'
    if (next === 'object') return 'Click an object in the photo to select it.'
    if (next === 'eyedropper') return selected?.type === 'color'
      ? 'Click the color in the photo to select it.'
      : 'Click something that should be neutral grey.'
    return ''
  }

  function activateTool(next: Tool) {
    if (next === 'brush') ensureBrush()
    if (tool === next) return
    setTool(next)
    const hint = toolHint(next)
    if (hint) notify(hint)
  }

  // ----- masks -----

  function selectMask(i: number) {
    setSel(i)
    const m = recipe.masks[i]
    if (tool === 'brush' && m?.type !== 'brush') setTool('view')
  }

  function deleteMask(i: number) {
    const m = recipe.masks[i]
    if (!m) return
    const next = cloneRecipe(recipe)
    next.masks.splice(i, 1)
    setSel(s => Math.max(-1, Math.min(s >= i ? s - 1 : s, next.masks.length - 1)))
    emit(next, 'Delete mask: ' + m.name)
    notify(`${m.name} deleted`)
  }

  function addMaskOf(kind: AddKind) {
    if (kind === 'object') { activateTool('object'); return }
    if (recipe.masks.length >= MAX_MASKS) {
      notify(`A photo can carry ${MAX_MASKS} masks. Delete one to add another.`)
      return
    }
    if (kind === 'brush') {
      if (selected?.type === 'brush') { activateTool('brush'); return }
      const existing = recipe.masks.findIndex(m => m.type === 'brush')
      if (existing >= 0) { setSel(existing); activateTool('brush'); return }
      const next = cloneRecipe(recipe)
      const mask = newMask('brush', { raster: new Uint8Array(MASK_RES * MASK_RES) })
      next.masks.push(mask)
      emit(next, 'Add mask: ' + mask.name)
      setSel(next.masks.length - 1)
      if (tool !== 'brush') {
        setTool('brush')
        notify(toolHint('brush'))
      }
      return
    }
    if (kind === 'linear' || kind === 'radial' || kind === 'lum' || kind === 'color') {
      const next = cloneRecipe(recipe)
      const mask = newMask(kind)
      const same = next.masks.filter(x => x.type === kind).length
      if (same) mask.name += ` ${same + 1}`
      next.masks.push(mask)
      emit(next, 'Add mask: ' + mask.name)
      setSel(next.masks.length - 1)
      notify(kind === 'color'
        ? `${mask.name} added — use the eyedropper to pick its color.`
        : `${mask.name} added`)
      return
    }
    // sky / subject / skin / background: detected on the separate session
    const side = getSide()
    if (!side) { notify('This mask needs WebGL2, which is unavailable.'); return }
    try {
      syncSide(side)
      const mask = side.addAutoMask(kind === 'background' ? 'background' : kind)
      if (!mask) {
        notify(kind === 'sky' ? 'No sky found in this photo'
          : kind === 'subject' ? 'No clear subject found in this photo'
            : kind === 'skin' ? 'No skin tones found in this photo'
              : 'No clear subject found to keep sharp')
        return
      }
      const next = cloneRecipe(recipe)
      next.masks.push(mask)
      emit(next, 'Add mask: ' + mask.name)
      setSel(next.masks.length - 1)
      const pct = Math.round(maskCover(mask.raster) * 100)
      notify(kind === 'background'
        ? 'Background blurred: the subject mask is the depth. Adjust Blur inside the mask.'
        : `${mask.name}: about ${pct}% of the frame${kind === 'skin' ? ', edges refined' : ''}.`)
    } catch (error) {
      notify('The mask could not be computed: ' + errText(error))
    }
  }

  function recomputeMask() {
    if (!selected || (selected.type !== 'sky' && selected.type !== 'subject')) return
    const kind = selected.type
    const side = getSide()
    if (!side) { notify('This mask needs WebGL2, which is unavailable.'); return }
    try {
      const r = side.detectMask(kind, { feather: selected.feather ?? 15 })
      if (r.cover < 0.01) {
        notify(kind === 'sky' ? 'No sky found in this photo' : 'No clear subject found in this photo')
        return
      }
      const name = selected.name
      patchMask(m => { m.raster = r.raster }, `${name} recomputed`)
      notify(`${name} recomputed`)
    } catch (error) {
      notify('The mask could not be recomputed: ' + errText(error))
    }
  }

  function refineEdge() {
    if (!selected?.raster) return
    const side = getSide()
    if (!side) { notify('Refining the edge needs WebGL2, which is unavailable.'); return }
    const name = selected.name
    try {
      const base = side.refineMask(selected.base ?? selected.raster)
      patchMask(m => {
        m.base = base
        setMaskEdge(m, m.edgeShift ?? 0, m.edgeFeather ?? 0)
        m.refined = true
      }, 'Refine edge: ' + name)
      notify(`${name} edge refined`)
    } catch (error) {
      notify('The edge could not be refined: ' + errText(error))
    }
  }

  // ----- retouch points -----

  function srcUV(u: number, v: number): [number, number] {
    const [x, y] = m3ap(geoMatrix(image.source, recipe.geo), u, v)
    return [x, y]
  }

  function brushPoint(src: [number, number]) {
    const next = cloneRecipe(recipe)
    const mask = cur >= 0 ? next.masks[cur] : undefined
    if (!mask || mask.type !== 'brush') {
      notify('Select or add a Brush mask to paint.')
      return
    }
    const raster = new Uint8Array(mask.raster ?? new Uint8Array(MASK_RES * MASK_RES))
    if (!stampBrush(raster, image.source, src, brush)) return
    mask.raster = raster
    if (mask.base) {
      mask.base = raster
      mask.edgeShift = 0
      mask.edgeFeather = 0
    }
    const label = brush.erase ? 'Brush erase' : 'Brush stroke'
    const s = stroke.current
    change(next, label, true)
    s.latest = next
    s.label = label
    if (s.timer) clearTimeout(s.timer)
    const epoch = s.epoch
    s.timer = setTimeout(() => {
      s.timer = undefined
      if (s.epoch !== epoch || !s.latest) return
      const latest = s.latest
      s.latest = null
      changeRef.current(latest, s.label)
    }, 380)
  }

  function healPoint(src: [number, number], mode: 'heal' | 'clone') {
    const list = recipe.spots ?? []
    const hit = list.findIndex(o => Math.hypot((o.x - src[0]) * aspect, o.y - src[1]) < o.r)
    if (hit >= 0) {
      const next = cloneRecipe(recipe)
      next.spots = list.filter((_, i) => i !== hit)
      emit(next, 'Heal spot removed')
      notify('Spot removed')
      return
    }
    if (list.some(o => Math.hypot((o.x + o.dx - src[0]) * aspect, o.y + o.dy - src[1]) < o.r)) {
      notify('That is a spot’s source patch — click the blemish circle to remove the spot.')
      return
    }
    if (src[0] < 0 || src[0] > 1 || src[1] < 0 || src[1] > 1) return
    if (list.length >= MAX_SPOTS) {
      notify(`That is ${MAX_SPOTS} spots, the limit. Remove one to add another.`)
      return
    }
    const rr = healSize / 100
    const found = healSource(image.grid, aspect, src[0], src[1], rr)
    const spot: Spot = { x: src[0], y: src[1], r: rr, dx: found.dx, dy: found.dy, g: found.g }
    if (mode === 'clone') { spot.c = 1; spot.g = 1 }
    const next = cloneRecipe(recipe)
    next.spots = [...list, spot]
    emit(next, mode === 'clone' ? 'Clone spot' : 'Heal spot')
    notify(`${mode === 'clone' ? 'Clone' : 'Heal'} spot added (${next.spots.length}/${MAX_SPOTS})`)
  }

  function objectPoint(u: number, v: number) {
    if (recipe.masks.length >= MAX_MASKS) {
      notify(`A photo can carry ${MAX_MASKS} masks. Delete one to add another.`)
      return
    }
    const side = getSide()
    if (!side) { notify('Object selection needs WebGL2, which is unavailable.'); return }
    try {
      syncSide(side)
      const mask = side.selectObject(u, v)
      if (!mask) { notify('Nothing clear to select there — try clicking the object itself.'); return }
      const next = cloneRecipe(recipe)
      next.masks.push(mask)
      emit(next, 'Add mask: ' + mask.name)
      setSel(next.masks.length - 1)
      notify(`${mask.name} selected: ${Math.round(maskCover(mask.raster) * 100)}% of the frame, edges refined.`)
    } catch (error) {
      notify('Object selection failed: ' + errText(error))
    }
  }

  function pickPoint(src: [number, number]) {
    const c = proxyColorAt(image.grid, src)
    if (!c) return
    if (selected?.type === 'color') {
      const lab = oklab(toLin(c[0] / 255), toLin(c[1] / 255), toLin(c[2] / 255))
      patchMask(m => { m.lab = [lab[0], lab[1], lab[2]] }, 'Color range picked')
      notify(`Color range picked for ${selected.name}`)
    } else {
      const [t, ti] = wbFromColor(c[0], c[1], c[2])
      patch(r => { r.temp = t; r.tint = ti }, 'White balance from picked neutral')
      notify(`White balance: temp ${t > 0 ? '+' : ''}${t}, tint ${ti > 0 ? '+' : ''}${ti}`)
    }
    setTool('view')
  }

  function handlePoint(u: number, v: number) {
    if (tool === 'view') return
    if (tool === 'object') { objectPoint(u, v); return }
    const src = srcUV(u, v)
    if (tool === 'brush') brushPoint(src)
    else if (tool === 'heal' || tool === 'clone') healPoint(src, tool)
    else if (tool === 'eyedropper') pickPoint(src)
  }

  // ----- histogram of the edited frame, rendered on the side session -----

  const paintScope = useCallback(() => {
    const cv = histRef.current
    if (!cv) return
    const rect = cv.getBoundingClientRect()
    if (rect.width < 4 || rect.height < 4) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const W = Math.max(4, Math.round(rect.width * dpr)), H = Math.max(4, Math.round(rect.height * dpr))
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
    const x = cv.getContext('2d')
    if (!x) return
    const s = scope.current
    x.fillStyle = '#161310'
    x.fillRect(0, 0, W, H)
    x.strokeStyle = 'rgba(255,244,224,.08)'
    x.lineWidth = 1
    x.beginPath()
    for (let i = 1; i < 4; i++) {
      const p = Math.round(W * i / 4) + 0.5
      x.moveTo(p, 0); x.lineTo(p, H)
    }
    x.stroke()
    let mx = 1
    for (let i = 2; i < 254; i++) mx = Math.max(mx, s.r[i], s.g[i], s.b[i])
    mx *= 1.08
    const top = 5 * dpr
    const drawH = (h: Uint32Array, col: string) => {
      x.fillStyle = col
      x.beginPath(); x.moveTo(0, H)
      for (let i = 0; i < 256; i++) x.lineTo(i / 255 * W, H - Math.min(1, Math.sqrt(h[i] / mx)) * (H - top))
      x.lineTo(W, H); x.fill()
    }
    x.globalCompositeOperation = 'lighter'
    drawH(s.r, 'rgb(150,58,44)')
    drawH(s.g, 'rgb(52,116,66)')
    drawH(s.b, 'rgb(58,80,146)')
    x.globalCompositeOperation = 'source-over'
    x.strokeStyle = 'rgba(255,246,228,.72)'
    x.lineWidth = Math.max(1, 1.25 * dpr)
    x.beginPath()
    for (let i = 0; i < 256; i++) {
      const y = H - Math.min(1, Math.sqrt(s.l[i] / mx)) * (H - top)
      const px = i / 255 * W
      if (i) x.lineTo(px, y); else x.moveTo(px, y)
    }
    x.stroke()
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      let px: Uint8Array | undefined
      if (!image.cpu) {
        const side = getSide()
        if (side) {
          try {
            Object.assign(side.recipe, cloneRecipe(recipe))
            const [ow, oh] = outSize(image.source, recipe.geo)
            const scale = Math.min(1, 260 / Math.max(ow, oh))
            const w = Math.max(1, Math.round(ow * scale)), h = Math.max(1, Math.round(oh * scale))
            px = side.renderGL(w, h, { scale, sel: -1, seed: 0 })
          } catch {
            px = undefined
          }
        }
      }
      const data = px ?? image.grid.px
      const s = scope.current
      s.r.fill(0); s.g.fill(0); s.b.fill(0); s.l.fill(0)
      s.n = Math.max(1, data.length / 4); s.cl = 0; s.ch = 0; s.ready = true
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2]
        s.r[r]++; s.g[g]++; s.b[b]++
        s.l[(r * 54 + g * 183 + b * 19) >> 8]++
        if (r >= 254 || g >= 254 || b >= 254) s.ch++
        if (r <= 1 && g <= 1 && b <= 1) s.cl++
      }
      paintScope()
      setClip({ sh: s.cl / s.n > 0.002, hi: s.ch / s.n > 0.002 })
      setScopeV(v => v + 1)
    }, 190)
    return () => clearTimeout(timer)
  }, [recipe, image, getSide, paintScope])

  useEffect(() => {
    const cv = histRef.current
    if (!cv || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => paintScope())
    ro.observe(cv)
    return () => ro.disconnect()
  }, [paintScope])

  // ----- effects: refs, point consumption, per-image reset -----

  useEffect(() => { changeRef.current = change })
  useEffect(() => { pointRef.current = handlePoint })

  useEffect(() => {
    if (!point) return
    if (point.seq === lastSeq.current) return
    lastSeq.current = point.seq
    pointRef.current(point.u, point.v)
  }, [point])

  useEffect(() => {
    lastSeq.current = -1
    setSnapName('')
    setSel(-1)
    cancelStroke()
    return () => {
      cancelStroke()
      try { sideRef.current?.session.dispose() } catch { /* best effort */ }
      sideRef.current = null
    }
  }, [image, cancelStroke])

  useEffect(() => {
    if (tool !== 'brush') flushStroke()
  }, [tool, flushStroke])

  // ----- snapshots and history -----

  function takeSnapshot() {
    if (snaps.length >= 20) return notify('Delete a snapshot before adding another. Each photo can have 20.')
    const name = snapName.trim() || `Snapshot ${snaps.length + 1}`
    setSnaps([...snaps, { name, P: cloneRecipe(recipe) }])
    setSnapName('')
    notify(`Snapshot taken: ${name}`)
  }

  function restoreSnapshot(snap: { name: string; P: Recipe }) {
    emit(cloneRecipe(snap.P), `Snapshot: ${snap.name}`)
    notify(`Restored snapshot: ${snap.name}`)
  }

  function deleteSnapshot(i: number) {
    const name = snaps[i]?.name
    setSnaps(snaps.filter((_, k) => k !== i))
    if (name) notify(`Snapshot deleted: ${name}`)
  }

  function restoreStep(i: number) {
    const step = steps[i]
    if (!step || i === steps.length - 1) return
    emit(cloneRecipe(step.P), step.label)
    notify(`Back to: ${step.label}`)
  }

  // ----- shared small renderers -----

  const vecSlider = (field: 'p0' | 'p1' | 'c' | 'r', axis: 0 | 1, label: string, min: number, max: number, step: number, percent: boolean) => {
    if (!selected) return null
    const arr = selected[field] ?? (field === 'r' ? [0.3, 0.3] : field === 'c' ? [0.5, 0.5] : field === 'p1' ? [0.5, 0.55] : [0.5, 0.2])
    const readout = percent ? (v: number) => `${Math.round(v * 100)}%` : undefined
    return (
      <Slider key={`${field}${axis}`} label={label} value={arr[axis]} min={min} max={max} step={step} format={readout ?? fmtFor(min, max, 2)}
        onPreview={v => patchMask(m => setVec(m, field, axis, v), label, true)}
        onCommit={v => patchMask(m => setVec(m, field, axis, v), label)} />
    )
  }

  const maskNum = (key: 'opacity' | 'feather' | 'rot' | 'lo' | 'hi' | 'smooth' | 'tol' | 'edgeShift' | 'edgeFeather', label: string, value: number, min: number, max: number, def: number) => (
    <Slider key={key} label={label} value={value} min={min} max={max} defaultValue={def} format={fmtFor(min, max)}
      onPreview={v => patchMask(m => { m[key] = v }, `${selected?.name ?? 'Mask'} ${label.toLowerCase()}`, true)}
      onCommit={v => patchMask(m => { m[key] = v }, `${selected?.name ?? 'Mask'} ${label.toLowerCase()}`)} />
  )

  // ----- contextual tool card -----

  function renderContext() {
    if (tool === 'brush') {
      return (
        <div className="pro-context">
          <div className="pro-context-head">
            <Brush aria-hidden="true" /><span>Brush</span>
            <span className="pro-spacer" />
            <Chip pressed={brush.erase} onPressedChange={on => setBrush(b => ({ ...b, erase: on }))}>
              <Eraser aria-hidden="true" />{brush.erase ? 'Erasing' : 'Erase'}
            </Chip>
          </div>
          <Slider label="Size" value={brush.size} min={1} max={60} defaultValue={12}
            onPreview={v => setBrush(b => ({ ...b, size: v }))} onCommit={v => setBrush(b => ({ ...b, size: v }))} />
          <Slider label="Feather" value={brush.feather} min={0} max={100} defaultValue={60}
            onPreview={v => setBrush(b => ({ ...b, feather: v }))} onCommit={v => setBrush(b => ({ ...b, feather: v }))} />
          <Slider label="Flow" value={brush.flow} min={5} max={100} defaultValue={70}
            onPreview={v => setBrush(b => ({ ...b, flow: v }))} onCommit={v => setBrush(b => ({ ...b, flow: v }))} />
          <Note>{brush.erase
            ? 'Drag on the photo to erase from the selected brush mask.'
            : 'Drag on the photo to paint the selected brush mask.'}</Note>
        </div>
      )
    }
    if (tool === 'heal' || tool === 'clone') {
      const mode = tool === 'clone' ? 'clone' : 'heal'
      return (
        <div className="pro-context">
          <div className="pro-context-head">
            {mode === 'clone' ? <Stamp aria-hidden="true" /> : <Bandage aria-hidden="true" />}<span>Retouch</span>
            <span className="pro-spacer" />
            <span className="ui-count">{spots.length}/{MAX_SPOTS}</span>
          </div>
          <SegmentedControl value={mode} aria-label="Retouch mode"
            onValueChange={v => { if (v === 'heal' || v === 'clone') setTool(v) }}>
            <SegmentedControlIndicator />
            <SegmentedControlItem value="heal">Heal</SegmentedControlItem>
            <SegmentedControlItem value="clone">Clone</SegmentedControlItem>
          </SegmentedControl>
          <Slider label="Spot size" value={healSize} min={0.6} max={8} step={0.1} format={fmtFor(0.6, 8, 1)} defaultValue={2.2}
            onPreview={v => setHealSize(v)} onCommit={v => setHealSize(v)} />
          {spots.length > 0 && (
            <Button size="sm" onClick={() => { patch(r => { r.spots = [] }, 'Heal spots cleared'); notify('Heal spots cleared') }}>
              Clear all spots
            </Button>
          )}
          <Note>Click a blemish to {mode} it; click a spot again to remove it.</Note>
        </div>
      )
    }
    if (tool === 'object') {
      return (
        <div className="pro-context">
          <div className="pro-context-head"><Target aria-hidden="true" /><span>Select object</span></div>
          <Note>Click an object in the photo: the selection grows out to its edges and is refined.</Note>
        </div>
      )
    }
    if (tool === 'eyedropper') {
      return (
        <div className="pro-context">
          <div className="pro-context-head"><Pipette aria-hidden="true" /><span>Picker</span></div>
          <Note>{selected?.type === 'color'
            ? `Click the color in the photo to select it for “${selected.name}”.`
            : 'Click something that should be neutral grey to set white balance.'}</Note>
        </div>
      )
    }
    return null
  }

  // ----- masks tab -----

  function renderMaskEditor() {
    if (!selected) return null
    const m = selected
    const name = m.name
    const combined = cur > 0 && !!m.op
    const adjCount = ADJ.filter(a => Math.abs(m.adj[a.key] ?? 0) > 1e-6).length
    const hasRaster = !!m.raster
    return (
      <div className="pro-editor" key={cur}>
        <div className="pro-editor-head">
          <span className="pro-row-ic">{maskIcon(m.type)}</span>
          <span className="pro-editor-name">{m.name}</span>
          <Chip pressed={!!m.invert}
            onPressedChange={() => patchMask(x => { x.invert = !x.invert }, `${name} ${m.invert ? 'not inverted' : 'inverted'}`)}>
            Invert
          </Chip>
        </div>
        <MaskPreview mask={m} aspect={aspect} />
        {cur > 0 && (
          <div className="ui-field">
            <span className="ui-field-label">Combine with the mask above</span>
            <SegmentedControl value={m.op ?? 'new'} aria-label="Combine mask"
              onValueChange={v => {
                const op = v as 'new' | MaskOp | null
                if (!op) return
                patchMask(x => { if (op === 'new') delete x.op; else x.op = op }, `${name} ${op === 'new' ? 'on its own' : OP_NAMES[op]}`)
              }}>
              <SegmentedControlIndicator />
              <SegmentedControlItem value="new">Own</SegmentedControlItem>
              <SegmentedControlItem value="add">Add</SegmentedControlItem>
              <SegmentedControlItem value="sub">Subtract</SegmentedControlItem>
              <SegmentedControlItem value="int">Intersect</SegmentedControlItem>
            </SegmentedControl>
          </div>
        )}

        {m.type === 'brush' && (
          <>
            <div className="pro-chips">
              <Chip pressed={tool === 'brush'} onPressedChange={() => activateTool('brush')}>
                <Brush aria-hidden="true" />Paint
              </Chip>
              {hasRaster && (
                <Button size="sm" variant="ghost" onClick={refineEdge} title="Snap the edge to the picture">
                  <Wand2 aria-hidden="true" />Refine edge
                </Button>
              )}
            </div>
            {hasRaster && (
              <>
                {maskNum('edgeFeather', 'Edge feather', m.edgeFeather ?? 0, 0, 100, 0)}
                {maskNum('edgeShift', 'Shift edge', m.edgeShift ?? 0, -50, 50, 0)}
              </>
            )}
            {!hasRaster && <Note>Switch to the Brush tool above to paint this mask.</Note>}
          </>
        )}

        {m.type === 'linear' && (
          <>
            <Note>Fully applied before the first point, fading to nothing at the second.</Note>
            {vecSlider('p0', 0, 'Start X', 0, 1, 0.005, true)}
            {vecSlider('p0', 1, 'Start Y', 0, 1, 0.005, true)}
            {vecSlider('p1', 0, 'End X', 0, 1, 0.005, true)}
            {vecSlider('p1', 1, 'End Y', 0, 1, 0.005, true)}
          </>
        )}

        {m.type === 'radial' && (
          <>
            {vecSlider('c', 0, 'Center X', 0, 1, 0.005, true)}
            {vecSlider('c', 1, 'Center Y', 0, 1, 0.005, true)}
            {vecSlider('r', 0, 'Width', 0.02, 1.5, 0.005, false)}
            {vecSlider('r', 1, 'Height', 0.02, 1.5, 0.005, false)}
            {maskNum('rot', 'Angle', m.rot ?? 0, -180, 180, 0)}
            {maskNum('feather', 'Feather', m.feather ?? 55, 0, 100, 55)}
          </>
        )}

        {m.type === 'lum' && (
          <>
            {maskNum('lo', 'From', m.lo ?? 60, 0, 100, 60)}
            {maskNum('hi', 'To', m.hi ?? 100, 0, 100, 100)}
            {maskNum('smooth', 'Smoothness', m.smooth ?? 30, 0, 100, 30)}
            <Note>Selects tones between From and To on the luminance ramp.</Note>
          </>
        )}

        {m.type === 'color' && (
          <>
            <div className="pro-picked">
              <span className="pro-swatch" aria-hidden="true" style={{ background: labCss(m.lab ?? [0.6, 0, 0]) }} />
              <span className="pro-picked-text">Range center color</span>
              <Chip pressed={tool === 'eyedropper'} onPressedChange={() => activateTool('eyedropper')}>
                <Pipette aria-hidden="true" />Pick
              </Chip>
            </div>
            {maskNum('tol', 'Tolerance', m.tol ?? 30, 1, 100, 30)}
          </>
        )}

        {(m.type === 'sky' || m.type === 'subject') && (
          <>
            <div className="pro-chips">
              <Button size="sm" variant="ghost" onClick={recomputeMask}><RotateCcw aria-hidden="true" />Recompute</Button>
            </div>
            <Slider label="Edge feather" value={m.feather ?? 15} min={0} max={100} defaultValue={15}
              onPreview={v => patchMask(x => { x.feather = v }, `${name} edge feather`, true)}
              onCommit={v => {
                const kind = m.type as 'sky' | 'subject'
                const side = getSide()
                if (!side) { patchMask(x => { x.feather = v }, `${name} edge feather`); return }
                try {
                  const r = side.detectMask(kind, { feather: v })
                  if (r.cover < 0.01) {
                    notify(kind === 'sky' ? 'No sky found in this photo' : 'No clear subject found in this photo')
                    return
                  }
                  patchMask(x => { x.feather = v; x.raster = r.raster }, `${name} recomputed`)
                  notify(`${name} recomputed with feather ${v}`)
                } catch (error) {
                  notify('The mask could not be recomputed: ' + errText(error))
                }
              }} />
          </>
        )}

        {maskNum('opacity', 'Amount', m.opacity ?? 100, 0, 100, 100)}

        {!combined && (
          <Collapsible className="pro-fold">
            <CollapsibleTrigger className="pro-fold-trigger">
              <span>Adjust inside the mask</span>
              <span className="pro-fold-meta">{adjCount ? `${adjCount} active` : ''}</span>
              <ChevronDown aria-hidden="true" />
            </CollapsibleTrigger>
            <CollapsiblePanel className="pro-fold-panel">
              {ADJ.map(a => (
                <Slider key={a.key} label={a.label} value={m.adj[a.key] ?? 0} min={a.min} max={a.max}
                  step={a.step ?? 1} format={fmtFor(a.min, a.max, a.digits ?? 0)} defaultValue={0}
                  onPreview={v => patchMask(x => { x.adj[a.key] = v }, `Mask ${a.label.toLowerCase()}`, true)}
                  onCommit={v => patchMask(x => { x.adj[a.key] = v }, `Mask ${a.label.toLowerCase()}`)} />
              ))}
            </CollapsiblePanel>
          </Collapsible>
        )}
        {combined && (
          <Note>
            This shape {OP_NAMES[m.op as MaskOp]} the mask above; its own adjustments stay off.
          </Note>
        )}
      </div>
    )
  }

  function renderMasksTab() {
    return (
      <div className="pro-section">
        <SectionTitle aside={<span className="ui-count">{count}/{MAX_MASKS}</span>}>Masks</SectionTitle>
        <div className="pro-add" role="group" aria-label="Add a mask">
          {ADD_MASKS.map(item => (
            <button key={item.kind} type="button" className="pro-add-btn" title={item.title}
              data-active={item.kind === 'object' && tool === 'object' || undefined}
              onClick={() => addMaskOf(item.kind)}>
              <item.icon aria-hidden="true" /><span>{item.name}</span>
            </button>
          ))}
        </div>
        {count === 0 && (
          <Note>A mask limits adjustments to part of the photo. Sky, Subject and Skin are worked out from the picture on this device.</Note>
        )}
        {count > 0 && (
          <div className="pro-list" role="list" aria-label="Masks">
            {recipe.masks.map((m, i) => (
              <div key={i} className="pro-row" data-active={i === cur || undefined} role="listitem">
                <button type="button" className="pro-row-main" aria-pressed={i === cur} onClick={() => selectMask(i)}>
                  <span className="pro-row-ic">{maskIcon(m.type)}</span>
                  <span className="pro-row-name">{i > 0 && m.op ? OP_PREFIX[m.op] : ''}{m.name}</span>
                  {!m.on && <span className="pro-row-off">off</span>}
                </button>
                <IconButton aria-label={m.on ? `Hide ${m.name}` : `Show ${m.name}`}
                  title={m.on ? 'Hide mask' : 'Show mask'}
                  onClick={() => patch(r => { const target = r.masks[i]; if (target) target.on = !target.on }, `${m.name} ${m.on ? 'off' : 'on'}`)}>
                  {m.on ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                </IconButton>
                <IconButton aria-label={`Delete ${m.name}`} title="Delete mask"
                  onClick={() => deleteMask(i)}>
                  <Trash2 aria-hidden="true" />
                </IconButton>
              </div>
            ))}
          </div>
        )}
        {renderMaskEditor()}
        {!selected && count > 0 && <Note>Pick a mask to adjust it, or add another.</Note>}
      </div>
    )
  }

  // ----- colour tab: HSL mixer + 3-way grading -----

  function renderColourTab() {
    return (
      <div className="pro-section pro-stack">
        <div className="pro-section">
          <SectionTitle aside={
            <Button size="sm" variant="ghost" onClick={() => {
              patch(r => { r.hsl = Array.from({ length: 8 }, () => [0, 0, 0] as [number, number, number]) }, 'Color mixer reset')
              notify('Color mixer reset')
            }}>Reset</Button>
          }>Color mixer</SectionTitle>
          <SegmentedControl value={String(hslMode)} aria-label="Color mixer channel"
            onValueChange={v => { if (v != null) setHslMode(Number(v)) }}>
            <SegmentedControlIndicator />
            <SegmentedControlItem value="0">Hue</SegmentedControlItem>
            <SegmentedControlItem value="1">Saturation</SegmentedControlItem>
            <SegmentedControlItem value="2">Luminance</SegmentedControlItem>
          </SegmentedControl>
          {BANDS.map(([band, hue], i) => (
            <Slider key={band} label={band} value={recipe.hsl[i]?.[hslMode] ?? 0} min={-100} max={100}
              gradient={hslGrad(hue, hslMode)} format={fmtSigned}
              onPreview={v => patch(r => { r.hsl[i][hslMode] = v }, `${band} ${HSL_MODES[hslMode]}`, true)}
              onCommit={v => patch(r => { r.hsl[i][hslMode] = v }, `${band} ${HSL_MODES[hslMode]}`)} />
          ))}
        </div>

        <div className="pro-section">
          <SectionTitle aside={
            <Button size="sm" variant="ghost" onClick={() => {
              patch(r => { r.grade = { sh: [0, 0, 0], mid: [0, 0, 0], hi: [0, 0, 0], blend: 50, balance: 0 } }, 'Color grading reset')
              notify('Color grading reset')
            }}>Reset</Button>
          }>Color grading</SectionTitle>
          <div className="pro-wheels">
            {ZONES.map(([z, name]) => (
              <div className="pro-wheel-col" key={z}>
                <GradeWheel name={name} hue={recipe.grade[z][0]} sat={recipe.grade[z][1]}
                  onDrag={(h, s, preview) => patch(r => { r.grade[z] = [h, s, r.grade[z][2]] }, `${name} tint`, preview)}
                  onReset={() => {
                    patch(r => { r.grade[z] = [0, 0, r.grade[z][2]] }, `${name} tint reset`)
                    notify(`${name} tint reset`)
                  }} />
                <Slider compact label="Lum" ariaLabel={`${name} luminance`} value={recipe.grade[z][2]} min={-100} max={100} defaultValue={0} format={fmtSigned}
                  onPreview={v => patch(r => { r.grade[z] = [r.grade[z][0], r.grade[z][1], v] }, `${name} luminance`, true)}
                  onCommit={v => patch(r => { r.grade[z] = [r.grade[z][0], r.grade[z][1], v] }, `${name} luminance`)} />
              </div>
            ))}
          </div>
          <Note>Drag a wheel toward a hue to tint that tonal zone; double-click a wheel to reset it.</Note>
          <Slider label="Blending" value={recipe.grade.blend} min={0} max={100} defaultValue={50}
            onPreview={v => patch(r => { r.grade.blend = v }, 'Grading blending', true)}
            onCommit={v => patch(r => { r.grade.blend = v }, 'Grading blending')} />
          <Slider label="Balance" value={recipe.grade.balance} min={-100} max={100} defaultValue={0} format={fmtSigned}
            onPreview={v => patch(r => { r.grade.balance = v }, 'Grading balance', true)}
            onCommit={v => patch(r => { r.grade.balance = v }, 'Grading balance')} />
        </div>
      </div>
    )
  }

  // ----- curve tab -----

  function renderCurveTab() {
    const ch = curveCh
    return (
      <div className="pro-section">
        <SectionTitle aside={
            <Button size="sm" variant="ghost" onClick={() => {
            patch(r => { r.curve[ch] = [[0, 0], [1, 1]] }, `Tone curve ${CURVE_NAMES[ch]} reset`)
            notify(`${CURVE_NAMES[ch]} curve reset`)
          }}>Reset {CURVE_NAMES[ch]}</Button>
          }>Tone curve</SectionTitle>
        <SegmentedControl value={ch} aria-label="Curve channel"
          onValueChange={v => { if (v === 'rgb' || v === 'r' || v === 'g' || v === 'b') setCurveCh(v) }}>
          <SegmentedControlIndicator />
          <SegmentedControlItem value="rgb">RGB</SegmentedControlItem>
          <SegmentedControlItem value="r">Red</SegmentedControlItem>
          <SegmentedControlItem value="g">Green</SegmentedControlItem>
          <SegmentedControlItem value="b">Blue</SegmentedControlItem>
        </SegmentedControl>
        <CurveEditor recipe={recipe} channel={ch} histVersion={scopeV} getHist={getLumHist}
          onPreview={pts => patch(r => { r.curve[ch] = pts }, `Tone curve ${CURVE_NAMES[ch]}`, true)}
          onCommit={pts => patch(r => { r.curve[ch] = pts }, `Tone curve ${CURVE_NAMES[ch]}`)} />
        <Note>Click to add a point, drag to shape, double-click a point to remove it. The curve keeps the edit’s luminance histogram behind it.</Note>
        <Collapsible className="pro-fold">
          <CollapsibleTrigger className="pro-fold-trigger">
            <span>Parametric curve</span>
            <span className="pro-fold-meta">{PARAM_SLIDERS.some(([key]) => recipe[key] !== 0) || SPLIT_SLIDERS.some(([key, , , , def]) => recipe[key] !== def) ? 'custom' : ''}</span>
            <ChevronDown aria-hidden="true" />
          </CollapsibleTrigger>
          <CollapsiblePanel className="pro-fold-panel">
            {PARAM_SLIDERS.map(([key, label]) => (
              <Slider key={key} label={label} value={recipe[key]} min={-100} max={100} defaultValue={0} format={fmtSigned}
                onPreview={v => patch(r => { r[key] = v }, `Curve ${label.toLowerCase()}`, true)}
                onCommit={v => patch(r => { r[key] = v }, `Curve ${label.toLowerCase()}`)} />
            ))}
            {SPLIT_SLIDERS.map(([key, label, min, max, def]) => (
              <Slider key={key} label={label} value={recipe[key]} min={min} max={max} defaultValue={def}
                onPreview={v => patch(r => { r[key] = v }, `Curve ${label.toLowerCase()}`, true)}
                onCommit={v => patch(r => { r[key] = v }, `Curve ${label.toLowerCase()}`)} />
            ))}
          </CollapsiblePanel>
        </Collapsible>
      </div>
    )
  }

  // ----- history tab -----

  function renderHistoryTab() {
    return (
      <div className="pro-section pro-stack">
        <div className="pro-section">
          <SectionTitle aside={<span className="ui-count">{steps.length} {steps.length === 1 ? 'step' : 'steps'}</span>}>History</SectionTitle>
          <div className="pro-list pro-scroll" role="list" aria-label="Edit history">
            {steps.map((step, i) => ({ step, i })).reverse().map(({ step, i }) => (
              <div key={i} role="listitem">
                <button type="button" className="pro-list-row"
                  data-current={i === steps.length - 1 || undefined}
                  aria-current={i === steps.length - 1 ? 'step' : undefined}
                  disabled={i === steps.length - 1}
                  onClick={() => restoreStep(i)}>
                  <span className="pro-list-nm">{step.label}</span>
                  <span className="pro-list-idx">{i}</span>
                </button>
              </div>
            ))}
          </div>
          <Note>Pick an earlier step to bring that state back as a new step. Undo and Redo live in the top bar.</Note>
        </div>

        <div className="pro-section">
          <SectionTitle aside={<span className="ui-count">{snaps.length}</span>}>Snapshots</SectionTitle>
          <div className="ui-field-row">
            <Input className="ui-input" value={snapName} onValueChange={v => setSnapName(v)}
              placeholder="Name this state" maxLength={40} aria-label="Snapshot name"
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); takeSnapshot() } }} />
            <Button variant="primary" onClick={takeSnapshot}>Take</Button>
          </div>
          {snaps.length === 0
            ? <Note>No snapshots of this photo yet. A snapshot keeps the whole edit, masks included, so you can compare versions.</Note>
            : (
              <div className="pro-list pro-scroll" role="list" aria-label="Snapshots">
                {snaps.map((snap, i) => (
                  <div key={i} className="pro-row" role="listitem">
                    <button type="button" className="pro-row-main" onClick={() => restoreSnapshot(snap)} title="Restore this snapshot">
                      <span className="pro-row-ic"><RotateCcw aria-hidden="true" /></span>
                      <span className="pro-row-name">{snap.name}</span>
                    </button>
                    <IconButton aria-label={`Delete snapshot ${snap.name}`} title="Delete snapshot"
                      onClick={() => deleteSnapshot(i)}>
                      <Trash2 aria-hidden="true" />
                    </IconButton>
                  </div>
                ))}
              </div>
            )}
        </div>
      </div>
    )
  }

  return (
    <div className="pro-panel ui-panel">
      <div className="pro-tools" role="group" aria-label="Pro tools">
        {TOOLS.map(t => (
          <Toggle key={t.id} className="pro-tool" pressed={tool === t.id} aria-label={t.name} title={t.name}
            onPressedChange={pressed => { if (pressed) activateTool(t.id); else setTool('view') }}>
            <t.icon aria-hidden="true" /><span>{t.name}</span>
          </Toggle>
        ))}
      </div>

      {renderContext()}

      <section className="pro-scope" aria-label="Histogram">
        <canvas ref={histRef} className="pro-hist" role="img"
          aria-label={image.cpu ? 'Histogram of the source photo' : 'RGB and luminance histogram of the edit'} />
        <div className="pro-scope-foot">
          <span className="pro-clip" data-hot={clip.sh || undefined} title="More than 0.2% of pixels are clipped black">
            Shadows
            {clip.sh && <><TriangleAlert aria-hidden="true" /><span className="pro-sr"> (clipped)</span></>}
          </span>
          <span className="pro-scope-mid">{image.cpu ? 'Source histogram' : 'Histogram'}</span>
          <span className="pro-clip" data-hot={clip.hi || undefined} title="More than 0.2% of pixels are clipped white">
            Highlights
            {clip.hi && <><TriangleAlert aria-hidden="true" /><span className="pro-sr"> (clipped)</span></>}
          </span>
        </div>
      </section>

      <Tabs className="pro-tabs" value={tab} onValueChange={v => { if (v === 'masks' || v === 'colour' || v === 'curve' || v === 'history') setTab(v) }}>
        <TabsList aria-label="Pro panels">
          <TabsTab value="masks">Masks</TabsTab>
          <TabsTab value="colour">Color</TabsTab>
          <TabsTab value="curve">Curve</TabsTab>
          <TabsTab value="history">History</TabsTab>
        </TabsList>
        <TabsPanel value="masks">{renderMasksTab()}</TabsPanel>
        <TabsPanel value="colour">{renderColourTab()}</TabsPanel>
        <TabsPanel value="curve">{renderCurveTab()}</TabsPanel>
        <TabsPanel value="history">{renderHistoryTab()}</TabsPanel>
      </Tabs>
    </div>
  )
}
