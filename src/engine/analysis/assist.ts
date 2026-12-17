import { clamp, oklab, toLin } from '../math/color'
import type { Curve, Grade, GradeZone, HslBand, Recipe } from '../model/recipe'
import { proxyPlanes, type PixelGrid } from './mask-grid'
import { boxBlur } from './transmission'

const HSL_HUES = [28, 58, 100, 142, 196, 256, 304, 340] as const
const PCT = [0.01, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99] as const

type Band = { hue: number; c: number } | null
type Stats = {
  pct: number[]
  zones: [number, number][]
  chroma: number
  bands: Band[]
  noise: number
  vig: number
}
type Transfer = Pick<Recipe,
  'curve' | 'grade' | 'saturation' | 'vibrance' | 'hsl' |
  'grain' | 'grainSize' | 'grainRough' | 'vignette' | 'look' | 'lookAmt'>

// Legacy index.html findHorizon (around line 2872): the tilt within ±12° at
// which horizontal edges line up best. Returns degrees to straighten by, or null.
export function autoLevel(grid: PixelGrid): number | null {
  const { L, w, h } = proxyPlanes(grid)
  const Ls = boxBlur(L, w, h, 1)
  const pts: number[] = []
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x
      const gy = Ls[i + w] - Ls[i - w], gx = Ls[i + 1] - Ls[i - 1]
      const mag = Math.abs(gy)
      if (mag > 0.035 && mag > Math.abs(gx) * 1.6) pts.push(x - w / 2, y - h / 2, mag)
    }
  }
  if (pts.length < 150) return null
  let best = -1, ba = 0, flat = 0
  const bins = new Float32Array(h * 2 + 8)
  for (let a = -12; a <= 12.001; a += 0.25) {
    const t = Math.tan(a * Math.PI / 180)
    bins.fill(0)
    for (let k = 0; k < pts.length; k += 3) {
      const r = pts[k + 1] - pts[k] * t + h
      bins[clamp(Math.round(r), 0, bins.length - 1)] += pts[k + 2]
    }
    let s = 0
    for (let i = 0; i < bins.length; i++) s += bins[i] * bins[i]
    if (s > best) { best = s; ba = a }
    if (Math.abs(a) < 0.01) flat = s
  }
  if (best < flat * 1.04 && Math.abs(ba) > 0.01) return 0 // no clear winner: leave it level
  return ba
}

// Legacy index.html bandWeights (around line 5776): same table and blend as the shader's colour mixer.
function bandWeights(hd: number): number[] {
  const w = new Array<number>(8).fill(0)
  for (let i = 0; i < 8; i++) {
    const dd = ((hd - HSL_HUES[i] + 540) % 360) - 180
    const span = dd >= 0
      ? (HSL_HUES[(i + 1) % 8] - HSL_HUES[i] + 360) % 360
      : (HSL_HUES[i] - HSL_HUES[(i + 7) % 8] + 360) % 360
    const t = clamp(1 - Math.abs(dd) / span, 0, 1)
    w[i] = t * t * (3 - 2 * t)
  }
  return w
}

