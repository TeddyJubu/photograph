// Mask refinement: edges against the full-resolution picture, feather and edge shift.
// Ported from legacy index.html refinePlanes / guidedRGB / rasterToGrid / gridToRaster /
// bandSolve / refineRaster / applyEdge (around lines 8623-8703).
import { MASK_RES, type Mask } from '../model/recipe'
import { clamp } from '../math/color'
import { boxBlur } from './transmission'
import { upsampleMask, type PixelGrid } from './mask-grid'
import { geodesic } from './region'

export interface RefinePlanes {
  R: Float32Array
  G: Float32Array
  B: Float32Array
  w: number
  h: number
}

export interface RefineOptions {
  wide?: number
  band?: number
  eps?: number
}

// The session caches these source-space planes independently of recipe edits.
export function refinePlanes({ px, w, h }: PixelGrid): RefinePlanes {
  const n = w * h
  const R = new Float32Array(n)
  const G = new Float32Array(n)
  const B = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    R[i] = px[i * 4] / 255
    G[i] = px[i * 4 + 1] / 255
    B[i] = px[i * 4 + 2] / 255
  }
  return { R, G, B, w, h }
}

// Colour guided filter (He, Sun, Tang): the output is locally a linear function of the RGB guide,
// so the mask takes the guide's edges. Solves a 3x3 system per pixel.
function guidedRGB(
  R: Float32Array,
  G: Float32Array,
  B: Float32Array,
  p: Float32Array,
  w: number,
  h: number,
  r: number,
  eps: number,
): Float32Array {
  const n = w * h
  const bb = (a: Float32Array) => boxBlur(a, w, h, r)
  const mul = (a: Float32Array, b: Float32Array) => {
    const o = new Float32Array(n)
    for (let i = 0; i < n; i++) o[i] = a[i] * b[i]
    return o
  }
  const mR = bb(R)
  const mG = bb(G)
  const mB = bb(B)
  const mp = bb(p)
  const mRp = bb(mul(R, p))
  const mGp = bb(mul(G, p))
  const mBp = bb(mul(B, p))
  const vRR = bb(mul(R, R))
  const vRG = bb(mul(R, G))
  const vRB = bb(mul(R, B))
  const vGG = bb(mul(G, G))
  const vGB = bb(mul(G, B))
  const vBB = bb(mul(B, B))
  const aR = new Float32Array(n)
  const aG = new Float32Array(n)
  const aB = new Float32Array(n)
  const b = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const rr = vRR[i] - mR[i] * mR[i] + eps
    const rg = vRG[i] - mR[i] * mG[i]
    const rb = vRB[i] - mR[i] * mB[i]
    const gg = vGG[i] - mG[i] * mG[i] + eps
    const gb = vGB[i] - mG[i] * mB[i]
    const bb2 = vBB[i] - mB[i] * mB[i] + eps
    const cR = mRp[i] - mR[i] * mp[i]
    const cG = mGp[i] - mG[i] * mp[i]
    const cB = mBp[i] - mB[i] * mp[i]
    const i00 = gg * bb2 - gb * gb
    const i01 = gb * rb - rg * bb2
    const i02 = rg * gb - gg * rb
    const i11 = rr * bb2 - rb * rb
    const i12 = rb * rg - rr * gb
    const i22 = rr * gg - rg * rg
    const det = rr * i00 + rg * i01 + rb * i02
    const k = Math.abs(det) > 1e-12 ? 1 / det : 0
    aR[i] = (i00 * cR + i01 * cG + i02 * cB) * k
    aG[i] = (i01 * cR + i11 * cG + i12 * cB) * k
    aB[i] = (i02 * cR + i12 * cG + i22 * cB) * k
    b[i] = mp[i] - aR[i] * mR[i] - aG[i] * mG[i] - aB[i] * mB[i]
  }
  const maR = bb(aR)
  const maG = bb(aG)
  const maB = bb(aB)
  const mb = bb(b)
  const q = new Float32Array(n)
  for (let i = 0; i < n; i++) q[i] = clamp(maR[i] * R[i] + maG[i] * G[i] + maB[i] * B[i] + mb[i], 0, 1)
  return q
}

// A MASK_RES raster <-> a float grid of any size.
function rasterToGrid(ras: Uint8Array, w: number, h: number): Float32Array {
  const q = new Float32Array(w * h)
  const M = MASK_RES
  for (let y = 0; y < h; y++) {
    const fy = ((y + 0.5) / h) * M - 0.5
    const y0 = clamp(Math.floor(fy), 0, M - 1)
    const y1 = Math.min(M - 1, y0 + 1)
    const ty = clamp(fy - y0, 0, 1)
    for (let x = 0; x < w; x++) {
      const fx = ((x + 0.5) / w) * M - 0.5
      const x0 = clamp(Math.floor(fx), 0, M - 1)
      const x1 = Math.min(M - 1, x0 + 1)
      const tx = clamp(fx - x0, 0, 1)
      q[y * w + x] =
        ((ras[y0 * M + x0] * (1 - tx) + ras[y0 * M + x1] * tx) * (1 - ty) +
          (ras[y1 * M + x0] * (1 - tx) + ras[y1 * M + x1] * tx) * ty) /
        255
    }
  }
  return q
}

