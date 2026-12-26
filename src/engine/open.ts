import { readFile } from '@tauri-apps/plugin-fs'
import { extensions, rawExtensions, type Photo } from '../photos'
import { computeStats } from './analysis/enhance'
import type { PixelGrid } from './analysis/mask-grid'
import { readExif, type Exif } from './exif'
import { composeFrame } from './frame'
import { EngineSession, type Source } from './gl/engine'
import { CTX_ATTRS } from './gl/pipeline'
import { outSize } from './math/geometry'
import type { Recipe } from './model/recipe'
import { developRaw } from './raw/decoder'
import { sourceOfDecoded } from './raw/source'
import { cloneRecipe } from './replay'

export type OpenPhoto = {
  session: EngineSession
  source: Source & { exif?: Exif }
  grid: PixelGrid
  cpu: boolean
  label: string
  context: HTMLCanvasElement
  close(): void
}

async function decode(photo: Photo, signal: AbortSignal, long: number, maxTex: number, cpu: boolean) {
  const ext = photo.name.split('.').pop()!.toLowerCase()
  if ('path' in photo && !extensions.includes(ext)) throw new Error('Choose a photo or camera RAW file.')
  if ('url' in photo && !/^\/samples\/[\w-]+\.webp$/.test(photo.url)) throw new Error('Unknown sample.')
  const blob = 'file' in photo ? photo.file : 'path' in photo
    ? new Blob([await readFile(photo.path)]) : await (await fetch(photo.url, { signal })).blob()
  signal.throwIfAborted()
  if (rawExtensions.includes(ext)) {
    const raw = await developRaw(new Uint8Array(await blob.arrayBuffer()), signal, { long, maxTex, eightBit: cpu })
    try {
      return {
        source: { ...sourceOfDecoded(raw, long || maxTex), exif: raw.exif }, bitmap: raw.bitmap,
        label: raw.preview ? 'Camera preview only' : 'RAW',
      }
    } catch (error) {
      raw.bitmap.close()
      throw error
    }
  }
  const exif = readExif(await blob.slice(0, 393216).arrayBuffer())
  let bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  const { width: origW, height: origH } = bitmap
  const scale = Math.min(1, (long || maxTex) / Math.max(origW, origH))
  if (scale < 1) {
    const full = bitmap
    try {
      bitmap = await createImageBitmap(full, {
        resizeWidth: Math.max(1, Math.round(origW * scale)),
        resizeHeight: Math.max(1, Math.round(origH * scale)), resizeQuality: 'high',
      })
    } finally { full.close() }
  }
  return { source: { bitmap, origW, origH, w: bitmap.width, h: bitmap.height, exif }, bitmap, label: '' }
}

function cpuGrid({ w, h, bitmap }: Source): PixelGrid {
  const x = document.createElement('canvas').getContext('2d')!
  const k = 320 / Math.max(w, h)
  x.canvas.width = w = Math.max(8, Math.round(w * k))
  x.canvas.height = h = Math.max(8, Math.round(h * k))
  x.drawImage(bitmap, 0, 0, w, h)
  return { px: new Uint8Array(x.getImageData(0, 0, w, h).data.buffer), w, h }
}

// The preview is disposable. Full-resolution export reopens the original without a working cap.
export async function openPhoto(photo: Photo, signal: AbortSignal, full = false): Promise<OpenPhoto> {
  signal.throwIfAborted()
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', CTX_ATTRS)
  const maxTex = gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) as number : 4096
  const cpu = !gl
  const { source, bitmap, label } = await decode(photo, signal, full ? 0 : Math.min(maxTex, 2560), maxTex, cpu)
  const session = new EngineSession(source, undefined, canvas)
  const close = () => { session.dispose(); bitmap.close() }
  try {
    signal.throwIfAborted()
    const grid = cpu ? cpuGrid(source) : session.analysisGrid()
    Object.assign(source, { stats: computeStats(grid.px, grid.w, grid.h) })
    return { session, source, grid, cpu, label, close, context: canvas }
  } catch (error) {
    close()
    throw error
  }
}

export type MaskOverlayMode = 'off' | 'ruby' | 'bw' | 'outline'

export type PreviewOptions = {
  selectedMask?: number | null
  overlay?: MaskOverlayMode
  overlayColor?: readonly [number, number, number]
}

const RUBY_OVERLAY: readonly [number, number, number] = [237, 41, 33]

function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value)
}

function applyMaskOverlay(
  pixels: Uint8Array,
  width: number,
  height: number,
  mode: MaskOverlayMode,
  color: readonly [number, number, number],
) {
  if (mode === 'off') return
  if (mode === 'bw') {
    for (let i = 0; i < pixels.length; i += 4) {
      const a = pixels[i + 3]
      pixels[i] = a
      pixels[i + 1] = a
      pixels[i + 2] = a
    }
    return
  }
  if (mode === 'ruby') {
    const [r, g, b] = color
    for (let i = 0; i < pixels.length; i += 4) {
      const factor = (pixels[i + 3] / 255) * 0.55
      pixels[i] = clampByte(pixels[i] + (r - pixels[i]) * factor)
      pixels[i + 1] = clampByte(pixels[i + 1] + (g - pixels[i + 1]) * factor)
      pixels[i + 2] = clampByte(pixels[i + 2] + (b - pixels[i + 2]) * factor)
    }
    return
  }
  const stride = width * 4
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const a = pixels[i + 3]
      const ax = x + 1 < width ? pixels[i + 7] : a
      const ay = y + 1 < height ? pixels[i + stride + 3] : a
      const edge = Math.abs(ax - a) + Math.abs(ay - a) > 24
      if (edge) {
        pixels[i] = 255
        pixels[i + 1] = 255
        pixels[i + 2] = 255
      } else {
        const dim = 1 - (1 - a / 255) * 0.45
        pixels[i] = clampByte(pixels[i] * dim)
        pixels[i + 1] = clampByte(pixels[i + 1] * dim)
        pixels[i + 2] = clampByte(pixels[i + 2] * dim)
      }
    }
  }
}

export async function preview(photo: OpenPhoto, recipe: Recipe, long = 1440, options?: PreviewOptions) {
  const { session, source, cpu } = photo
  const [ow, oh] = outSize(source, recipe.geo)
  const scale = Math.min(1, long / Math.max(ow, oh))
  const w = Math.max(1, Math.round(ow * scale)), h = Math.max(1, Math.round(oh * scale))
  Object.assign(session.recipe, cloneRecipe(recipe))
  const selectedMask = options?.selectedMask ?? -1
  const overlay = options?.overlay ?? 'off'
  const showOverlay = !cpu && selectedMask >= 0 && overlay !== 'off'
  let canvas: HTMLCanvasElement
  if (cpu) canvas = session.render2D(w, h).after
  else {
    const pixels = await session.renderGLAsync(w, h, {
      scale,
      sel: showOverlay ? selectedMask : -1,
      seed: 0,
    })
    if (showOverlay) applyMaskOverlay(pixels, w, h, overlay, options?.overlayColor ?? RUBY_OVERLAY)
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
    canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const data = new Uint8ClampedArray(pixels.buffer as ArrayBuffer, pixels.byteOffset, pixels.length)
    canvas.getContext('2d')!.putImageData(new ImageData(data, w, h), 0, 0)
  }
  return composeFrame(canvas, recipe, { exif: source.exif })
}
