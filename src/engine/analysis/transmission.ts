import { clamp, toLin } from '../math/color'

// Ported from legacy index.html boxBlur (around line 2649).
export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    let s = 0
    const o = y * w
    for (let x = -r; x <= r; x++) s += src[o + clamp(x, 0, w - 1)]
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s / (2 * r + 1)
      s += src[o + clamp(x + r + 1, 0, w - 1)] - src[o + clamp(x - r, 0, w - 1)]
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0
    for (let y = -r; y <= r; y++) s += tmp[clamp(y, 0, h - 1) * w + x]
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / (2 * r + 1)
      s += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x]
    }
  }
  return out
}

// Guided filter (He et al.), ported from legacy index.html (around line 2656).
export function guided(I: Float32Array, p: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = w * h, Ip = new Float32Array(n), II = new Float32Array(n)
  for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i] }
  const mI = boxBlur(I, w, h, r), mp = boxBlur(p, w, h, r), mIp = boxBlur(Ip, w, h, r), mII = boxBlur(II, w, h, r)
  const a = new Float32Array(n), b = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const v = mII[i] - mI[i] * mI[i]
    a[i] = (mIp[i] - mI[i] * mp[i]) / (v + eps)
    b[i] = mp[i] - a[i] * mI[i]
  }
  const ma = boxBlur(a, w, h, r), mb = boxBlur(b, w, h, r), q = new Float32Array(n)
  for (let i = 0; i < n; i++) q[i] = clamp(ma[i] * I[i] + mb[i], 0, 1)
  return q
}

// Dehaze transmission map on already-downscaled sRGB RGBA8 pixels. Ported from
// legacy ensureTrans (index.html around line 3158) without sizing, GPU or caching.
export function transmission(px: Uint8Array, w: number, h: number, air: readonly number[]): Uint8Array {
  const n = w * h, A = air
  const dk = new Float32Array(n), Y = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const r = toLin(px[i * 4] / 255), g = toLin(px[i * 4 + 1] / 255), b = toLin(px[i * 4 + 2] / 255)
    dk[i] = Math.min(r / A[0], g / A[1], b / A[2])
    Y[i] = Math.sqrt(0.2126 * r + 0.7152 * g + 0.0722 * b)
  }
  const R = 4, mn = new Float32Array(n), m2 = new Float32Array(n)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 9
      for (let k = -R; k <= R; k++) v = Math.min(v, dk[y * w + clamp(x + k, 0, w - 1)])
      mn[y * w + x] = v
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 9
      for (let k = -R; k <= R; k++) v = Math.min(v, mn[clamp(y + k, 0, h - 1) * w + x])
      m2[y * w + x] = 1 - 0.92 * clamp(v, 0, 1)
    }
  }
  const t = guided(Y, m2, w, h, 10, 0.0015), out = new Uint8Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.round(clamp(t[i], 0.05, 1) * 255)
  return out
}