// Area average when the grid is finer than the raster, bilinear when coarser.
function gridToRaster(q: Float32Array, w: number, h: number): Uint8Array {
  if (w <= MASK_RES && h <= MASK_RES) return upsampleMask(q, w, h)
  const M = MASK_RES
  const out = new Uint8Array(M * M)
  const sx = w / M
  const sy = h / M
  for (let y = 0; y < M; y++) {
    const ya = Math.floor(y * sy)
    const yb = Math.max(ya + 1, Math.floor((y + 1) * sy))
    for (let x = 0; x < M; x++) {
      const xa = Math.floor(x * sx)
      const xb = Math.max(xa + 1, Math.floor((x + 1) * sx))
      let s = 0
      let c = 0
      for (let yy = ya; yy < Math.min(h, yb); yy++)
        for (let xx = xa; xx < Math.min(w, xb); xx++) {
          s += q[yy * w + xx]
          c++
        }
      out[y * M + x] = Math.round(clamp(c ? s / c : 0, 0, 1) * 255)
    }
  }
  return out
}

// Refine a rough raster: only the band around its edge is re-solved, against the full-resolution colours.
// A wide band re-decides every pixel near the edge by which side reaches it more cheaply, travel being
// dear across the picture's edges (a roofline, a sleeve); fixes a rough mask that is tens of pixels out.
function bandSolve(
  R: Float32Array,
  G: Float32Array,
  B: Float32Array,
  w: number,
  h: number,
  hard: Float32Array,
  W: number,
): Float32Array {
  const n = w * h
  const near = boxBlur(hard, w, h, W)
  const band = new Uint8Array(n)
  const cost = new Float32Array(n)
  const fgS: number[] = []
  const bgS: number[] = []
  const block = new Uint8Array(n).fill(1)
  for (let i = 0; i < n; i++) band[i] = near[i] > 0.002 && near[i] < 0.998 ? 1 : 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (band[i]) {
        block[i] = 0
        continue
      }
      const nb =
        (x > 0 && band[i - 1]) ||
        (x < w - 1 && band[i + 1]) ||
        (y > 0 && band[i - w]) ||
        (y < h - 1 && band[i + w])
      if (nb) {
        block[i] = 0
        const seeds = hard[i] ? fgS : bgS
        seeds.push(i)
      }
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (block[i]) continue
      const r = x < w - 1 ? i + 1 : i
      const d = y < h - 1 ? i + w : i
      const g =
        Math.max(
          Math.abs(R[r] - R[i]) + Math.abs(G[r] - G[i]) + Math.abs(B[r] - B[i]),
          Math.abs(R[d] - R[i]) + Math.abs(G[d] - G[i]) + Math.abs(B[d] - B[i]),
        ) * 0.6
      cost[i] = 0.004 + g * 1.2 + g * g * 60
    }
  if (!fgS.length || !bgS.length) return hard
  const Df = geodesic(cost, w, h, fgS, block)
  const Db = geodesic(cost, w, h, bgS, block)
  const out = hard.slice()
  for (let i = 0; i < n; i++) if (band[i]) out[i] = Df[i] < Db[i] ? 1 : 0
  return out
}

export function refineRaster(planes: RefinePlanes, ras: Uint8Array, options?: RefineOptions): Uint8Array {
  const o = options || {}
  const { R, G, B, w, h } = planes
  const n = w * h
  const m = rasterToGrid(ras, w, h)
  let hard: Float32Array = new Float32Array(n)
  for (let i = 0; i < n; i++) hard[i] = m[i] > 0.5 ? 1 : 0
  if (o.wide) hard = bandSolve(R, G, B, w, h, hard, Math.max(3, Math.round(o.wide * Math.max(w, h))))
  const band = Math.max(2, Math.round(((o.band || 1) * Math.max(w, h)) / 160))
  const near = boxBlur(hard, w, h, band)
  const q = guidedRGB(R, G, B, hard, w, h, Math.max(2, Math.round(Math.max(w, h) / 320)), o.eps || 0.0012)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const edge = near[i] > 0.01 && near[i] < 0.99
    out[i] = edge ? clamp((q[i] - 0.5) * 1.8 + 0.5, 0, 1) : hard[i]
  }
  return gridToRaster(out, w, h)
}

// Feather and edge shift, always from the mask's refined base so they can be moved back and forth.
export function applyEdge(base: Uint8Array, shift: number, feather: number): Uint8Array {
  const M = MASK_RES
  const n = M * M
  const s = shift || 0
  const f = feather || 0
  if (!s && !f) return base.slice()
  let g: Float32Array = new Float32Array(n)
  for (let i = 0; i < n; i++) g[i] = base[i] / 255
  if (s) {
    const r = Math.max(1, Math.round((Math.abs(s) / 50) * M / 48))
    g = boxBlur(g, M, M, r)
    const t = 0.5 - (s / 100) * 0.9
    const k = 1 / 0.18
    for (let i = 0; i < n; i++) g[i] = clamp((g[i] - t) * k + 0.5, 0, 1)
  }
  if (f) {
    const r = Math.max(1, Math.round((f / 100) * M / 30))
    g = boxBlur(boxBlur(g, M, M, r), M, M, r)
  }
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.round(g[i] * 255)
  return out
}

export function setMaskEdge(mask: Mask, shift: number, feather: number) {
  if (!mask.raster) throw new Error('Edge adjustments require a raster mask.')
  const base = mask.base ??= mask.raster
  mask.edgeShift = clamp(shift, -50, 50)
  mask.edgeFeather = clamp(feather, 0, 100)
  mask.raster = applyEdge(base, mask.edgeShift, mask.edgeFeather)
}
