import { withExif, type Exif } from './exif'
import { composeFrame } from './frame'
import type { Source } from './gl/engine'
import { outSize } from './math/geometry'
import { newRecipe, type Recipe } from './model/recipe'
import { exportDims, fullOutSize, renderTiled, type RenderTileOptions, type SizeOptions } from './tiles'

type Format = 'jpg' | 'png' | 'webp'
export type ExportOptions = SizeOptions & RenderTileOptions & {
  fmt?: Format
  q?: number
  maxBytes?: number
  fill?: 'blur' | `#${string}`
  mark?: boolean
  exif?: boolean
  artist?: string
  copyright?: string
}

function surface(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const x = canvas.getContext('2d')
  if (!x) throw new Error('Not enough memory. Choose a smaller export size.')
  return x
}

function cornerMark(x: CanvasRenderingContext2D) {
  const { width: w, height: h } = x.canvas
  const fs = Math.max(11, Math.round(Math.min(w, h) * 0.022))
  x.save()
  x.font = `500 ${fs}px Inter, system-ui, sans-serif`
  x.textAlign = 'right'
  x.textBaseline = 'alphabetic'
  x.shadowColor = 'rgba(0,0,0,.6)'
  x.shadowBlur = fs * 0.5
  x.fillStyle = 'rgba(255,255,255,.86)'
  x.fillText('edited in Photograph', w - fs * 0.9, h - fs * 0.8)
  x.restore()
}

export function composePair(after: HTMLCanvasElement, before: HTMLCanvasElement, layout: 'pair' | 'split') {
  const { width: w, height: h } = after
  const fs = Math.max(10, Math.round(Math.min(w, h) * 0.02))
  const gap = Math.max(2, Math.round(w * 0.012))
  const x = surface(layout === 'pair' ? w * 2 + gap : w, h)
  if (layout === 'pair') {
    x.fillStyle = '#0c0c0c'
    x.fillRect(0, 0, x.canvas.width, h)
    x.drawImage(before, 0, 0)
    x.drawImage(after, w + gap, 0)
  } else {
    x.drawImage(after, 0, 0)
    x.drawImage(before, 0, 0, w >> 1, h, 0, 0, w >> 1, h)
    x.fillStyle = '#fff'
    x.fillRect((w >> 1) - 1, 0, Math.max(2, Math.round(w / 600)), h)
  }
  x.font = `600 ${fs}px Inter, system-ui, sans-serif`
  x.textBaseline = 'top'
  for (const [label, pos] of [['BEFORE', 0], ['AFTER', layout === 'pair' ? w + gap : w >> 1]] as const) {
    x.fillStyle = 'rgba(0,0,0,.55)'
    x.fillRect(pos + fs, fs, x.measureText(label).width + fs * 1.2, fs * 1.9)
    x.fillStyle = '#fff'
    x.fillText(label, pos + fs + fs * 0.6, fs + fs * 0.45)
  }
  return x.canvas
}

export function coverInto(src: HTMLCanvasElement, W: number, H: number, fill?: ExportOptions['fill']) {
  const x = surface(W, H)
  x.imageSmoothingQuality = 'high'
  const scale = Math.max(W / src.width, H / src.height)
  if (!fill) {
    x.drawImage(src, (W - src.width * scale) / 2, (H - src.height * scale) * 0.42, src.width * scale, src.height * scale)
  } else {
    if (fill === 'blur') {
      const s = scale * 1.15
      x.filter = `blur(${Math.round(W * 0.04)}px) brightness(.72) saturate(1.1)`
      x.drawImage(src, (W - src.width * s) / 2, (H - src.height * s) / 2, src.width * s, src.height * s)
      x.filter = 'none'
      x.shadowColor = 'rgba(0,0,0,.45)'
      x.shadowBlur = W * 0.03
      x.shadowOffsetY = W * 0.01
    } else {
      x.fillStyle = fill
      x.fillRect(0, 0, W, H)
    }
    const k = fill === 'blur' ? Math.min(W * 0.9 / src.width, H * 0.8 / src.height)
      : Math.min(W * 0.92 / src.width, H * 0.92 / src.height)
    const w = src.width * k, h = src.height * k
    x.drawImage(src, (W - w) / 2, (H - h) / 2, w, h)
  }
  return x.canvas
}

