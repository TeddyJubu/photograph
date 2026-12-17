// Ported from legacy index.html: computeStats (2584-2609), autoParams (2611-2647),
// sceneGuess (7794-7797), subjectLift (7811-7815), fixRecipe (7823-7852) and
// ruleVersions (7890-7898). No app globals; all inputs are passed explicitly.
import { clamp, film, invFilm, oklab, toLin, toSRGB } from '../math/color'
import { lookById, lookIds } from '../model/looks'
import { newMask, rangeOf, type Mask, type Recipe, type Sliders } from '../model/recipe'
import { cloneRecipe, rawOf } from '../replay'
import { skyMask, subjectMask } from './detectors'
import { proxyPlanes, type PixelGrid } from './mask-grid'

export type ImageStats = {
  p01: number
  p10: number
  p50: number
  p90: number
  p99: number
  mean: [number, number, number]
  chroma: number
  neutral: [number, number, number] | null
  neutralFrac: number
  neutralSky: number
  fracClip: number
  pCap: number
  air: [number, number, number]
  fracLo: number
  fracHi: number
  darkLow: number
  hist: Uint32Array
}

export type AutoParams = {
  exposure: number
  whites: number
  blacks: number
  highlights: number
  shadows: number
  contrast: number
  vibrance: number
  dehaze: number
  temp: number
  tint: number
  clarity: number
  texture: number
}

export type SceneGuess = { backlit: boolean; night: boolean; hazy: boolean }
export type SubjectLift = { exposure: number; shadows?: number; contrast: number; clarity?: number }
export type FixRecipeResult = { p: Recipe; caption: string; maskIx: number }
export type RuleVersion = { name: string; note: string; p: Recipe }

// Image statistics on the small sRGB proxy (legacy index.html:2584-2609).
export function computeStats(px: Uint8Array | Uint8ClampedArray, w: number, h: number): ImageStats {
  const n = w * h, hist = new Uint32Array(256)
  let sr = 0, sg = 0, sb = 0, sc = 0, nr = 0, ng = 0, nb = 0, nn = 0, nsky = 0, clip = 0
  const dark = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2]
    const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)
    hist[y]++
    dark[i] = Math.min(r, g, b)
    const lr = toLin(r / 255), lg = toLin(g / 255), lb = toLin(b / 255)
    sr += lr; sg += lg; sb += lb
    const lab = oklab(lr, lg, lb), C = Math.hypot(lab[1], lab[2])
    sc += C
    // white balance evidence: only nearly grey pixels, mid tones, and never skin
    if (C < 0.042 && y > 45 && y < 236) {
      let hd = Math.atan2(lab[2], lab[1]) * 180 / Math.PI
      if (hd < 0) hd += 360
      const skin = C > 0.016 && hd > 18 && hd < 88
      if (!skin) {
        const weight = 1 - C / 0.042
        nr += invFilm(lr) * weight; ng += invFilm(lg) * weight; nb += invFilm(lb) * weight; nn += weight
        if (i < n / 2 && lb > lr * 1.06) nsky += weight
      }
    }
    if (y >= 250) clip++
  }
  const pct = (p: number) => {
    let acc = 0
    const t = n * p
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= t) return i / 255 }
    return 1
  }
  // airlight: mean colour of the haziest 0.5% (highest dark channel)
  const dh = new Uint32Array(256)
  for (let i = 0; i < n; i++) dh[dark[i]]++
  let thr = 255, acc = 0
  for (; thr > 0; thr--) { acc += dh[thr]; if (acc > n * 0.005) break }
  let ar = 0, ag = 0, ab = 0, an = 0
  for (let i = 0; i < n; i++) {
    if (dark[i] >= thr) {
      ar += toLin(px[i * 4] / 255)
      ag += toLin(px[i * 4 + 1] / 255)
      ab += toLin(px[i * 4 + 2] / 255)
      an++
    }
  }
  const air: [number, number, number] = an
    ? [clamp(ar / an, 0.35, 1), clamp(ag / an, 0.35, 1), clamp(ab / an, 0.35, 1)]
    : [0.9, 0.9, 0.9]
  let lo = 0, hi = 0
  for (let i = 0; i < 40; i++) lo += hist[i]
  for (let i = 216; i < 256; i++) hi += hist[i]
  let dmed = 0
  acc = 0
  for (let i = 0; i < 256; i++) {
    acc += dh[i]
    if (acc >= n * 0.3) { dmed = i / 255; break }
  }
  return {
    p01: pct(0.01), p10: pct(0.1), p50: pct(0.5), p90: pct(0.9), p99: pct(0.99),
    mean: [sr / n, sg / n, sb / n], chroma: sc / n,
    neutral: nn > n * 0.035 ? [nr / nn, ng / nn, nb / nn] : null,
    neutralFrac: nn / n, neutralSky: nn ? nsky / nn : 0,
    fracClip: clip / n,
    pCap: clip / n < 0.02 ? pct(Math.max(0.9, 0.985 - clip / n)) : pct(0.99),
    air, fracLo: lo / n, fracHi: hi / n, darkLow: dmed, hist,
  }
}