// Legacy index.html zoneStats (around line 6232).
function zoneStats({ px, w, h }: PixelGrid): Stats {
  const n = w * h
  const Ls = new Float32Array(n), As = new Float32Array(n), Bs = new Float32Array(n), Ys = new Float32Array(n)
  let C = 0
  for (let i = 0; i < n; i++) {
    const r = toLin(px[i * 4] / 255), g = toLin(px[i * 4 + 1] / 255), b = toLin(px[i * 4 + 2] / 255)
    const o = oklab(r, g, b)
    Ls[i] = o[0]; As[i] = o[1]; Bs[i] = o[2]
    C += Math.hypot(o[1], o[2])
    Ys[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255
  }
  const ys = Float32Array.from(Ys).sort(), pc = (q: number) => ys[Math.min(n - 1, Math.floor(q * n))]
  const ls = Float32Array.from(Ls).sort(), t1 = ls[Math.floor(n / 3)], t2 = ls[Math.floor(2 * n / 3)]
  const z = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  for (let i = 0; i < n; i++) {
    const k = Ls[i] < t1 ? 0 : Ls[i] < t2 ? 1 : 2
    z[k][0] += As[i]; z[k][1] += Bs[i]; z[k][2]++
  }
  const zones = z.map(v => [v[0] / Math.max(1, v[2]), v[1] / Math.max(1, v[2])] as [number, number])
  // hue bands: mean hue and chroma of the clearly coloured pixels in each band
  const bands = HSL_HUES.map(() => ({ x: 0, y: 0, c: 0, n: 0 }))
  for (let i = 0; i < n; i++) {
    const c = Math.hypot(As[i], Bs[i])
    if (c < 0.035) continue
    const hd = (Math.atan2(Bs[i], As[i]) * 180 / Math.PI + 360) % 360
    const wts = bandWeights(hd)
    let bi = 0
    for (let k = 1; k < 8; k++) if (wts[k] > wts[bi]) bi = k
    const b = bands[bi]
    b.x += As[i] / c; b.y += Bs[i] / c; b.c += c; b.n++
  }
  // noise: residual against a 3x3 mean on flat areas
  let ns = 0, nn = 0
  for (let y = 1; y < h - 1; y += 2) {
    for (let x = 1; x < w - 1; x += 2) {
      const i = y * w + x
      let m = 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) m += Ys[i + dy * w + dx]
      m /= 9
      const gx = Math.abs(Ys[i + 1] - Ys[i - 1]) + Math.abs(Ys[i + w] - Ys[i - w])
      if (gx < 0.05) { ns += Math.abs(Ys[i] - m); nn++ }
    }
  }
  // vignette: corners against the centre
  let cc = 0, cn = 0, ce = 0, cen = 0
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const dx = (x / w - 0.5) * 2, dy = (y / h - 0.5) * 2, r = Math.hypot(dx, dy)
      const v = Ys[y * w + x]
      if (r > 1.15) { cc += v; cn++ } else if (r < 0.5) { ce += v; cen++ }
    }
  }
  return {
    pct: PCT.map(pc),
    zones,
    chroma: C / n,
    bands: bands.map(b => b.n > n * 0.015
      ? { hue: (Math.atan2(b.y, b.x) * 180 / Math.PI + 360) % 360, c: b.c / b.n }
      : null),
    noise: nn ? ns / nn : 0,
    vig: cn && cen ? (cc / cn) / Math.max(0.02, ce / cen) : 1,
  }
}

// Legacy index.html lookTransfer (around line 6251): turn the difference
// between two photos' statistics into a recipe (develop keys only).
function lookTransfer(ref: Stats, tgt: Stats): Transfer {
  const k = 0.85, rp = ref.pct, tp = tgt.pct
  // tone: map the photo's luminance percentiles onto the reference's
  const pts: [number, number][] = [[0, clamp((rp[0] - tp[0]) * k, 0, 0.22)]]
  for (const j of [2, 3, 4]) {
    const x = clamp(tp[j], 0.06, 0.94), y = clamp(x + (rp[j] - tp[j]) * k, 0.03, 0.97)
    if (x - pts[pts.length - 1][0] > 0.08) pts.push([+x.toFixed(3), +y.toFixed(3)])
  }
  pts.push([1, clamp(1 - (tp[6] - rp[6]) * k, 0.78, 1)])
  for (let i = 1; i < pts.length; i++) pts[i][1] = Math.max(pts[i][1], pts[i - 1][1] + 0.02)
  const rgb: Curve = pts.map((p): [number, number] => [+p[0].toFixed(3), +clamp(p[1], 0, 1).toFixed(3)])
  const identity = (): Curve => [[0, 0], [1, 1]]
  // colour: per-zone shift in OKLab a/b becomes the three grading wheels
  const z = ['sh', 'mid', 'hi'] as const
  const grade: Grade = { sh: [0, 0, 0], mid: [0, 0, 0], hi: [0, 0, 0], blend: 55, balance: 0 }
  z.forEach((zz, i) => {
    const da = ref.zones[i][0] - tgt.zones[i][0], db = ref.zones[i][1] - tgt.zones[i][1], m = Math.hypot(da, db)
    if (m < 0.002) return
    grade[zz] = [
      Math.round((Math.atan2(db, da) * 180 / Math.PI + 360) % 360),
      Math.round(clamp(m / 0.085 * 100 * 1.25, 0, 60)),
      0,
    ]
  })
  // saturation, and full mono when the reference has no colour at all
  const ratio = ref.chroma / Math.max(0.004, tgt.chroma)
  const saturation = ref.chroma < 0.012 ? -100 : Math.round(clamp((ratio - 1) * 70, -80, 45))
  const vibrance = 0
  // colour mixer: where both photos have a band, bend its hue and saturation towards the reference
  const hsl: HslBand[] = HSL_HUES.map((_, i): HslBand => {
    const a = ref.bands[i], b = tgt.bands[i]
    if (!a || !b || saturation === -100) return [0, 0, 0]
    const dh = ((a.hue - b.hue + 540) % 360) - 180
    return [
      Math.round(clamp(dh / 36 * 100 * 0.6, -45, 45)),
      Math.round(clamp((a.c / b.c / Math.max(0.3, ratio) - 1) * 50, -50, 40)),
      0,
    ]
  })
  const grain = Math.round(clamp((ref.noise - tgt.noise - 0.004) / 0.018 * 55, 0, 60))
  const vignette = Math.round(clamp((ref.vig - tgt.vig) * 140, -45, 10))
  return {
    curve: { rgb, r: identity(), g: identity(), b: identity() },
    grade,
    saturation,
    vibrance,
    hsl,
    grain,
    grainSize: 30,
    grainRough: 50,
    vignette,
    look: 'none',
    lookAmt: 100,
  }
}