const mime = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

export async function encodeTo(canvas: HTMLCanvasElement, options: ExportOptions) {
  return (await encodeSized(canvas, options)).blob
}

async function encodeSized(canvas: HTMLCanvasElement, options: ExportOptions) {
  const { fmt = 'jpg', q, signal, maxBytes } = options
  async function encode(quality?: number) {
    signal?.throwIfAborted()
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime[fmt], quality))
    signal?.throwIfAborted()
    if (!blob?.size) throw new Error('Could not encode this photo. Try a smaller size.')
    if (blob.type !== mime[fmt] && blob.type !== mime.png) throw new Error('Unexpected image format.')
    return { blob, w: canvas.width, h: canvas.height }
  }
  if (!maxBytes || fmt === 'png') return encode(fmt === 'png' ? undefined : (q || 90) / 100)
  let lo = 0.35, hi = Math.min(0.98, (q || 92) / 100)
  let result = await encode(hi)
  if (result.blob.size <= maxBytes || result.blob.type === mime.png) return result
  let best: typeof result | undefined
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) / 2
    result = await encode(mid)
    if (result.blob.size <= maxBytes) { best = result; lo = mid } else hi = mid
  }
  if (best) return best
  const k = Math.sqrt(maxBytes / result.blob.size) * 0.95
  const x = surface(Math.max(64, Math.round(canvas.width * k)), Math.max(64, Math.round(canvas.height * k)))
  x.imageSmoothingQuality = 'high'
  x.drawImage(canvas, 0, 0, x.canvas.width, x.canvas.height)
  canvas = x.canvas
  return encode(0.8)
}

// Borrow a fully decoded original. Never use a thumbnail as a full-resolution source.
export async function renderExport(source: Source & { exif?: Exif }, recipe: Recipe, options: ExportOptions = {}) {
  options.signal?.throwIfAborted()
  const p = structuredClone(recipe)
  const { layout, target, signal } = options
  const pair = layout === 'pair' || layout === 'split'
  if (pair && target) throw new Error('Choose a comparison or a social destination, not both.')
  let [w, h] = exportDims(source, p, options)
  const W = 1080, H = target === 'post' ? 1350 : 1920
  if (target) {
    const [fw, fh] = fullOutSize(source, p)
    const s = Math.min(1, Math.max(W / fw, H / fh) * 1.02)
    w = Math.max(8, Math.round(fw * s)); h = Math.max(8, Math.round(fh * s))
  }
  if (pair) {
    const limit = Math.min(1, 4096 / Math.max(w, h))
    w = Math.round(w * limit); h = Math.round(h * limit)
  }
  const [sw, sh] = outSize(source, p.geo)
  if (w > sw + 1 || h > sh + 1) throw new Error('Reopen the full-resolution original before exporting at this size.')
  const progress = (fraction: number) => options.onProgress?.(pair ? fraction / 2 : fraction)
  let canvas = await renderTiled(source, p, w, h, { ...options, onProgress: progress })
  if (pair) {
    const before = Object.assign(newRecipe(), { geo: p.geo, spots: p.spots })
    const raw = await renderTiled(source, before, w, h, {
      ...options, sharp: 0, onProgress: fraction => options.onProgress?.((1 + fraction) / 2),
    })
    canvas = composePair(canvas, raw, layout)
  } else {
    const framed = options.frame !== false && p.frame.style !== 'none'
    if (target && framed) p.frame.aspect = target === 'post' ? '4:5' : '9:16'
    if (options.frame !== false) canvas = await composeFrame(canvas, p, { exif: source.exif })
    if (target) canvas = coverInto(canvas, W, H, framed ? undefined : options.fill ?? (target === 'story' ? 'blur' : undefined))
  }
  if (options.mark) cornerMark(canvas.getContext('2d')!)
  const result = await encodeSized(canvas, options)
  let { blob } = result
  const fmt = blob.type === mime.png ? 'png' : blob.type === mime.webp ? 'webp' : 'jpg'
  w = result.w; h = result.h
  if (fmt === 'jpg' && options.exif !== false) {
    blob = await withExif(blob, { exif: source.exif }, { w, h, artist: options.artist, copyright: options.copyright })
  }
  signal?.throwIfAborted()
  return { blob, fmt, w, h }
}