// Auto: a tone and colour starting point from the statistics alone (legacy index.html:2611-2647).
export function autoParams(st: ImageStats): AutoParams {
  const o = {} as AutoParams
  const sh = (v: number, e: number) => toSRGB(film(invFilm(toLin(v)) * Math.pow(2, e)))
  // exposure: put the middle near 47%, but never push the brightest 1% past about 93%
  // a veiled (hazy) frame is bright because of the veil: exposure should barely drop
  const hazy = (st.p90 - st.p10) < 0.42 && st.darkLow > 0.24
  let ev = clamp(Math.log2(toLin(0.47) / Math.max(1e-3, toLin(st.p50))) * 0.6, hazy ? -0.2 : -1.5, 1.5)
  // the cap ignores a small clipped specular: under 2% of the frame it uses the brightest tone below it
  const cap = st.pCap != null ? st.pCap : st.p99
  for (let k = 0; k < 24 && ev > 0 && sh(cap, ev) > 0.93; k++) ev -= 0.05
  // a bright frame whose highlights hold is high key by choice
  if (ev < 0 && !hazy) {
    let need = 0
    for (let k = 0; k < 30 && sh(cap, need) > 0.95; k++) need -= 0.05
    ev = Math.max(ev, need - 0.15)
  }
  ev = Math.round(ev * 20) / 20
  o.exposure = ev
  const p99 = sh(st.p99, ev), p01 = sh(st.p01, ev), p10 = sh(st.p10, ev), p90 = sh(st.p90, ev)
  const lowKeyLift = Math.max(0, Math.log2(toLin(0.47) / Math.max(1e-3, toLin(st.p50))) * 0.6 - ev)
  o.whites = Math.round(clamp((0.955 - p99) / 0.25 * 70, -30, 40))
  o.blacks = Math.round(clamp(-(p01 - 0.025) / 0.25 * 80, hazy ? -18 : -30, 20))
  o.highlights = Math.round(-clamp((p99 - 0.88) * 300 + st.fracHi * 160 + Math.max(0, ev) * 18, 0, 70))
  o.shadows = Math.round(clamp(st.fracLo * 80 + (0.2 - p10) * 110 + lowKeyLift * 40, 0, 65))
  o.contrast = Math.round(clamp((0.56 - (p90 - p10)) * 80, -5, 28))
  o.vibrance = Math.round(clamp((0.075 - st.chroma) * 400, 0, 24))
  // dehaze only for a frame that is really flat and veiled: a lifted dark channel and a narrow tonal range
  const flat = (st.p90 - st.p10) < 0.42 && st.darkLow > 0.24
  o.dehaze = flat ? Math.round(clamp((st.darkLow - 0.22) * 150, 0, 30)) : 0
  o.temp = 0; o.tint = 0
  if (st.neutral) {
    const [R, G, B] = st.neutral
    const t = (Math.log2(B) - Math.log2(R)) / 1.2
    const ti = 2 * (Math.log2(G) - Math.log2(R) - 0.5 * t)
    const conf = clamp((st.neutralFrac - 0.035) / 0.12, 0.3, 1) * 0.85
    let T = t * 100 * conf, Ti = ti * 100 * conf
    if (Math.hypot(T, Ti) < 2.5) T = Ti = 0
    if (st.neutralSky > 0.5 || (hazy && T > 0)) T = Ti = 0
    o.temp = Math.round(clamp(T, -40, 40))
    o.tint = Math.round(clamp(Ti, -25, 25))
  }
  o.clarity = 6; o.texture = 4
  return o
}

