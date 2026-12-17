import { toLin, toSRGB } from '../math/color'

// Ported from legacy index.html:4050-4105. All working state is per call so
// concurrent or repeated fits never share mutable buffers.
const RAW_BINS = 72

export interface RawFit {
  curve: Float32Array
  range: readonly [number, number]
  slope: number
  clipAt: number | null
  samples: number
  mad: number
  bias: number
  clipOk: number
  ok: boolean
}

const h2f = /* @__PURE__ */ (() => {
  const t = new Float32Array(65536)
  for (let h = 0; h < 65536; h++) {
    const e = (h >> 10) & 31, f = h & 1023, sg = h & 0x8000 ? -1 : 1
    t[h] = e === 0
      ? sg * f * 5.960464477539063e-8
      : e === 31
        ? (f ? NaN : sg * Infinity)
        : sg * Math.pow(2, e - 15) * (1 + f / 1024)
  }
  return t
})()

function oriUV(o: number, x: number, y: number): [number, number] {
  switch (o) {
    case 2: return [1 - x, y]
    case 3: return [1 - x, 1 - y]
    case 4: return [x, 1 - y]
    case 5: return [y, x]
    case 6: return [y, 1 - x]
    case 7: return [1 - y, 1 - x]
    case 8: return [1 - y, x]
    default: return [x, y]
  }
}

// ref: oriented rgba8 frame; lin: sensor-oriented scene-linear f16 frame (3 channels); o: orientation still to apply to lin.
export function fitRawCurve(
  ref: { width: number; height: number; data: Uint8Array },
  lin: { width: number; height: number; data: Uint16Array; channels?: number },
  o: number,
): RawFit | null {
  const RW = ref.width, RH = ref.height, LW = lin.width, LH = lin.height, rd = ref.data, ld = lin.data, ch = lin.channels || 3
  const block = Math.max(LW, LH) > Math.max(RW, RH) * 1.5 ? 2 : 1
  const a = -16, b = 3, bw = (b - a) / RAW_BINS, bins = Array.from({ length: RAW_BINS }, () => [] as number[]), clipX: number[] = [], check: number[] = []
  let seed = 7
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let k = 0; k < 40000; k++) {
    const x = Math.floor(rnd() * RW), y = Math.floor(rnd() * RH), ri = (y * RW + x) * 4
    const [u, v] = oriUV(o, (x + 0.5) / RW, (y + 0.5) / RH)
    const lx = Math.min(LW - block, Math.max(0, Math.floor(u * LW - (block - 1) / 2)))
    const ly = Math.min(LH - block, Math.max(0, Math.floor(v * LH - (block - 1) / 2)))
    for (let c = 0; c < 3; c++) {
      let sum = 0
      for (let j = 0; j < block; j++) {
        for (let i = 0; i < block; i++) {
          sum += h2f[ld[((ly + j) * LW + lx + i) * ch + c]]
        }
      }
      const sv = sum / (block * block), r8 = rd[ri + c]
      if (!(sv > 1e-6) || r8 <= 2) continue
      const ls = Math.log2(sv)
      if (k & 1) { check.push(ls, r8); continue }
      if (r8 >= 254) clipX.push(ls)
      const bi = Math.floor((ls - a) / bw)
      if (bi >= 0 && bi < RAW_BINS) bins[bi].push(r8 >= 254 ? 0 : Math.log2(toLin(r8 / 255)))
    }
  }
  const med = (arr: number[]) => { arr.sort((p, q) => p - q); return arr[arr.length >> 1] }
  const X: number[] = [], Y: number[] = []
  let n = 0
  for (let i = 0; i < RAW_BINS; i++) {
    const B = bins[i]
    if (B.length < 12) continue
    const nc = B.filter(v => v === 0).length
    if (nc > B.length * 0.45) continue
    X.push(a + (i + 0.5) * bw)
    Y.push(med(B))
    n += B.length
  }
  if (X.length < 6 || n < 3000) return null
  for (let i = 1; i < Y.length; i++) Y[i] = Math.max(Y[i], Y[i - 1] + 0.002) // monotone
  // slope over the brightest 1.5 EV the reference could show, kept between 0.35 and 1
  const xe = X[X.length - 1]
  let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0
  for (let i = 0; i < X.length; i++) {
    if (X[i] >= xe - 1.5) {
      sx += X[i]; sy += Y[i]; sxx += X[i] * X[i]; sxy += X[i] * Y[i]; m++
    }
  }
  let slope = m >= 2 ? (m * sxy - sx * sy) / Math.max(1e-6, m * sxx - sx * sx) : 1
  slope = Math.min(1, Math.max(0.35, slope))
  // where the reference blew out, the curve must already be at display white, so an untouched edit clips the same
  let xc: number | null = null
  if (clipX.length >= 20) {
    clipX.sort((p, q) => p - q)
    xc = clipX[Math.floor(clipX.length * 0.1)]
    if (xc > xe && Y[Y.length - 1] + slope * (xc - xe) < 0) slope = Math.max(slope, -Y[Y.length - 1] / (xc - xe))
  }
  const out = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    const x = a + (b - a) * i / 255
    let y: number
    if (x <= X[0]) y = Y[0] + (x - X[0]) // shadows: a constant gain below the darkest bin
    else if (x >= xe) y = Y[Y.length - 1] + slope * (x - xe)
    else {
      let j = 1
      while (X[j] < x) j++
      const t = (x - X[j - 1]) / (X[j] - X[j - 1])
      y = Y[j - 1] + (Y[j] - Y[j - 1]) * t
    }
    out[i] = y
  }
  // check on the other half: mean error in 8-bit levels where the reference is not blown out
  // noise makes single pixels disagree in a high-ISO frame, so what is judged is the systematic error: the mean
  // error at each brightness level, weighted by how much of the picture sits at that level
  let err = 0, ne = 0, clipOk = 0, clipN = 0
  const lv = new Float64Array(32), lc = new Float64Array(32)
  for (let q = 0; q < check.length; q += 2) {
    const t = Math.min(1, Math.max(0, (check[q] - a) / (b - a))) * 255
    const i = Math.floor(t), fr = t - i
    const pv = 255 * toSRGB(Math.pow(2, out[i] * (1 - fr) + out[Math.min(255, i + 1)] * fr))
    const r8 = check[q + 1]
    if (r8 >= 254) { clipN++; if (pv >= 250) clipOk++ }
    else {
      err += Math.abs(pv - r8); ne++
      const L = r8 >> 3
      lv[L] += pv - r8; lc[L]++
    }
  }
  let bias = 0
  for (let L = 0; L < 32; L++) if (lc[L]) bias += Math.abs(lv[L] / lc[L]) * lc[L]
  bias = ne ? bias / ne : 99
  const mad = ne ? err / ne : 99
  const range: readonly [number, number] = [a, b]
  return {
    curve: out,
    range,
    slope,
    clipAt: xc,
    samples: n,
    mad,
    bias,
    clipOk: clipN ? clipOk / clipN : 1,
    ok: bias < 2.5 && (!clipN || clipOk / clipN > 0.8),
  }
}
