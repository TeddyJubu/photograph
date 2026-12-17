import { clamp } from '../math/color'
import { MASK_RES } from '../model/recipe'
import { finishMask, keepLargest, type ProxyPlanes, upsampleMask } from './mask-grid'
import { boxBlur, guided } from './transmission'

// Ported from legacy index.html subjectMask (around line 2685).
// Subject: colour contrast against the frame's border + centre prior + local sharpness.
export function subjectMask(
  planes: ProxyPlanes,
  options?: { feather?: number },
): { raster: Uint8Array; cover: number; ym: number } {
  const { Y, L, A, B, w, h } = planes, n = w * h
  // three border colour clusters (k-means on the outer 8%)
  const bw = Math.max(2, Math.round(Math.min(w, h) * 0.08)), bs: number[] = []
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < bw || x >= w - bw || y < bw) bs.push(y * w + x) // not the bottom edge: subjects usually run off it
  let cen: number[][] = [bs[0], bs[(bs.length / 3) | 0], bs[(2 * bs.length / 3) | 0]].map(i => [L[i], A[i], B[i]])
  for (let it = 0; it < 8; it++) {
    const acc = cen.map(() => [0, 0, 0, 0])
    for (const i of bs) {
      let bk = 0, bd = 1e9
      for (let k = 0; k < 3; k++) {
        const d = (L[i] - cen[k][0]) ** 2 + (A[i] - cen[k][1]) ** 2 * 4 + (B[i] - cen[k][2]) ** 2 * 4
        if (d < bd) { bd = d; bk = k }
      }
      acc[bk][0] += L[i]; acc[bk][1] += A[i]; acc[bk][2] += B[i]; acc[bk][3]++
    }
    cen = acc.map((a, k) => a[3] ? [a[0] / a[3], a[1] / a[3], a[2] / a[3]] : cen[k])
  }
  const grad = new Float32Array(n)
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x
    grad[i] = Math.abs(Y[i + 1] - Y[i - 1]) + Math.abs(Y[i + w] - Y[i - w])
  }
  const focus = boxBlur(grad, w, h, Math.max(3, Math.round(w / 40)))
  let fmax = 1e-6
  for (let i = 0; i < n; i++) fmax = Math.max(fmax, focus[i])
  const s = new Float32Array(n)
  let smax = 1e-6
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    let bd = 1e9
    for (let k = 0; k < 3; k++) bd = Math.min(bd, Math.sqrt((L[i] - cen[k][0]) ** 2 * 0.6 + (A[i] - cen[k][1]) ** 2 * 4 + (B[i] - cen[k][2]) ** 2 * 4))
    const dx = (x / w - 0.5) / 0.42, dy = (y / h - 0.55) / 0.5, prior = Math.exp(-(dx * dx + dy * dy) * 0.9)
    s[i] = (bd * 0.75 + focus[i] / fmax * 0.12) * (0.35 + 0.65 * prior) * (1 - 0.92 * clamp((Y[i] - 0.88) / 0.09, 0, 1)) // a blown window or sky is light, not a subject
    smax = Math.max(smax, s[i])
  }
  // Otsu threshold on the saliency
  const hs = new Float32Array(64)
  for (let i = 0; i < n; i++) hs[Math.min(63, (s[i] / smax * 64) | 0)]++
  let best = 0, bt = 20, sumAll = 0
  for (let i = 0; i < 64; i++) sumAll += i * hs[i]
  let wB = 0, sumB = 0
  for (let t = 0; t < 64; t++) {
    wB += hs[t]
    if (!wB) continue
    const wF = n - wB
    if (!wF) break
    sumB += t * hs[t]
    const mB = sumB / wB, mF = (sumAll - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF)
    if (v > best) { best = v; bt = t }
  }
  const thr = (bt + 0.5) / 64 * smax * 0.9, bin = new Float32Array(n)
  for (let i = 0; i < n; i++) bin[i] = s[i] > thr ? 1 : 0
  const sm = boxBlur(boxBlur(bin, w, h, 2), w, h, 2)
  for (let i = 0; i < n; i++) sm[i] = sm[i] > 0.45 ? 1 : 0
  keepLargest(sm, w, h)
  let g = guided(Y, boxBlur(sm, w, h, 1), w, h, Math.max(3, Math.round(w / 56)), 0.0006)
  for (let i = 0; i < n; i++) g[i] = clamp((g[i] - 0.3) / 0.4, 0, 1)
  g = finishMask(Y, g, w, h, options)
  let cover = 0, ys = 0
  for (let i = 0; i < n; i++) { cover += g[i]; ys += g[i] * Y[i] }
  return { raster: upsampleMask(g, w, h), cover: cover / n, ym: cover > 0 ? ys / cover : 0.5 }
}

