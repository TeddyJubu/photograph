import { describe, expect, it } from 'vitest'
import { fitRawCurve } from './curve'
import { toSRGB } from '../math/color'

const W = 64, H = 48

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

function toF16Bits(v: number) {
  const f = new Float32Array([v])
  const x = new Uint32Array(f.buffer)[0]
  const sign = (x >>> 16) & 0x8000
  const exp = ((x >>> 23) & 0xff) - 127 + 15
  const mant = x & 0x7fffff
  if (exp <= 0) return sign
  if (exp >= 31) return sign | 0x7c00
  return sign | (exp << 10) | ((mant + 0x1000) >> 13)
}

function fromF16Bits(h: number) {
  const e = (h >> 10) & 31, f = h & 1023, sg = h & 0x8000 ? -1 : 1
  return e === 0 ? sg * f * 5.960464477539063e-8 : e === 31 ? (f ? NaN : sg * Infinity) : sg * Math.pow(2, e - 15) * (1 + f / 1024)
}

function hash(px: number, py: number, c: number) {
  let t = (px * 374761393 + py * 668265263 + c * 2246822519) >>> 0
  t = Math.imul(t ^ (t >>> 13), 1274126177) >>> 0
  return (t ^ (t >>> 16)) >>> 0
}

function makeFrames(o: number, opts: { reject?: boolean; channels?: number } = {}) {
  const ch = opts.channels ?? 3
  const lin = new Uint16Array(W * H * ch)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      for (let c = 0; c < 3; c++) {
        const log2v = -14 + 13.5 * (hash(x, y, c) / 4294967296)
        lin[(y * W + x) * ch + c] = toF16Bits(Math.pow(2, log2v))
      }
      if (ch === 4) lin[(y * W + x) * ch + 3] = toF16Bits(1)
    }
  }
  const swapped = o >= 5
  const RW = swapped ? H : W, RH = swapped ? W : H
  const ref = new Uint8Array(RW * RH * 4)
  for (let y = 0; y < RH; y++) {
    for (let x = 0; x < RW; x++) {
      const [u, v] = oriUV(o, (x + 0.5) / RW, (y + 0.5) / RH)
      const sx = Math.min(W - 1, Math.floor(u * W)), sy = Math.min(H - 1, Math.floor(v * H))
      for (let c = 0; c < 3; c++) {
        const i = (y * RW + x) * 4 + c
        if (opts.reject) {
          ref[i] = (x + y + c) & 1 ? 210 : 40
        } else {
          const sv = fromF16Bits(lin[(sy * W + sx) * ch + c])
          ref[i] = Math.max(3, Math.round(255 * toSRGB(sv)))
        }
      }
      ref[(y * RW + x) * 4 + 3] = 255
    }
  }
  return {
    ref: { width: RW, height: RH, data: ref },
    lin: { width: W, height: H, data: lin, channels: ch },
  }
}

describe('fitRawCurve', () => {
  it('returns null for insufficient data', () => {
    const zeros = makeFrames(1)
    zeros.lin.data.fill(0)
    expect(fitRawCurve(zeros.ref, zeros.lin, 1)).toBeNull()

    const flat = makeFrames(1)
    flat.lin.data.fill(toF16Bits(0.25))
    expect(fitRawCurve(flat.ref, flat.lin, 1)).toBeNull()
  })

  it('fits a consistent reference across all EXIF orientations', () => {
    for (let o = 1; o <= 8; o++) {
      const f = makeFrames(o)
      const fit = fitRawCurve(f.ref, f.lin, o)
      expect(fit).not.toBeNull()
      expect(fit!.ok).toBe(true)
      expect(fit!.samples).toBeGreaterThanOrEqual(3000)
      expect(fit!.curve).toBeInstanceOf(Float32Array)
      expect(fit!.curve.length).toBe(256)
      expect(fit!.range).toEqual([-16, 3])
      expect(fit!.slope).toBeGreaterThanOrEqual(0.35)
      expect(fit!.slope).toBeLessThanOrEqual(1)
      expect(fit!.bias).toBeLessThan(2.5)
    }
  })

  it('rejects a poor fit on held-out samples', () => {
    const f = makeFrames(1, { reject: true })
    const fit = fitRawCurve(f.ref, f.lin, 1)
    expect(fit).not.toBeNull()
    expect(fit!.ok).toBe(false)
    expect(fit!.bias).toBeGreaterThanOrEqual(2.5)
    expect(fit!.samples).toBeGreaterThanOrEqual(3000)
  })

  it('handles a 4-channel stride and keeps calls independent', () => {
    const a = makeFrames(6, { channels: 4 })
    const b = makeFrames(1, { reject: true })
    const first = fitRawCurve(a.ref, a.lin, 6)!
    fitRawCurve(b.ref, b.lin, 1)
    const second = fitRawCurve(a.ref, a.lin, 6)!
    expect(first.ok).toBe(true)
    expect(Array.from(first.curve)).toEqual(Array.from(second.curve))
    expect(first.curve).not.toBe(second.curve)
    expect(first.range).not.toBe(second.range)
  })
})
