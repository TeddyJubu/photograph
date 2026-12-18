// Photograph headless WebGL2 harness entry point.
// Bundled by the CLI with Vite into an IIFE and executed inside Playwright.
// Imports Photograph's real engine modules through the `@photograph` alias so
// this file stays portable even when the skill is copied outside the repo.
import { autoLevel, focusScore, matchVibe } from '@photograph/engine/analysis/assist'
import { autoParams, computeStats, sceneGuess } from '@photograph/engine/analysis/enhance'
import type { PixelGrid } from '@photograph/engine/analysis/mask-grid'
import { setMaskEdge } from '@photograph/engine/analysis/refinement'
import type { Exif } from '@photograph/engine/exif'
import { readExif } from '@photograph/engine/exif'
import { composePair, renderExport, type ExportOptions } from '@photograph/engine/export'
import { EngineSession, type Source } from '@photograph/engine/gl/engine'
import { CTX_ATTRS } from '@photograph/engine/gl/pipeline'
import { geoMatrix, m3ap, outSize } from '@photograph/engine/math/geometry'
import { insertLayerComponent } from '@photograph/engine/model/layers'
import { MASK_RES, MAX_MASKS, newRecipe, type Mask, type MaskOp, type Recipe } from '@photograph/engine/model/recipe'
import { developRaw } from '@photograph/engine/raw/decoder'
import { sourceOfDecoded } from '@photograph/engine/raw/source'
import { extensions, rawExtensions } from '@photograph/photos'
import { sanitizeRecipe, serializeSidecar, tryParseSidecar } from '@photograph/storage/sidecar'

type MaskOverlayMode = 'ruby' | 'bw' | 'outline'
type OutFormat = 'png' | 'jpg' | 'webp'

type DecodedPhoto = {
  session: EngineSession
  source: Source & { exif?: Exif }
  bitmap: ImageBitmap
  grid: PixelGrid
  cpu: boolean
  label: string
  origW: number
  origH: number
  w: number
  h: number
  close(): void
}

type ParsedEdits = {
  recipe: Recipe
  rating: number
  flag: number
  label: string
  format: 'sidecar-v1' | 'sidecar-v2' | 'bare-recipe' | 'none'
}

let authToken = ''
const PHOTO_CACHE = new Map<string, DecodedPhoto>()
const MAX_PHOTO_CACHE = 3

function setToken(args: { token?: string }): void {
  authToken = typeof args.token === 'string' ? args.token : ''
}