// Ported from legacy index.html skyMask (around line 2829).
// Sky: grow from the top edge through smooth, similar pixels; thresholds follow the photo's own noise; clouds
// (holes that do not reach the ground) are filled; the result must look like sky (bright or blue) to count.
export function skyMask(
  planes: ProxyPlanes,
  options?: { feather?: number; e?: number; d?: number },
): { raster: Uint8Array; cover: number } {
  const o: { feather?: number; e?: number; d?: number } = options || {}
  const { Y, L, A, B, w, h } = planes, n = w * h
  const Ls = boxBlur(L, w, h, 1), As = boxBlur(A, w, h, 1), Bs = boxBlur(B, w, h, 1), grad = new Float32Array(n)
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x
    grad[i] = Math.abs(Ls[i + 1] - Ls[i - 1]) + Math.abs(Ls[i + w] - Ls[i - w])
  }
  const tex = boxBlur(grad, w, h, 2)
  const top: number[] = []
  for (let y = 1; y < Math.max(3, h * 0.1); y++) for (let x = 1; x < w - 1; x += 2) top.push(grad[y * w + x])
  top.sort((a, b) => a - b)
  const nf = top[top.length >> 1] || 0
  const eT = o.e || Math.max(0.02, nf * 3.4), tT = Math.max(0.055, nf * 4.5), dT = o.d || Math.max(0.017, nf * 2.6)
  // an underexposed frame still has a sky: brightness tests are relative to the frame's own near-white
  const srt = Float32Array.from(L).sort(), sc = clamp(srt[(n * 0.98) | 0] / 0.9, 0.3, 1)
  const m = new Float32Array(n), q = new Int32Array(n)
  let qh = 0, qt = 0
  for (let x = 0; x < w; x++) {
    const i = w + x
    if (tex[i] < tT && Ls[i] > 0.25 * sc) { m[i] = 1; m[x] = 1; q[qt++] = i }
  }
  while (qh < qt) {
    const i = q[qh++], x = i % w, y = (i / w) | 0
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j < 0 || m[j]) continue
      const d = Math.abs(Ls[j] - Ls[i]) * 1.2 + Math.hypot(As[j] - As[i], Bs[j] - Bs[i]) * 2
      if (d < dT && grad[j] < eT && tex[j] < tT && Ls[j] > 0.22 * sc) { m[j] = 1; q[qt++] = j }
    }
  }
  // second, looser pass for soft-edged clouds that touch the skyline: only above the horizon the strict pass found,
  // only across soft edges (a roofline or a ridge is a hard step and still stops it)
  {
    const bot: number[] = []
    for (let x = 0; x < w; x++) {
      let b = -1
      for (let y = 0; y < h; y++) if (m[y * w + x]) b = y
      if (b >= 0) bot.push(b)
    }
    bot.sort((a, b) => a - b)
    const hz = bot.length > w * 0.3 ? bot[(bot.length * 0.9) | 0] : -1
    qh = qt = 0
    if (hz > 0) {
      for (let i = 0; i < n; i++) if (m[i]) q[qt++] = i
      while (qh < qt) {
        const i = q[qh++], x = i % w, y = (i / w) | 0
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < hz ? i + w : -1]) {
          if (j < 0 || m[j]) continue
          const d = Math.abs(Ls[j] - Ls[i]) * 1.2 + Math.hypot(As[j] - As[i], Bs[j] - Bs[i]) * 2
          if (d < dT * 3.2 && grad[j] < eT * 2.6 && tex[j] < tT * 1.8 && Ls[j] > 0.22 * sc) { m[j] = 1; q[qt++] = j }
        }
      }
    }
  }
  // anything that is not sky and cannot reach the bottom edge is a cloud: fill it
  const gnd = new Uint8Array(n)
  qh = qt = 0
  for (let x = 0; x < w; x++) {
    const i = (h - 1) * w + x
    if (!m[i]) { gnd[i] = 1; q[qt++] = i }
  }
  while (qh < qt) {
    const i = q[qh++], x = i % w, y = (i / w) | 0
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && !m[j] && !gnd[j]) { gnd[j] = 1; q[qt++] = j }
    }
  }
  const pre = m.slice()
  let cover = 0, sl = 0, sb = 0
  for (let i = 0; i < n; i++) {
    if (!gnd[i]) m[i] = 1
    if (m[i]) { cover++; sl += L[i]; sb += B[i] }
  }
  // a warm, mid-toned, even area at the top of the frame is a wall or a ceiling, not sky: a real warm sky varies a lot
  let warmFlat = false
  if (cover && sb / cover > 0.015 && sl / cover < 0.88) {
    let c = 0, ml = 0, ma = 0, mb = 0, vl = 0, vc = 0 // measured on the grown area, before clouds were filled in
    for (let i = 0; i < n; i++) if (pre[i]) { c++; ml += L[i]; ma += A[i]; mb += B[i] }
    ml /= c; ma /= c; mb /= c
    for (let i = 0; i < n; i++) if (pre[i]) { vl += (L[i] - ml) * (L[i] - ml); vc += (A[i] - ma) * (A[i] - ma) + (B[i] - mb) * (B[i] - mb) }
    warmFlat = Math.sqrt(vl / c) + Math.sqrt(vc / c) * 2 < 0.06 * sc
  }
  if (!cover || cover > n * 0.97 || (sl / cover < 0.42 * sc && sb / cover > -0.02) || warmFlat) {
    return { raster: new Uint8Array(MASK_RES * MASK_RES), cover: 0 }
  }
  let g = guided(Y, boxBlur(m, w, h, 1), w, h, Math.max(3, Math.round(w / 48)), 0.0008)
  for (let i = 0; i < n; i++) g[i] = clamp((g[i] - 0.25) / 0.5, 0, 1)
  g = finishMask(Y, g, w, h, o)
  return { raster: upsampleMask(g, w, h), cover: cover / n }
}

