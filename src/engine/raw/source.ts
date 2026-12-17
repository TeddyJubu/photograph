import type { Exif } from '../exif'
import type { Source } from '../gl/engine'
import type { RawFit } from './curve'

// Sensor coordinates, before applying EXIF orientation. The RGB values are half-float bits.
export type RawSource = {
  readonly data: Uint16Array
  readonly w: number
  readonly h: number
  readonly orient: number
  readonly curve: Float32Array
  readonly range: readonly [number, number]
}

export type DevelopedRaw = {
  exif?: Exif
  bitmap: ImageBitmap
  hdr: RawSource | null
  origW: number
  origH: number
  preview: boolean
  fit: RawFit | null
}

// Unlike the legacy one-shot upload, retain the sensor buffer for context restoration.
// The caller owns the decoded result and closes its bitmap after the last session.
export function sourceOfDecoded(dec: DevelopedRaw, limit: number): Source {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid RAW source limit')
  const { bitmap, hdr, origW, origH } = dec
  const swap = hdr && hdr.orient >= 5
  const width = hdr ? (swap ? hdr.h : hdr.w) : bitmap.width
  const height = hdr ? (swap ? hdr.w : hdr.h) : bitmap.height
  const scale = Math.min(1, limit / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  if (hdr || scale === 1) return { bitmap, origW, origH, raw: hdr ?? undefined, w, h }
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Not enough memory to resize the RAW bitmap.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, w, h)
  return { bitmap: canvas, origW, origH, w, h }
}