function withToken(url: string): string {
  if (!authToken) return url
  return url + (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(authToken)
}

function disposeDecoded(dec: DecodedPhoto): void {
  dec.session.dispose()
  dec.bitmap.close()
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function round(v: number, digits = 4): number {
  if (!Number.isFinite(v)) return 0
  const k = 10 ** digits
  return Math.round(v * k) / k || 0
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function sanitizeRating(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0
  return Math.min(5, Math.max(0, Math.round(v)))
}

function sanitizeFlag(v: unknown): number {
  return v === 1 ? 1 : v === -1 ? -1 : 0
}

function sanitizeLabel(v: unknown): string {
  return typeof v === 'string' && ['', 'red', 'amber', 'green', 'blue', 'purple'].includes(v) ? v : ''
}

function parseEditsInput(input: unknown): ParsedEdits {
  if (input == null) return { recipe: newRecipe(), rating: 0, flag: 0, label: '', format: 'none' }
  if (!isRecord(input)) throw new Error('Recipe must be a JSON object.')
  if ('recipe' in input) {
    const parsed = tryParseSidecar(JSON.stringify(input))
    if (!parsed) throw new Error('Invalid Photograph sidecar: expected an owned app, v 1 or 2, and a recipe object.')
    return { ...parsed, format: input.v === 1 ? 'sidecar-v1' : 'sidecar-v2' }
  }
  const recipe = sanitizeRecipe(input)
  return {
    recipe,
    rating: sanitizeRating(input.rating),
    flag: sanitizeFlag(input.flag),
    label: sanitizeLabel(input.label),
    format: 'bare-recipe',
  }
}

async function loadRecipeArg(hasRecipe: boolean): Promise<unknown | null> {
  if (!hasRecipe) return null
  const res = await fetch(withToken('/recipe'), { cache: 'no-store' })
  if (!res.ok) throw new Error(`Could not read recipe file (HTTP ${res.status}).`)
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`Recipe file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function cpuGrid({ w, h, bitmap }: Source): PixelGrid {
  const x = document.createElement('canvas').getContext('2d')!
  const k = 320 / Math.max(w, h)
  x.canvas.width = w = Math.max(8, Math.round(w * k))
  x.canvas.height = h = Math.max(8, Math.round(h * k))
  x.drawImage(bitmap, 0, 0, w, h)
  return { px: new Uint8Array(x.getImageData(0, 0, w, h).data.buffer), w, h }
}

// Mirrors src/engine/open.ts openPhoto()/decode() without the Tauri fs import.
async function openDecoded(
  photoUrl: string,
  extInput: string | undefined,
  opts: { full?: boolean; long?: number } = {},
  cacheKey?: string | null,
): Promise<DecodedPhoto> {
  if (cacheKey) {
    const cached = PHOTO_CACHE.get(cacheKey)
    if (cached) {
      // Refresh LRU order.
      PHOTO_CACHE.delete(cacheKey)
      PHOTO_CACHE.set(cacheKey, cached)
      return cached
    }
  }
  const ext = (extInput || '').toLowerCase()
  if (!extensions.includes(ext)) {
    throw new Error(`Unsupported photo type ".${ext || '?'}" — choose a supported photo or camera RAW file.`)
  }
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', CTX_ATTRS)
  const maxTex = gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096 : 4096
  const cpu = !gl
  const full = !!opts.full
  const requestLong = full ? 0 : Math.min(maxTex, Math.max(16, Math.floor(opts.long || 1280)))
  const res = await fetch(withToken(photoUrl), { cache: 'no-store' })
  if (!res.ok) throw new Error(`Could not load photo (HTTP ${res.status}).`)
  const blob = await res.blob()
  const signal = new AbortController().signal
  let source: Source & { exif?: Exif }
  let bitmap: ImageBitmap
  let label = ''
  if (rawExtensions.includes(ext)) {
    // Keep the existing RAW quality floor (2560) while honoring larger requests.
    const rawLong = full ? 0 : Math.min(maxTex, Math.max(2560, requestLong))
    const raw = await developRaw(new Uint8Array(await blob.arrayBuffer()), signal, { long: rawLong, maxTex, eightBit: cpu })
    try {
      source = { ...sourceOfDecoded(raw, rawLong || maxTex), exif: raw.exif }
      bitmap = raw.bitmap
      label = raw.preview ? 'Camera preview only' : 'RAW'
    } catch (error) {
      raw.bitmap.close()
      throw error
    }
  } else {
    const exif = readExif(await blob.slice(0, 393216).arrayBuffer())
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
    const origW = bitmap.width
    const origH = bitmap.height
    const scale = Math.min(1, (requestLong || maxTex) / Math.max(origW, origH))
    if (scale < 1) {
      const fullBitmap = bitmap
      try {
        bitmap = await createImageBitmap(fullBitmap, {
          resizeWidth: Math.max(1, Math.round(origW * scale)),
          resizeHeight: Math.max(1, Math.round(origH * scale)),
          resizeQuality: 'high',
        })
      } finally {
        fullBitmap.close()
      }
    }
    source = { bitmap, origW, origH, w: bitmap.width, h: bitmap.height, exif }
  }
  const session = new EngineSession(source, undefined, canvas)
  try {
    const grid = cpu ? cpuGrid(source) : session.analysisGrid()
    Object.assign(source, { stats: computeStats(grid.px, grid.w, grid.h) })
    const dec: DecodedPhoto = {
      session,
      source,
      bitmap,
      grid,
      cpu,
      label,
      origW: source.origW ?? source.w,
      origH: source.origH ?? source.h,
      w: source.w,
      h: source.h,
      close() {
        if (cacheKey) return
        disposeDecoded(dec)
      },
    }
    if (cacheKey) {
      PHOTO_CACHE.set(cacheKey, dec)
      while (PHOTO_CACHE.size > MAX_PHOTO_CACHE) {
        const oldest = PHOTO_CACHE.keys().next().value as string | undefined
        if (oldest == null) break
        const evicted = PHOTO_CACHE.get(oldest)
        PHOTO_CACHE.delete(oldest)
        if (evicted) disposeDecoded(evicted)
      }
    }
    return dec
  } catch (error) {
    session.dispose()
    bitmap.close()
    throw error
  }
}

function pixelsToCanvas(px: Uint8Array, w: number, h: number, opaque = true): HTMLCanvasElement {
  if (opaque) for (let i = 3; i < px.length; i += 4) px[i] = 255
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas context unavailable.')
  const data = new Uint8ClampedArray(px.buffer as ArrayBuffer, px.byteOffset, px.length)
  ctx.putImageData(new ImageData(data, w, h), 0, 0)
  return canvas
}

function normalizeFormat(fmt: string | undefined): OutFormat {
  const f = (fmt || 'png').toLowerCase()
  if (f === 'jpg' || f === 'jpeg') return 'jpg'
  if (f === 'webp') return 'webp'
  return 'png'
}

async function encodeCanvas(canvas: HTMLCanvasElement, fmt: OutFormat, q = 0.92): Promise<Blob> {
  const mime = fmt === 'jpg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png'
  const blob = await new Promise<Blob | null>(resolve =>
    canvas.toBlob(resolve, mime, fmt === 'png' ? undefined : clamp(q, 0.05, 1)),
  )
  if (!blob || !blob.size) throw new Error(`Could not encode ${fmt} image.`)
  if (blob.type !== mime) {
    if (fmt === 'webp') {
      throw new Error('WebP encoding is not supported by this browser engine (it returned ' + (blob.type || 'unknown') + '). Use .jpg or .png instead.')
    }
    throw new Error(`Could not encode ${fmt} image (browser returned ${blob.type || 'unknown'}).`)
  }
  return blob
}

async function uploadBlob(key: string, blob: Blob): Promise<void> {
  const res = await fetch(withToken('/__upload?key=' + encodeURIComponent(key)), {
    method: 'POST',
    headers: { 'content-type': blob.type || 'application/octet-stream' },
    body: blob,
  })
  if (!res.ok) throw new Error(`Could not upload output bytes (HTTP ${res.status}).`)
}

async function uploadText(key: string, text: string): Promise<void> {
  const res = await fetch(withToken('/__upload?key=' + encodeURIComponent(key)), {
    method: 'POST',
    headers: { 'content-type': 'text/plain;charset=utf-8' },
    body: text,
  })
  if (!res.ok) throw new Error(`Could not upload output text (HTTP ${res.status}).`)
}

function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value)
}

// Exact copy of applyMaskOverlay from src/engine/open.ts (not exported there).
function applyMaskOverlay(
  pixels: Uint8Array,
  width: number,
  height: number,
  mode: MaskOverlayMode,
  color: readonly [number, number, number] = [237, 41, 33],
) {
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

// CPU fallback for mask overlays when WebGL2 is unavailable.
function applyCpuMaskOverlay(
  px: Uint8Array,
  w: number,
  h: number,
  recipe: Recipe,
  source: Source,
  index: number,
  mode: MaskOverlayMode,
) {
  const mask = recipe.masks[index]
  const raster = mask?.raster
  const alpha = new Uint8Array(w * h)
  if (raster && raster.length === MASK_RES * MASK_RES) {
    const R = MASK_RES
    const M = geoMatrix(source, recipe.geo)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [sx, sy] = m3ap(M, (x + 0.5) / w, (y + 0.5) / h)
        let a = 0
        if (sx >= 0 && sx <= 1 && sy >= 0 && sy <= 1) {
          const ix = Math.min(R - 1, Math.max(0, Math.floor(sx * R)))
          const iy = Math.min(R - 1, Math.max(0, Math.floor(sy * R)))
          a = raster[iy * R + ix]
        }
        if (mask?.invert) a = 255 - a
        alpha[y * w + x] = a
      }
    }
  }
  for (let i = 0; i < w * h; i++) px[i * 4 + 3] = alpha[i]
  applyMaskOverlay(px, w, h, mode, [237, 41, 33])
}

function applyClipOverlay(px: Uint8Array) {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i]
    const g = px[i + 1]
    const b = px[i + 2]
    if (r >= 253 || g >= 253 || b >= 253) {
      px[i] = 255
      px[i + 1] = 0
      px[i + 2] = 0
    } else if (r <= 2 || g <= 2 || b <= 2) {
      px[i] = 0
      px[i + 1] = 225
      px[i + 2] = 255
    }
  }
}

function applyInspectClipping(px: Uint8Array) {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i]
    const g = px[i + 1]
    const b = px[i + 2]
    const mx = Math.max(r, g, b)
    const mn = Math.min(r, g, b)
    if (mx >= 252) {
      px[i] = 255
      px[i + 1] = 0
      px[i + 2] = 0
    } else if (mn <= 3) {
      px[i] = 0
      px[i + 1] = 90
      px[i + 2] = 255
    } else {
      px[i] = Math.round(r * 0.32)
      px[i + 1] = Math.round(g * 0.32)
      px[i + 2] = Math.round(b * 0.32)
    }
    px[i + 3] = 255
  }
}

function exactClipping(px: Uint8Array, w: number, h: number) {
  const n = w * h
  let r0 = 0, r1 = 0, g0 = 0, g1 = 0, b0 = 0, b1 = 0, y0 = 0, y1 = 0
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2]
    if (r === 0) r0++
    else if (r === 255) r1++
    if (g === 0) g0++
    else if (g === 255) g1++
    if (b === 0) b0++
    else if (b === 255) b1++
    const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)
    if (y === 0) y0++
    else if (y === 255) y1++
  }
  const pct = (c: number) => round((c / n) * 100, 4)
  return {
    r: { zeroPct: pct(r0), fullPct: pct(r1) },
    g: { zeroPct: pct(g0), fullPct: pct(g1) },
    b: { zeroPct: pct(b0), fullPct: pct(b1) },
    luma: { zeroPct: pct(y0), fullPct: pct(y1) },
  }
}

function renderMetrics(px: Uint8Array, w: number, h: number) {
  const n = w * h
  const hist = new Uint32Array(256)
  let sum = 0
  let rs = 0, gs = 0, bs = 0, rh = 0, gh = 0, bh = 0
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2]
    const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)
    hist[y]++
    sum += y
    if (r <= 2) rs++
    else if (r >= 253) rh++
    if (g <= 2) gs++
    else if (g >= 253) gh++
    if (b <= 2) bs++
    else if (b >= 253) bh++
  }
  const pct = (p: number) => {
    const t = n * p
    let acc = 0
    for (let i = 0; i < 256; i++) {
      acc += hist[i]
      if (acc >= t) return i / 255
    }
    return 1
  }
  const p = (v: number) => round(v, 4)
  const pc = (c: number) => round((c / n) * 100, 3)
  return {
    percentiles: {
      p01: p(pct(0.01)), p05: p(pct(0.05)), p10: p(pct(0.1)), p25: p(pct(0.25)), p50: p(pct(0.5)),
      p75: p(pct(0.75)), p90: p(pct(0.9)), p95: p(pct(0.95)), p99: p(pct(0.99)),
    },
    meanLuma: p(sum / n / 255),
    clip: {
      r: { shadowPct: pc(rs), highlightPct: pc(rh) },
      g: { shadowPct: pc(gs), highlightPct: pc(gh) },
      b: { shadowPct: pc(bs), highlightPct: pc(bh) },
    },
    focusScore: round(focusScore({ px, w, h }), 2),
  }
}

function rasterCover(raster: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < raster.length; i++) sum += raster[i]
  return sum / (raster.length * 255)
}

async function inspectPhoto(args: {
  photoExt?: string
  hasRecipe?: boolean
  long?: number
  masks?: boolean
  photoKey?: string | null
  originalKey?: string | null
  clippingKey?: string | null
  token?: string
}) {
  setToken(args)
  const long = clamp(Math.round(args.long ?? 1280), 16, 16384)
  const cacheKey = args.photoKey ? `${args.photoKey}|${long}` : null
  const dec = await openDecoded('/photo', args.photoExt, { long }, cacheKey)
  try {
    const input = parseEditsInput(await loadRecipeArg(!!args.hasRecipe))
    const { session, source, grid, cpu } = dec
    const stats = (source.stats as ReturnType<typeof computeStats> | undefined) ?? computeStats(grid.px, grid.w, grid.h)
    const scene = sceneGuess(stats)
    const auto = autoParams(stats)
    const level = autoLevel(grid)
    const focus = focusScore(grid)
    const { hist: _hist, ...statsReport } = stats
    const clipping = exactClipping(grid.px, grid.w, grid.h)
    let masks: Record<string, { cover: number; ym?: number }> | null = null
    if (args.masks) {
      masks = {}
      for (const kind of ['sky', 'subject', 'skin'] as const) {
        const d = session.detectMask(kind)
        masks[kind] = d.ym != null ? { cover: round(d.cover, 4), ym: round(d.ym, 4) } : { cover: round(d.cover, 4) }
      }
    }
    let outputs: { width: number; height: number } | null = null
    if (args.originalKey || args.clippingKey) {
      Object.assign(session.recipe, input.recipe)
      const [ow, oh] = outSize(source, input.recipe.geo)
      const scale = Math.min(1, long / Math.max(ow, oh))
      const w = Math.max(1, Math.round(ow * scale))
      const h = Math.max(1, Math.round(oh * scale))
      let px: Uint8Array
      if (cpu) {
        const c = session.render2D(w, h).after
        const d = c.getContext('2d')!.getImageData(0, 0, w, h).data
        px = new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice()
      } else {
        px = session.renderGL(w, h, { scale, sel: -1, seed: 0 })
      }
      for (let i = 3; i < px.length; i += 4) px[i] = 255
      if (args.originalKey) {
        const canvas = pixelsToCanvas(px, w, h, false)
        await uploadBlob(args.originalKey, await encodeCanvas(canvas, 'png'))
      }
      if (args.clippingKey) {
        const cp = new Uint8Array(px)
        applyInspectClipping(cp)
        const canvas = pixelsToCanvas(cp, w, h, false)
        await uploadBlob(args.clippingKey, await encodeCanvas(canvas, 'png'))
      }
      outputs = { width: w, height: h }
    }
    return {
      size: {
        width: dec.origW,
        height: dec.origH,
        previewWidth: dec.w,
        previewHeight: dec.h,
        origWidth: dec.origW,
        origHeight: dec.origH,
      },
      cpu,
      label: dec.label,
      exif: source.exif ?? null,
      stats: statsReport,
      scene,
      auto,
      autoLevel: level,
      focusScore: round(focus, 2),
      clipping,
      masks,
      outputs,
    }
  } finally {
    dec.close()
  }
}

async function renderPhoto(args: {
  photoExt?: string
  hasRecipe?: boolean
  long?: number
  clip?: boolean
  maskOverlay?: { index: number; mode: MaskOverlayMode } | null
  pair?: 'pair' | 'split' | null
  crop100?: { u: number; v: number; size: number } | null
  uploadKey: string
  outFormat?: string
  photoKey?: string | null
  token?: string
}) {
  setToken(args)
  const long = clamp(Math.round(args.long ?? 1280), 16, 16384)
  const crop = args.crop100 ?? null
  const cacheKey = !crop && args.photoKey ? `${args.photoKey}|${long}` : null
  const dec = await openDecoded('/photo', args.photoExt, crop ? { full: true } : { long }, cacheKey)
  try {
    const input = parseEditsInput(await loadRecipeArg(!!args.hasRecipe))
    const recipe = input.recipe
    const { session, source, cpu } = dec
    let sel = -1
    let overlayMode: MaskOverlayMode | null = null
    if (args.maskOverlay) {
      const { index, mode } = args.maskOverlay
      if (!Number.isInteger(index) || index < 0 || index >= recipe.masks.length) {
        throw new Error(`Mask index ${index} is out of range (recipe has ${recipe.masks.length} mask${recipe.masks.length === 1 ? '' : 's'}).`)
      }
      if (mode !== 'ruby' && mode !== 'bw' && mode !== 'outline') {
        throw new Error(`Unknown mask overlay mode "${mode}" (use ruby, bw, or outline).`)
      }
      sel = index
      overlayMode = mode
    }
    const layout = args.pair ?? null
    const renderRegion = (r: Recipe, selIdx: number): { px: Uint8Array; w: number; h: number; cropInfo?: Record<string, number> } => {
      Object.assign(session.recipe, r)
      if (crop) {
        const [ow, oh] = outSize(source, r.geo)
        const size = Math.max(16, Math.round(crop.size || 512))
        const cw = Math.min(size, ow)
        const ch = Math.min(size, oh)
        const u = clamp(crop.u, 0, 1)
        const v = clamp(crop.v, 0, 1)
        const x0 = Math.max(0, Math.min(ow - cw, Math.round(u * ow - cw / 2)))
        const y0 = Math.max(0, Math.min(oh - ch, Math.round(v * oh - ch / 2)))
        const cropInfo = { x: x0, y: y0, width: cw, height: ch, frameWidth: ow, frameHeight: oh }
        if (cpu) {
          const full = session.render2D(ow, oh).after
          const c = document.createElement('canvas')
          c.width = cw
          c.height = ch
          const ctx = c.getContext('2d')!
          ctx.drawImage(full, x0, y0, cw, ch, 0, 0, cw, ch)
          const d = ctx.getImageData(0, 0, cw, ch).data
          return { px: new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice(), w: cw, h: ch, cropInfo }
        }
        const px = session.renderGL(cw, ch, {
          scale: 1,
          sel: selIdx,
          seed: 0,
          tile: [x0 / ow, y0 / oh, cw / ow, ch / oh],
          longPx: Math.max(ow, oh),
          outSharp: 0,
        })
        return { px, w: cw, h: ch, cropInfo }
      }
      const [ow, oh] = outSize(source, r.geo)
      const scale = Math.min(1, long / Math.max(ow, oh))
      const w = Math.max(1, Math.round(ow * scale))
      const h = Math.max(1, Math.round(oh * scale))
      if (cpu) {
        const c = session.render2D(w, h).after
        const d = c.getContext('2d')!.getImageData(0, 0, w, h).data
        return { px: new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice(), w, h }
      }
      const px = session.renderGL(w, h, { scale, sel: selIdx, seed: 0 })
      return { px, w, h }
    }
    const after = renderRegion(recipe, sel)
    const metrics = renderMetrics(after.px, after.w, after.h)
    const afterPx = new Uint8Array(after.px)
    if (sel >= 0 && overlayMode) {
      if (cpu) applyCpuMaskOverlay(afterPx, after.w, after.h, recipe, source, sel, overlayMode)
      else applyMaskOverlay(afterPx, after.w, after.h, overlayMode, [237, 41, 33])
    }
    if (args.clip) applyClipOverlay(afterPx)
    for (let i = 3; i < afterPx.length; i += 4) afterPx[i] = 255
    let outCanvas = pixelsToCanvas(afterPx, after.w, after.h, false)
    if (layout) {
      const beforeRecipe = Object.assign(newRecipe(), { geo: recipe.geo, spots: recipe.spots })
      const before = renderRegion(beforeRecipe, -1)
      for (let i = 3; i < before.px.length; i += 4) before.px[i] = 255
      const beforeCanvas = pixelsToCanvas(before.px, before.w, before.h, false)
      outCanvas = composePair(outCanvas, beforeCanvas, layout)
    }
    const fmt = normalizeFormat(args.outFormat)
    await uploadBlob(args.uploadKey, await encodeCanvas(outCanvas, fmt, 0.92))
    return {
      width: outCanvas.width,
      height: outCanvas.height,
      glMode: cpu ? 'cpu2d' : (session.glMode ?? null),
      rawActive: cpu ? false : session.rawActive,
      cpu,
      label: dec.label,
      ...metrics,
      crop: after.cropInfo ?? null,
      pair: layout,
      clipOverlay: !!args.clip,
      maskOverlay: args.maskOverlay ?? null,
    }
  } finally {
    dec.close()
  }
}

async function autoMask(args: {
  photoExt?: string
  hasRecipe?: boolean
  kind: 'sky' | 'subject' | 'skin' | 'background' | 'object'
  point?: [number, number] | null
  refine?: boolean
  edgeShift?: number | null
  edgeFeather?: number | null
  op?: MaskOp | null
  group?: number | null
  name?: string | null
  recipeUploadKey: string
  overlayKey?: string | null
  photoKey?: string | null
  token?: string
}) {
  setToken(args)
  const maskLong = 1280
  const cacheKey = args.photoKey ? `${args.photoKey}|${maskLong}` : null
  const dec = await openDecoded('/photo', args.photoExt, { long: maskLong }, cacheKey)
  try {
    const input = parseEditsInput(await loadRecipeArg(!!args.hasRecipe))
    const { session, source, cpu } = dec
    const hasOp = args.op != null
    const hasGroup = args.group != null
    if (hasOp !== hasGroup) throw new Error('Both --op and --group must be provided together.')
    if (hasOp && args.op !== 'add' && args.op !== 'sub' && args.op !== 'int') {
      throw new Error('--op must be one of add, sub, int.')
    }
    if (hasGroup && !Number.isInteger(args.group)) throw new Error('--group must be an integer mask index.')
    if (input.recipe.masks.length >= MAX_MASKS) throw new Error(`Maximum of ${MAX_MASKS} masks reached.`)
    Object.assign(session.recipe, input.recipe)
    session.recipe.masks = input.recipe.masks.slice()
    const kind = args.kind
    if (!['sky', 'subject', 'skin', 'background', 'object'].includes(kind)) {
      throw new Error(`Unsupported mask kind "${kind}" (use sky, subject, skin, background, or object).`)
    }
    let mask: Mask | null = null
    if (kind === 'object') {
      if (!Array.isArray(args.point) || args.point.length !== 2 || !Number.isFinite(args.point[0]) || !Number.isFinite(args.point[1])) {
        throw new Error('--point <u,v> is required for --kind object.')
      }
      mask = session.selectObject(clamp(args.point[0], 0, 1), clamp(args.point[1], 0, 1))
      if (!mask) throw new Error('Object selection found no distinct object at that point (or mask limit reached).')
    } else {
      mask = session.addAutoMask(kind, { refine: !!args.refine })
      if (!mask) {
        const detKind = kind === 'background' ? 'subject' : kind
        const det = session.detectMask(detKind)
        if (kind === 'background') {
          throw new Error(`No background subject found (coverage ${round(det.cover, 4)} below 0.03).`)
        }
        const threshold = kind === 'skin' ? 0.003 : 0.01
        throw new Error(`No ${kind} detected (coverage ${round(det.cover, 4)} below ${threshold}).`)
      }
    }
    let index = session.recipe.masks.indexOf(mask)
    if (hasOp && hasGroup) {
      const without = session.recipe.masks.filter((_, i) => i !== index)
      const inserted = insertLayerComponent(without, args.group as number, mask, args.op as MaskOp)
      if (!inserted) throw new Error(`Could not insert mask component into group ${args.group}.`)
      session.recipe.masks = inserted.masks
      index = inserted.newIndex
      mask = inserted.masks[index]
    }
    if (args.edgeShift != null || args.edgeFeather != null) {
      const shift = args.edgeShift != null ? Number(args.edgeShift) : (mask.edgeShift ?? 0)
      const feather = args.edgeFeather != null ? Number(args.edgeFeather) : (mask.edgeFeather ?? 0)
      if (!Number.isFinite(shift) || !Number.isFinite(feather)) throw new Error('Edge shift and feather must be numbers.')
      if (!mask.raster) throw new Error('Edge adjustments require a raster mask.')
      setMaskEdge(mask, shift, feather)
    }
    if (!mask.raster) throw new Error('Mask has no raster data.')
    for (const m of session.recipe.masks) {
      if (m.raster && !m.base) m.base = new Uint8Array(m.raster)
    }
    if (args.name != null && String(args.name).trim()) mask.name = String(args.name).trim().slice(0, 40)
    const sidecarText = serializeSidecar({
      recipe: session.recipe,
      rating: input.rating,
      flag: input.flag,
      label: input.label,
    })
    await uploadText(args.recipeUploadKey, sidecarText)
    let overlayOut: string | null = null
    if (args.overlayKey) {
      const [ow, oh] = outSize(source, session.recipe.geo)
      const scale = Math.min(1, 1024 / Math.max(ow, oh))
      const w = Math.max(1, Math.round(ow * scale))
      const h = Math.max(1, Math.round(oh * scale))
      let px: Uint8Array
      if (cpu) {
        const c = session.render2D(w, h).after
        const d = c.getContext('2d')!.getImageData(0, 0, w, h).data
        px = new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice()
        applyCpuMaskOverlay(px, w, h, session.recipe, source, index, 'ruby')
      } else {
        px = session.renderGL(w, h, { scale, sel: index, seed: 0 })
        applyMaskOverlay(px, w, h, 'ruby', [237, 41, 33])
      }
      for (let i = 3; i < px.length; i += 4) px[i] = 255
      const canvas = pixelsToCanvas(px, w, h, false)
      await uploadBlob(args.overlayKey, await encodeCanvas(canvas, 'png'))
      overlayOut = args.overlayKey
    }
    const parsed = tryParseSidecar(sidecarText)!
    const saved = parsed.recipe.masks[index]
    return {
      maskIndex: index,
      kind,
      cover: round(mask.raster ? rasterCover(mask.raster) : 0, 4),
      totalMasks: parsed.recipe.masks.length,
      mask: {
        type: saved?.type ?? null,
        name: saved?.name ?? null,
        refined: !!saved?.refined,
        edgeShift: saved?.edgeShift ?? 0,
        edgeFeather: saved?.edgeFeather ?? 0,
        invert: !!saved?.invert,
        op: saved?.op ?? null,
        hasRaster: !!saved?.raster,
        hasBase: !!saved?.base,
      },
      overlayOut,
    }
  } finally {
    dec.close()
  }
}

async function matchVibePhoto(args: {
  refExt?: string
  targetExt?: string
  hasRecipe?: boolean
  recipeUploadKey: string
  photoKey?: string | null
  refKey?: string | null
  token?: string
}) {
  setToken(args)
  const ref = await openDecoded('/ref-photo', args.refExt, { long: 1280 }, args.refKey ? `${args.refKey}|1280` : null)
  let target: DecodedPhoto | null = null
  try {
    target = await openDecoded('/photo', args.targetExt, { long: 1280 }, args.photoKey ? `${args.photoKey}|1280` : null)
    const input = parseEditsInput(await loadRecipeArg(!!args.hasRecipe))
    const next = matchVibe(ref.grid, target.grid, input.recipe)
    const sidecarText = serializeSidecar({
      recipe: next,
      rating: input.rating,
      flag: input.flag,
      label: input.label,
    })
    await uploadText(args.recipeUploadKey, sidecarText)
    const parsed = tryParseSidecar(sidecarText)!
    const r = parsed.recipe
    return {
      ref: { width: ref.w, height: ref.h, origWidth: ref.origW, origHeight: ref.origH },
      target: { width: target.w, height: target.h, origWidth: target.origW, origHeight: target.origH },
      look: r.look,
      lookAmt: r.lookAmt,
      saturation: r.saturation,
      vibrance: r.vibrance,
      grain: r.grain,
      grainSize: r.grainSize,
      grainRough: r.grainRough,
      vignette: r.vignette,
      curve: r.curve,
      grade: r.grade,
      hsl: r.hsl,
      masks: r.masks.length,
      spots: r.spots.length,
    }
  } finally {
    ref.close()
    target?.close()
  }
}

async function exportPhoto(args: {
  photoExt?: string
  hasRecipe?: boolean
  fmt?: string
  q?: number
  long?: number | null
  sharp?: number
  target?: 'post' | 'story' | null
  layout?: 'pair' | 'split' | null
  exif?: boolean
  frame?: boolean
  uploadKey: string
  token?: string
}) {
  setToken(args)
  const dec = await openDecoded('/photo', args.photoExt, { full: true })
  try {
    const input = parseEditsInput(await loadRecipeArg(!!args.hasRecipe))
    const fmt = normalizeFormat(args.fmt)
    const options: ExportOptions = {
      fmt,
      q: clamp(Math.round(args.q ?? 92), 1, 100),
      sharp: clamp(Math.round(args.sharp ?? 0), 0, 3),
      exif: args.exif !== false,
      frame: args.frame !== false,
      cpu: dec.cpu,
    }
    if (args.long != null && Number.isFinite(args.long) && args.long > 0) options.long = Math.round(args.long)
    if (args.target) options.target = args.target
    if (args.layout) options.layout = args.layout
    const result = await renderExport(dec.source, input.recipe, options)
    if (result.fmt !== fmt) {
      if (fmt === 'webp') {
        throw new Error('WebP export is not supported by this browser engine (it produced ' + result.fmt + '). Use --fmt jpg or png instead.')
      }
      throw new Error(`Requested ${fmt} export but the browser engine produced ${result.fmt}.`)
    }
    await uploadBlob(args.uploadKey, result.blob)
    return {
      fmt: result.fmt,
      width: result.w,
      height: result.h,
      bytes: result.blob.size,
      rawActive: !!dec.source.raw,
      cpu: dec.cpu,
      label: dec.label,
      source: { width: dec.w, height: dec.h, origWidth: dec.origW, origHeight: dec.origH },
    }
  } finally {
    dec.close()
  }
}

const photographSkill = {
  inspectPhoto,
  renderPhoto,
  autoMask,
  matchVibePhoto,
  exportPhoto,
}

export { inspectPhoto, renderPhoto, autoMask, matchVibePhoto, exportPhoto }
export default photographSkill

declare global {
  interface Window {
    photographSkill: typeof photographSkill
  }
}

if (typeof window !== 'undefined') window.photographSkill = photographSkill