// Deep-copy the recipe, keeping mask rasters by reference (same contract as replay's cloneRecipe).
function cloneRecipe(p: Recipe): Recipe {
  const rasters = p.masks.map(m => m.raster)
  const bases = p.masks.map(m => m.base)
  const c = JSON.parse(JSON.stringify(p, (key, value) => key === 'raster' || key === 'base' ? undefined : value)) as Recipe
  c.masks.forEach((m, i) => {
    if (rasters[i]) m.raster = rasters[i]
    if (bases[i]) m.base = bases[i]
  })
  return c
}

const normalizeZone = (z: GradeZone): GradeZone => [
  ((z[0] % 360) + 360) % 360,
  clamp(z[1], 0, 100),
  clamp(z[2], -100, 100),
]

// Measure the reference's look against the target photo and merge the legacy
// transfer into the current recipe's develop keys (matching applyReference's
// sanitized merge). Geometry, masks, spots, frame, text and untouched sliders stay.
export function matchVibe(reference: PixelGrid, target: PixelGrid, current: Recipe): Recipe {
  const d = lookTransfer(zoneStats(reference), zoneStats(target))
  const next = cloneRecipe(current)
  next.curve = d.curve
  next.grade = {
    sh: normalizeZone(d.grade.sh),
    mid: normalizeZone(d.grade.mid),
    hi: normalizeZone(d.grade.hi),
    blend: clamp(d.grade.blend, 0, 100),
    balance: clamp(d.grade.balance, -100, 100),
  }
  next.saturation = d.saturation
  next.vibrance = d.vibrance
  next.hsl = d.hsl.map((b): HslBand => [b[0], b[1], b[2]])
  next.grain = d.grain
  next.grainSize = d.grainSize
  next.grainRough = d.grainRough
  next.vignette = d.vignette
  next.look = d.look
  next.lookAmt = d.lookAmt
  return next
}

// Legacy index.html focusSharp scoring (around line 8288): Laplacian variance
// per 8x8 block, averaged over the sharpest eighth of blocks, scaled by 1e4.
export function focusScore({ px, w, h }: PixelGrid): number {
  const Y = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    Y[i] = (px[i * 4] * 0.2126 + px[i * 4 + 1] * 0.7152 + px[i * 4 + 2] * 0.0722) / 255
  }
  const B = 8, bw = Math.floor(w / B), bh = Math.floor(h / B)
  const blocks: { v: number; bx: number; by: number }[] = []
  for (let by = 0; by < B; by++) {
    for (let bx = 0; bx < B; bx++) {
      let s = 0, s2 = 0, n = 0
      for (let y = Math.max(1, by * bh); y < Math.min(h - 1, (by + 1) * bh); y++) {
        for (let xx = Math.max(1, bx * bw); xx < Math.min(w - 1, (bx + 1) * bw); xx++) {
          const i = y * w + xx, l = 4 * Y[i] - Y[i - 1] - Y[i + 1] - Y[i - w] - Y[i + w]
          s += l; s2 += l * l; n++
        }
      }
      blocks.push({ v: n ? s2 / n - (s / n) * (s / n) : 0, bx, by })
    }
  }
  blocks.sort((a, b) => b.v - a.v)
  const top = blocks.slice(0, B * B / 8)
  return top.reduce((a, b) => a + b.v, 0) / top.length * 1e4
}