// What the rule-based engine thinks this picture is, from its statistics (legacy index.html:7794-7797).
export function sceneGuess(st: ImageStats): SceneGuess {
  const backlit = (st.p99 > 0.85 && st.p50 < 0.3 && st.p10 < 0.1)
    || ((st.fracClip || 0) > 0.06 && st.p50 < 0.45 && st.p10 < 0.3)
  const night = st.p50 < 0.13 && st.p90 < 0.5
  const hazy = st.p99 - st.p01 < 0.6
  return { backlit, night, hazy }
}

// The subject is lifted toward a mid-tone (legacy index.html:7811-7815).
export function subjectLift(r: { ym?: number }, sc: { backlit: boolean }): SubjectLift {
  const ym = clamp(r.ym || 0.4, 0.02, 0.95), tgt = sc.backlit ? 0.52 : 0.5
  const ev = clamp(Math.log2(toLin(tgt) / toLin(ym)), sc.backlit ? 0.6 : 0.15, sc.backlit ? 1.5 : 0.6)
  return sc.backlit
    ? { exposure: Math.round(ev * 20) / 20, shadows: 22, contrast: 8 }
    : { exposure: Math.round(ev * 20) / 20, contrast: 6, clarity: 6 }
}

// The rule engine's finished edit for this photo (legacy index.html:7823-7852).
export function fixRecipe(grid: PixelGrid, current: Recipe): FixRecipeResult {
  const st = computeStats(grid.px, grid.w, grid.h)
  const sc = sceneGuess(st), t = autoParams(st), p = rawOf(current)
  p.exposure = t.exposure; p.whites = t.whites; p.blacks = t.blacks
  p.contrast = t.contrast; p.vibrance = t.vibrance; p.clarity = t.clarity
  p.texture = t.texture; p.dehaze = t.dehaze
  p.temp = clamp(t.temp || 0, -30, 30)
  p.tint = clamp(t.tint || 0, -12, 12)
  p.highlights = Math.min(t.highlights || 0, st.p99 > 0.92 ? -45 : -15)
  p.shadows = Math.max(t.shadows || 0, sc.backlit ? 45 : st.p10 < 0.08 ? 25 : 10)
  p.vignette = -10
  p.masks = []
  let sky: Mask | null = null, subj: Mask | null = null
  const planes = proxyPlanes(grid)
  // what the masks would hold: a sky has to look like sky (not warmer than it is blue)
  const meanIn = (ras: Uint8Array | undefined): [number, number, number] | null => {
    if (!ras) return null
    let r = 0, g = 0, b = 0, n = 0
    const R = Math.sqrt(ras.length) | 0
    for (let y = 0; y < R; y += 2) {
      for (let x = 0; x < R; x += 2) {
        const weight = ras[y * R + x] / 255
        if (weight < 0.5) continue
        const i = (Math.floor(y / R * grid.h) * grid.w + Math.floor(x / R * grid.w)) * 4
        r += grid.px[i] * weight; g += grid.px[i + 1] * weight; b += grid.px[i + 2] * weight; n += weight
      }
    }
    return n ? [r / n, g / n, b / n] : null
  }
  {
    const r = skyMask(planes)
    const m = r.cover > 0.1 && r.cover < 0.72 ? meanIn(r.raster) : null
    if (m && m[0] <= m[2] * 1.04) {
      sky = newMask('sky', { raster: r.raster })
      Object.assign(sky.adj, { exposure: -0.3, dehaze: 15, saturation: 8 })
      p.masks.push(sky)
    }
  }
  if (sc.backlit || !sky) {
    const r = subjectMask(planes)
    if (r.cover > 0.06 && r.cover < 0.6) {
      subj = newMask('subject', { raster: r.raster })
      Object.assign(subj.adj, subjectLift(r, sc))
      p.masks.push(subj)
    }
  }
  // the look follows the subject: portrait for people, green-friendly for foliage, rich for sky and city
  let gr = 0, nn = 0
  for (let i = 0; i < grid.px.length; i += 64) {
    const R = grid.px[i], G = grid.px[i + 1], B = grid.px[i + 2]
    nn++
    if (G > R * 1.08 && G > B * 1.05 && G > 40) gr++
  }
  const green = nn ? gr / nn : 0
  const look = sc.night ? 'lamplight' : sc.backlit || (subj && !sky) ? 'pacific' : green > 0.25 ? 'verde' : sky ? 'saturday' : 'pacific'
  // a rich slide on a blue sky is dense already: keep the blacks and the warming in check
  if (look === 'saturday') {
    p.blacks = Math.max(p.blacks, -12)
    p.whites = Math.min(p.whites, 20)
    if (sky) sky.adj.exposure = -0.15
  }
  if (sky && p.temp > 0) p.temp = Math.round(p.temp / 2)
  p.look = look; p.lookAmt = 70
  if (sc.night) { p.nr = 35; p.nrColor = 50 }
  const words: string[] = []
  if (subj && subj.adj.exposure > 0) words.push(sc.backlit ? 'Subject lifted out of the shadow' : 'Brighter subject')
  else if (p.exposure > 0.12) words.push('Brighter')
  else if (p.exposure < -0.12) words.push('Richer, darker')
  if (p.shadows >= 25 && !sc.backlit) words.push('shadows opened')
  else if (p.highlights <= -40 && !sky) words.push('highlights held')
  if (sky) words.push('sky held back')
  if (p.temp > 4) words.push('warmer light')
  else if (p.temp < -4) words.push('cooler light')
  if (!words.length) words.push('Balanced light and colour')
  const L = lookById(look)
  words[0] = words[0][0].toUpperCase() + words[0].slice(1)
  return {
    p,
    caption: words.join(', ') + '. ' + L.name + ' at 70%.',
    maskIx: subj ? p.masks.indexOf(subj) : sky ? 0 : -1,
  }
}

