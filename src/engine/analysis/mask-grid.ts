import { clamp, oklab, toLin } from '../math/color'
import { MASK_RES } from '../model/recipe'
import { boxBlur, guided } from './transmission'

export type PixelGrid = { px: Uint8Array; w: number; h: number }
export type ProxyPlanes = ReturnType<typeof proxyPlanes>

// Legacy proxyPlanes: the guide is encoded luminance, but OKLab uses linear RGB.
export function proxyPlanes({ px, w, h }: PixelGrid) {
  const n = w * h
  const Y = new Float32Array(n), L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2]
    const lab = oklab(toLin(r / 255), toLin(g / 255), toLin(b / 255))
    L[i] = lab[0]; A[i] = lab[1]; B[i] = lab[2]
    Y[i] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  }
  return { Y, L, A, B, w, h }
}

// Sample at pixel centers in uncropped source UV, even for non-square photos.
export function upsampleMask(q: Float32Array, w: number, h: number) {
  const out = new Uint8Array(MASK_RES * MASK_RES)
  for (let y = 0; y < MASK_RES; y++) {
    const fy = (y + 0.5) / MASK_RES * h - 0.5
    const y0 = clamp(Math.floor(fy), 0, h - 1), y1 = Math.min(h - 1, y0 + 1), ty = clamp(fy - y0, 0, 1)
    for (let x = 0; x < MASK_RES; x++) {
      const fx = (x + 0.5) / MASK_RES * w - 0.5
      const x0 = clamp(Math.floor(fx), 0, w - 1), x1 = Math.min(w - 1, x0 + 1), tx = clamp(fx - x0, 0, 1)
      const v = (q[y0 * w + x0] * (1 - tx) + q[y0 * w + x1] * tx) * (1 - ty)
        + (q[y1 * w + x0] * (1 - tx) + q[y1 * w + x1] * tx) * ty
      out[y * MASK_RES + x] = Math.round(clamp(v, 0, 1) * 255)
    }
  }
  return out
}

export function finishMask(Y: Float32Array, g: Float32Array, w: number, h: number, options?: { feather?: number }) {
  const hard = new Float32Array(w * h)
  for (let i = 0; i < hard.length; i++) hard[i] = g[i] > 0.5 ? 1 : 0
  const q = guided(Y, hard, w, h, 2, 0.0002)
  for (let i = 0; i < q.length; i++) q[i] = clamp((q[i] - 0.15) / 0.7, 0, 1) * 0.6 + g[i] * 0.4
  const r = Math.round((options?.feather ?? 15) / 100 * w / 36)
  return r > 0 ? boxBlur(q, w, h, r) : q
}

// Four-connected islands. Subject and region masks keep ties at one third;
// skin also retains smaller components such as hands, but not isolated specks.
export function keepLargest(m: Float32Array | Uint8Array, w: number, h: number, divisor = 3, minimum = 0) {
  const n = w * h, labels = new Int32Array(n), queue = new Int32Array(n), sizes = [0]
  let largest = 0
  for (let s = 0; s < n; s++) {
    if (!m[s] || labels[s]) continue
    const label = sizes.length
    let head = 0, tail = 0
    queue[tail++] = s
    labels[s] = label
    while (head < tail) {
      const i = queue[head++], x = i % w
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || !m[j] || labels[j]) continue
        labels[j] = label
        queue[tail++] = j
      }
    }
    sizes.push(tail)
    largest = Math.max(largest, tail)
  }
  const threshold = Math.max(largest / divisor, minimum)
  for (let i = 0; i < n; i++) if (sizes[labels[i]] < threshold) m[i] = 0
}