// Ported from legacy index.html skinMask (around line 8717).
// Skin: warm, low-chroma, smooth tones, soft membership, then refined.
export function skinMask(planes: ProxyPlanes): { raster: Uint8Array; cover: number } {
  const { Y, L, A, B, w, h } = planes, n = w * h, s = new Float32Array(n)
  const tri = (v: number, a: number, b: number, c: number, d: number) =>
    v <= a || v >= d ? 0 : v < b ? (v - a) / (b - a) : v <= c ? 1 : (d - v) / (d - c)
  for (let i = 0; i < n; i++) {
    const C = Math.hypot(A[i], B[i])
    let hd = Math.atan2(B[i], A[i]) * 180 / Math.PI
    if (hd < 0) hd += 360
    s[i] = tri(hd, 28, 34, 50, 56) * tri(C, 0.025, 0.04, 0.1, 0.125) * tri(L[i], 0.5, 0.62, 0.92, 0.97)
  }
  // second pass: learn this person's skin from the surest pixels (a, b mean and spread), and keep what is close to it
  let sw = 0, ma = 0, mb = 0
  for (let i = 0; i < n; i++) if (s[i] > 0.8) { sw += s[i]; ma += A[i] * s[i]; mb += B[i] * s[i] }
  if (sw > n * 0.002) {
    ma /= sw; mb /= sw
    let vaa = 0, vab = 0, vbb = 0
    for (let i = 0; i < n; i++) if (s[i] > 0.8) {
      const da = A[i] - ma, db = B[i] - mb
      vaa += da * da * s[i]; vab += da * db * s[i]; vbb += db * db * s[i]
    }
    vaa = vaa / sw + 2e-5; vab /= sw; vbb = vbb / sw + 2e-5
    const det = vaa * vbb - vab * vab, k2 = 2.4 * 2.4
    for (let i = 0; i < n; i++) {
      if (!s[i]) continue
      const da = A[i] - ma, db = B[i] - mb, d2 = (vbb * da * da - 2 * vab * da * db + vaa * db * db) / det
      s[i] *= Math.exp(-0.5 * d2 / k2) > 0.35 ? 1 : 0
    }
  }
  const sm = boxBlur(s, w, h, 1), bin = new Uint8Array(n)
  for (let i = 0; i < n; i++) bin[i] = sm[i] > 0.4 ? 1 : 0
  // smooth areas only: skin has little fine texture at this scale
  const grad = new Float32Array(n)
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x
    grad[i] = Math.abs(Y[i + 1] - Y[i - 1]) + Math.abs(Y[i + w] - Y[i - w])
  }
  const tex = boxBlur(grad, w, h, 2)
  for (let i = 0; i < n; i++) if (tex[i] > 0.35) bin[i] = 0
  keepLargest(bin, w, h, 14, n * 0.0008)
  const g = Float32Array.from(bin)
  let cover = 0
  for (let i = 0; i < n; i++) cover += g[i]
  const fill = boxBlur(boxBlur(g, w, h, 2), w, h, 2)
  for (let i = 0; i < n; i++) g[i] = fill[i] > 0.42 ? 1 : 0 // close small holes (eyes, lips stay out only if large)
  return { raster: upsampleMask(g, w, h), cover: cover / n }
}
