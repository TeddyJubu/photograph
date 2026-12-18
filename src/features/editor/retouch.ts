// Pure retouch and brush helpers shared by the Pro tools (ported from legacy index.html).
import { clamp, toLin } from '../../engine/math/color'
import { MASK_RES } from '../../engine/model/recipe'

export type Grid = { px: Uint8Array; w: number; h: number }
export type BrushState = { size: number; feather: number; flow: number; erase: boolean }

// Legacy index.html:5456-5459. Mean of a 5x5 patch of the analysis grid at source UV.
export function proxyColorAt(grid: Grid, s: readonly [number, number]): [number, number, number] | null {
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
export function healSource(grid: Grid, asp: number, x: number, y: number, r: number) {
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

// Legacy index.html:5474-5485. Stamps one dab into the given (already copied) raster.
export function stampBrush(d: Uint8Array, img: { w: number; h: number }, s: readonly [number, number], brush: BrushState): boolean {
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

export function maskCover(raster?: Uint8Array): number {
  if (!raster || !raster.length) return 0
  let s = 0
  for (let i = 0; i < raster.length; i++) s += raster[i]
  return s / raster.length / 255
}
