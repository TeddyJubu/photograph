import type { Aspect, Geometry } from '../model/recipe'

export type Mat3 = [number, number, number, number, number, number, number, number, number]
export type Size = { readonly w: number; readonly h: number }
export type Vec2 = [number, number]

// Legacy index.html:2480-2491. Matrices are row-major 3x3; m3gl transposes for GLSL.
export const m3mul = (a: ArrayLike<number>, b: ArrayLike<number>): Mat3 => {
  const o: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]
    }
  }
  return o
}

export const m3inv = (m: ArrayLike<number>): Mat3 => {
  const a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8]
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  return [
    A / det, (c * h - b * i) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, (c * d - a * f) / det,
    C / det, (b * g - a * h) / det, (a * e - b * d) / det,
  ]
}

export const m3ap = (m: ArrayLike<number>, x: number, y: number): Vec2 => {
  const w = m[6] * x + m[7] * y + m[8]
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]
}

export const m3gl = (m: ArrayLike<number>): Float32Array =>
  new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]])

export const frameSize = (img: Size, geo: Geometry): Vec2 =>
  geo.rot % 2 ? [img.h, img.w] : [img.w, img.h]

// output uv (0..1, y down) -> source uv
export function geoMatrix(img: Size, geo: Geometry, full = false): Mat3 {
  const [fw, fh] = frameSize(img, geo), A = fw / fh, c = full ? [0, 0, 1, 1] : geo.crop
  const th = geo.angle * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th)
  const perspV = geo.perspV ?? 0, perspH = geo.perspH ?? 0
  let M: Mat3 = [c[2], 0, c[0], 0, c[3], c[1], 0, 0, 1]
  M = m3mul([A, 0, -A / 2, 0, 1, -0.5, 0, 0, 1], M)
  M = m3mul([cs, -sn, 0, sn, cs, 0, 0, 0, 1], M)
  M = m3mul([1, 0, 0, 0, 1, 0, perspH / 100 * 0.55 / A, perspV / 100 * 0.55, 1], M)
  M = m3mul([1 / A, 0, 0.5, 0, 1, 0.5, 0, 0, 1], M)
  if (geo.flipH) M = m3mul([-1, 0, 1, 0, 1, 0, 0, 0, 1], M)
  if (geo.flipV) M = m3mul([1, 0, 0, 0, -1, 1, 0, 0, 1], M)
  const R: Mat3[] = [
    [1, 0, 0, 0, 1, 0, 0, 0, 1],
    [0, 1, 0, -1, 0, 1, 0, 0, 1],
    [-1, 0, 1, 0, -1, 1, 0, 0, 1],
    [0, -1, 1, 1, 0, 0, 0, 0, 1],
  ]
  return m3mul(R[((geo.rot % 4) + 4) % 4], M)
}

export function outSize(img: Size, geo: Geometry, full = false): Vec2 {
  const [fw, fh] = frameSize(img, geo)
  const c = full ? [0, 0, 1, 1] : geo.crop
  return [Math.max(8, Math.round(fw * c[2])), Math.max(8, Math.round(fh * c[3]))]
}

export function cropInside(img: Size, geo: Geometry, crop: [number, number, number, number]): boolean {
  const g = Object.assign({}, geo, { crop })
  const M = geoMatrix(img, g), e = 1e-4
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const s = m3ap(M, x, y)
    if (s[0] < -e || s[0] > 1 + e || s[1] < -e || s[1] > 1 + e) return false
  }
  return true
}

// shrink a crop about its centre until it sits inside the picture
export function fitCrop(img: Size, geo: Geometry, base: [number, number, number, number]): [number, number, number, number] {
  if (cropInside(img, geo, base)) return base.slice() as [number, number, number, number]
  const cx = base[0] + base[2] / 2, cy = base[1] + base[3] / 2
  let lo = 0.02, hi = 1
  for (let i = 0; i < 22; i++) {
    const k = (lo + hi) / 2
    const c: [number, number, number, number] = [cx - base[2] * k / 2, cy - base[3] * k / 2, base[2] * k, base[3] * k]
    if (cropInside(img, geo, c)) lo = k
    else hi = k
  }
  return [cx - base[2] * lo / 2, cy - base[3] * lo / 2, base[2] * lo, base[3] * lo]
}

export const ASPECTS: readonly (readonly [Aspect, string])[] = [
  ['orig', 'Original'], ['free', 'Free'], ['1:1', '1:1'], ['4:5', '4:5'], ['5:4', '5:4'],
  ['3:2', '3:2'], ['2:3', '2:3'], ['16:9', '16:9'], ['9:16', '9:16'],
]

// desired crop width/height in pixels, or 0 for free
export function aspectValue(img: Size, geo: Geometry): number {
  const a = geo.aspect ?? 'orig'
  if (a === 'free') return 0
  const [fw, fh] = frameSize(img, geo)
  if (a === 'orig') return fw / fh
  const [x, y] = a.split(':').map(Number)
  return x / y
}