type DevelopDelta = Partial<Sliders> & {
  look?: string
  curve?: Partial<Record<'rgb' | 'r' | 'g' | 'b', [number, number][]>>
  grade?: Partial<Recipe['grade']>
}

function sanitizeCurve(c: readonly (readonly number[])[], def: Recipe['curve']['rgb']): Recipe['curve']['rgb'] {
  if (!Array.isArray(c) || c.length < 2 || c.length > 12) return def
  const num = (v: unknown, lo: number, hi: number, fallback: number) => {
    const n = Number(v)
    return Number.isFinite(n) ? clamp(n, lo, hi) : fallback
  }
  const o: [number, number][] = []
  for (const p of c) {
    if (!Array.isArray(p)) return def
    o.push([num(p[0], 0, 1, 0), num(p[1], 0, 1, 0)])
  }
  o.sort((a, b) => a[0] - b[0])
  for (let i = 1; i < o.length; i++) if (o[i][0] - o[i - 1][0] < 0.004) o[i][0] = Math.min(1, o[i - 1][0] + 0.004)
  return o
}

// Legacy withDevelop + the relevant sanitizeRecipe fields: replace develop settings, keep framing/masks/spots.
function applyVersionDelta(base: Recipe, d: DevelopDelta): Recipe {
  const rec = base as unknown as Record<string, unknown>
  const num = (v: unknown, lo: number, hi: number, fallback: number) => {
    const n = Number(v)
    return Number.isFinite(n) ? clamp(n, lo, hi) : fallback
  }
  for (const key of Object.keys(d) as (keyof DevelopDelta)[]) {
    if (key === 'curve' || key === 'grade' || key === 'look') continue
    const value = d[key]
    if (typeof value !== 'number' || typeof rec[key] !== 'number') continue
    const range = rangeOf(key as keyof Sliders)
    rec[key] = num(value, range[0], range[1], rec[key] as number)
  }
  if (typeof d.look === 'string' && lookIds.includes(d.look)) base.look = d.look
  if (d.curve && typeof d.curve === 'object') {
    for (const ch of ['rgb', 'r', 'g', 'b'] as const) {
      if (d.curve[ch]) base.curve[ch] = sanitizeCurve(d.curve[ch], base.curve[ch])
    }
  }
  if (d.grade && typeof d.grade === 'object') {
    for (const z of ['sh', 'mid', 'hi'] as const) {
      const zone = d.grade[z]
      if (Array.isArray(zone)) {
        base.grade[z] = [
          ((num(zone[0], -3600, 3600, 0) % 360) + 360) % 360,
          num(zone[1], 0, 100, 0),
          num(zone[2], -100, 100, 0),
        ]
      }
    }
    if ('blend' in d.grade) base.grade.blend = num(d.grade.blend, 0, 100, 50)
    if ('balance' in d.grade) base.grade.balance = num(d.grade.balance, -100, 100, 0)
  }
  return base
}

