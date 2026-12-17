import { clamp, film, invFilm, LUT_N, PIVOT, toLin, toSRGB, wbGain, type ToneLut } from '../math/color'
import { effective, I3 } from '../model/looks'
import type { Geometry, Recipe } from '../model/recipe'
import type { Source } from './engine'

const LIN8 = Float32Array.from({ length: 256 }, (_, i) => toLin(i / 255))

function context(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const x = canvas.getContext('2d')
  if (!x) throw new Error('Not enough memory for this photo.')
  return x
}

// Legacy geo2D: output row zero is the top; full bypasses the crop, not orientation.
function geo2D(img: Source, geo: Geometry, w: number, h: number, full: boolean) {
  const x = context(w, h)
  const [fw, fh] = geo.rot % 2 ? [img.h, img.w] : [img.w, img.h]
  const cr = full ? [0, 0, 1, 1] : geo.crop
  const s = w / (cr[2] * fw)
  x.imageSmoothingQuality = 'high'
  x.scale(s, s)
  x.translate(-cr[0] * fw, -cr[1] * fh)
  x.translate(fw / 2, fh / 2)
  x.rotate(-geo.angle * Math.PI / 180)
  x.scale(geo.flipH ? -1 : 1, geo.flipV ? -1 : 1)
  x.rotate(geo.rot * Math.PI / 2)
  x.drawImage(img.bitmap, -img.w / 2, -img.h / 2, img.w, img.h)
  return x
}

// Port of index.html:8826-8853. Keep operation order and Uint8ClampedArray rounding.
export function cpuRender(img: Source, p: Recipe, w: number, h: number, full: boolean, cache: ToneLut) {
  const before = geo2D(img, p.geo, w, h, full)
  const id = before.getImageData(0, 0, w, h), d = id.data
  const e = effective(p), L = e._look, a = e._a
  const lut = cache.build(e, img.stats?.p50)
  const wb = wbGain(e.temp / 100, e.tint / 100), ev = Math.pow(2, e.exposure)
  const ce = Math.pow(2, e.contrast / 100 * 0.72), hi = e.highlights / 100, sh = e.shadows / 100
  const M = L.mtx ?? I3, mono = L.mono
  const sat = (1 + e.saturation / 100) * (1 + (L.sat || 0) * a), vib = e.vibrance / 100
  const vg = e.vignette / 100, vmid = 0.15 + e.vigMid / 100 * 0.7
  const vf = 0.04 + e.vigFeather / 100 * 0.5, gr = e.grain / 100 * 0.2
  const lutAt = (v: number, row: number, c: number) =>
    lut[(row * LUT_N + Math.round(clamp(v, 0, 1) * (LUT_N - 1))) * 4 + c]
  const LP = Math.log2(PIVOT)
  for (let y = 0, i = 0; y < h; y++) for (let xx = 0; xx < w; xx++, i += 4) {
    let r = invFilm(LIN8[d[i]]) * wb[0] * ev
    let g = invFilm(LIN8[d[i + 1]]) * wb[1] * ev
    let b = invFilm(LIN8[d[i + 2]]) * wb[2] * ev
    const Lb = Math.log2(0.2126 * r + 0.7152 * g + 0.0722 * b + 1e-3) - LP
    const wS = (1 - clamp((Lb + 5) / 5.6, 0, 1)) * clamp((Lb + 12) / 4.5, 0, 1)
    const wH = clamp((Lb + 0.4) / 4, 0, 1)
    const k = Math.pow(2, sh * 1.7 * wS + hi * 0.7 * wH * Math.max(4.52 - Lb, 0)
      + Math.min(hi, 0) * 0.9 * Math.max(Lb - 4.52, 0))
    r = PIVOT * Math.pow(Math.max(r * k, 0) / PIVOT, ce)
    g = PIVOT * Math.pow(Math.max(g * k, 0) / PIVOT, ce)
    b = PIVOT * Math.pow(Math.max(b * k, 0) / PIVOT, ce)
    if (a > 0) {
      const r2 = M[0] * r + M[1] * g + M[2] * b
      const g2 = M[3] * r + M[4] * g + M[5] * b
      const b2 = M[6] * r + M[7] * g + M[8] * b
      r += (Math.max(r2, 0) - r) * a
      g += (Math.max(g2, 0) - g) * a
      b += (Math.max(b2, 0) - b) * a
    }
    let R = lutAt(toSRGB(film(r)), 0, 0)
    let G = lutAt(toSRGB(film(g)), 0, 1)
    let B = lutAt(toSRGB(film(b)), 0, 2)
    if (a > 0) {
      R += (lutAt(R, 1, 0) - R) * a
      G += (lutAt(G, 1, 1) - G) * a
      B += (lutAt(B, 1, 2) - B) * a
    }
    let Y = 0.2126 * R + 0.7152 * G + 0.0722 * B
    if (mono && a > 0) {
      const ym = mono[0] * R + mono[1] * G + mono[2] * B
      R += (ym - R) * a
      G += (ym - G) * a
      B += (ym - B) * a
      Y = ym
    }
    const ch = Math.max(R, G, B) - Math.min(R, G, B)
    const s2 = sat * (1 + vib * (1 - clamp(ch / 0.5, 0, 1)))
    R = Y + (R - Y) * s2
    G = Y + (G - Y) * s2
    B = Y + (B - Y) * s2
    if (vg) {
      const qx = (xx / w - 0.5) * 2, qy = (y / h - 0.5) * 2
      const dist = Math.hypot(qx, qy) / 1.4142, t = clamp((dist - vmid + vf) / (2 * vf), 0, 1)
      const v = t * t * (3 - 2 * t), m = vg < 0 ? Math.pow(2, vg * 1.3 * v) : 1 + vg * 0.6 * v
      R *= m
      G *= m
      B *= m
    }
    if (gr) {
      const n = (Math.random() + Math.random() + Math.random() - 1.5) * gr
      R += n
      G += n
      B += n
    }
    d[i] = clamp(R, 0, 1) * 255 + 0.5
    d[i + 1] = clamp(G, 0, 1) * 255 + 0.5
    d[i + 2] = clamp(B, 0, 1) * 255 + 0.5
  }
  const after = context(w, h)
  after.putImageData(id, 0, 0)
  return { before: before.canvas, after: after.canvas }
}
