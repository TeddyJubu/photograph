// Shared RGB + luminance histogram: counted from 8-bit RGBA pixels and painted
// on a 2D canvas. Used by the Pro scope and the Adjust histogram.

export type Histogram = { r: Uint32Array; g: Uint32Array; b: Uint32Array; l: Uint32Array }

export function emptyHistogram(): Histogram {
  return { r: new Uint32Array(256), g: new Uint32Array(256), b: new Uint32Array(256), l: new Uint32Array(256) }
}

export function histFrom(data: ArrayLike<number>, s: Histogram = emptyHistogram()): Histogram {
  s.r.fill(0); s.g.fill(0); s.b.fill(0); s.l.fill(0)
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    s.r[r]++; s.g[g]++; s.b[b]++
    s.l[(r * 54 + g * 183 + b * 19) >> 8]++
  }
  return s
}

export function paintHistogram(cv: HTMLCanvasElement, s: Histogram) {
  const rect = cv.getBoundingClientRect()
  if (rect.width < 4 || rect.height < 4) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const W = Math.max(4, Math.round(rect.width * dpr)), H = Math.max(4, Math.round(rect.height * dpr))
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
  const x = cv.getContext('2d')
  if (!x) return
  x.fillStyle = '#121416'
  x.fillRect(0, 0, W, H)
  x.strokeStyle = 'rgba(255,255,255,.08)'
  x.lineWidth = 1
  x.beginPath()
  for (let i = 1; i < 4; i++) {
    const p = Math.round(W * i / 4) + 0.5
    x.moveTo(p, 0); x.lineTo(p, H)
  }
  x.stroke()
  let mx = 1
  for (let i = 2; i < 254; i++) mx = Math.max(mx, s.r[i], s.g[i], s.b[i])
  mx *= 1.08
  const top = 5 * dpr
  const drawH = (h: Uint32Array, col: string) => {
    x.fillStyle = col
    x.beginPath(); x.moveTo(0, H)
    for (let i = 0; i < 256; i++) x.lineTo(i / 255 * W, H - Math.min(1, Math.sqrt(h[i] / mx)) * (H - top))
    x.lineTo(W, H); x.fill()
  }
  x.globalCompositeOperation = 'lighter'
  drawH(s.r, 'rgb(150,58,44)')
  drawH(s.g, 'rgb(52,116,66)')
  drawH(s.b, 'rgb(58,80,146)')
  x.globalCompositeOperation = 'source-over'
  x.strokeStyle = 'rgba(255,255,255,.72)'
  x.lineWidth = Math.max(1, 1.25 * dpr)
  x.beginPath()
  for (let i = 0; i < 256; i++) {
    const y = H - Math.min(1, Math.sqrt(s.l[i] / mx)) * (H - top)
    const px = i / 255 * W
    if (i) x.lineTo(px, y); else x.moveTo(px, y)
  }
  x.stroke()
}
