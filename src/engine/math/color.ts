import type { effective } from '../model/looks'
import type { Recipe } from '../model/recipe'

export const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v
export const LUT_N = 1024
export const PIVOT = 0.21716
const FILM_W = 5
const W2 = FILM_W * FILM_W

export const toLin = (c: number) => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
export function oklab(r: number, g: number, b: number): [number, number, number] {
  const l = Math.cbrt(Math.max(0, 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b))
  const m = Math.cbrt(Math.max(0, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b))
  const s = Math.cbrt(Math.max(0, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b))
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ]
}

export function toSRGB(c: number) {
  c = clamp(c, 0, 1)
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
}

// Legacy index.html:2304-2316. OKLab -> linear sRGB.
export function unoklab(L: number, a: number, b: number): [number, number, number] {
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

/** OKLab triple to a CSS rgb() colour, matching the mask swatches. */
export function labCss(lab: readonly [number, number, number]): string {
  const c = unoklab(lab[0], lab[1], lab[2])
  return `rgb(${c.map(v => Math.round(toSRGB(v) * 255)).join(',')})`
}

/** OKLCH hue at fixed lightness and chroma to a CSS rgb() colour. */
export function hueCss(deg: number, L = 0.72, C = 0.13): string {
  const a = deg * Math.PI / 180
  return labCss([L, C * Math.cos(a), C * Math.sin(a)])
}
export const film = (s: number) => s * (1 + s / W2) / (1 + s)
export function invFilm(d: number) {
  const b = 1 - d
  return 0.5 * W2 * (-b + Math.sqrt(b * b + 4 * d / W2))
}

export function wbGain(t: number, ti: number) {
  const g = [Math.pow(2, 0.5 * t), Math.pow(2, -0.5 * ti), Math.pow(2, -0.7 * t)]
  const n = g[0] * 0.2126 + g[1] * 0.7152 + g[2] * 0.0722
  return [g[0] / n, g[1] / n, g[2] / n]
}

// Monotone cubic through sorted points (legacy index.html:2319).
export function splineEval(pts: readonly (readonly [number, number])[]): (x: number) => number {
  const n = pts.length
  if (n === 1) return () => pts[0][1]
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
  const d: number[] = [], m = new Array<number>(n)
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]))
  m[0] = d[0]
  m[n - 1] = d[n - 2]
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0
      continue
    }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b
    if (s > 9) {
      const t = 3 / Math.sqrt(s)
      m[i] = t * a * d[i]
      m[i + 1] = t * b * d[i]
    }
  }
  return x => {
    if (x <= xs[0]) return ys[0]
    if (x >= xs[n - 1]) return ys[n - 1]
    let i = 0
    while (x > xs[i + 1]) i++
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i]
      + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
  }
}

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

// Legacy buildLut (index.html:2461). Row 0: user curves; row 1: look curves.
// The returned buffer is borrowed until the next build on this session.
export class ToneLut {
  private readonly data = new Float32Array(LUT_N * 2 * 4)
  private key = ''

  build(p: ReturnType<typeof effective>, p50?: number) {
    const dk = p50 == null ? 1 : clamp((p50 - 0.06) / 0.22, 0.2, 1)
    const key = JSON.stringify([p.curve, p.whites, p.blacks, p.look, dk,
      p.pcHi, p.pcLi, p.pcDa, p.pcSh, p.pcS1, p.pcS2, p.pcS3])
    if (key === this.key) return this.data

    const pc = paramCurve(p)
    const fm = splineEval(p.curve.rgb)
    const fc = [p.curve.r, p.curve.g, p.curve.b].map(splineEval)
    const wh = p.whites / 100, bl = p.blacks / 100, L = p._look
    const one = [[0, 0], [1, 1]] as const
    const lm = splineEval(L.cm ?? one), lm0 = Math.max(0, lm(0))
    const lc = [L.cr, L.cg, L.cb].map(curve => splineEval(curve ?? one))
    for (let i = 0; i < LUT_N; i++) {
      const x = i / (LUT_N - 1)
      let y = x + 0.25 * wh * x * x + 0.25 * bl * (1 - x) * (1 - x)
      y = fm(clamp(pc(clamp(y, 0, 1)), 0, 1))
      const ly = lm(x) - lm0 * (1 - dk) * (1 - x) * (1 - x)
      for (let c = 0; c < 3; c++) {
        this.data[i * 4 + c] = clamp(fc[c](clamp(y, 0, 1)), 0, 1)
        this.data[(LUT_N + i) * 4 + c] = clamp(lc[c](clamp(ly, 0, 1)), 0, 1)
      }
      this.data[i * 4 + 3] = this.data[(LUT_N + i) * 4 + 3] = 1
    }
    this.key = key
    return this.data
  }
}