// Legacy ruleVersions (index.html:7890-7898), applied like threeVersions/withDevelop.
export function ruleVersions(grid: PixelGrid, current: Recipe): RuleVersion[] {
  const st = computeStats(grid.px, grid.w, grid.h)
  const t = autoParams(st), sc = sceneGuess(st)
  const hs = {
    highlights: Math.min(t.highlights || 0, st.p99 > 0.92 ? -50 : -15),
    shadows: Math.max(t.shadows || 0, sc.backlit ? 55 : 14),
  }
  const b: DevelopDelta = { ...t, ...hs }
  const deltas: { name: string; note: string; d: DevelopDelta }[] = [
    {
      name: 'Natural',
      note: 'Balanced exposure and true colour, nothing added.',
      d: { ...b, vignette: -8 },
    },
    {
      name: 'Warm light',
      note: 'Golden highlights, soft blacks, a little grain.',
      d: {
        ...b,
        look: 'apricot', lookAmt: 70, temp: (b.temp || 0) + 6, vignette: -20, grain: 16,
        curve: { rgb: [[0, 0.04], [0.3, 0.3], [0.75, 0.78], [1, 0.97]] },
        grade: { sh: [240, 10, 0], mid: [0, 0, 0], hi: [62, 16, 0], blend: 55, balance: 0 },
      },
    },
    {
      name: 'Moody',
      note: 'Darker, cooler, deeper contrast and a heavy vignette.',
      d: {
        ...b,
        exposure: (b.exposure || 0) - 0.4, contrast: (b.contrast || 0) + 22,
        look: 'nordlys', lookAmt: 60, temp: (b.temp || 0) - 14, saturation: -12,
        clarity: 18, vignette: -34,
        grade: { sh: [212, 22, 0], mid: [0, 0, 0], hi: [48, 10, 0], blend: 50, balance: -10 },
      },
    },
  ]
  return deltas.map(({ name, note, d }) => {
    const base = rawOf(current)
    base.masks = cloneRecipe(current).masks
    return { name, note, p: applyVersionDelta(base, d) }
  })
}
