// Tiled export renderer and export sizing, ported from legacy index.html:7500-7620.
// The caller owns the decoded source and recipe; every renderTiled call creates its
// own EngineSession and releases it on every exit.
import { frameLayout } from './frame'
import { EngineSession, type Source } from './gl/engine'
import { outSize } from './math/geometry'
import type { Recipe } from './model/recipe'

export const EXPORT_TILE = 1536

export type Dims = [number, number]

export type ExportSize = {
  mode?: 'full' | 'long' | 'mp' | 'bytes'
  long?: number
  mp?: number
  mb?: number
}

export type SizeOptions = {
  size?: ExportSize
  long?: number
  layout?: 'pair' | 'split' | 'single'
  target?: 'post' | 'story'
  frame?: boolean
  cpu?: boolean
}

export type Tile = {
  tx: number
  ty: number
  x0: number
  y0: number
  tw: number
  th: number
  rx: number
  ry: number
  rw: number
  rh: number
  dx: number
  dy: number
  dw: number
  dh: number
  tile: [number, number, number, number]
}

export type TilePlan = {
  w: number
  h: number
  long: number
  T: number
  tile: number
  M: number
  margin: number
  one: boolean
  nx: number
  ny: number
  count: number
  tiles: Tile[]
}

export type RenderTileOptions = {
  force?: '8bit'
  sharp?: number
  signal?: AbortSignal
  onProgress?: (v: number) => void
  cpu?: boolean
}

// Legacy index.html:7520-7528. Tiles overlap by a margin so neighbourhood effects
// see the same pixels at every seam, then only the tile's core is blitted.
export function tilePlan(w: number, h: number): TilePlan {
  if (![w, h].every(n => Number.isInteger(n) && n > 0 && n <= 16384)) {
    throw new RangeError('Invalid export size. Choose a long edge of at most 16384 pixels.')
  }
  const long = Math.max(w, h)
  const T = EXPORT_TILE
  const M = Math.min(512, Math.max(48, Math.round(long * 0.06)))
  const one = w <= T + 2 * M && h <= T + 2 * M
  const nx = one ? 1 : Math.ceil(w / T)
  const ny = one ? 1 : Math.ceil(h / T)
  const tiles: Tile[] = []
  for (let ty = 0; ty < ny; ty++) {
    for (let tx = 0; tx < nx; tx++) {
      const x0 = one ? 0 : tx * T
      const y0 = one ? 0 : ty * T
      const tw = one ? w : Math.min(T, w - x0)
      const th = one ? h : Math.min(T, h - y0)
      const rx = Math.max(0, x0 - M)
      const ry = Math.max(0, y0 - M)
      const rw = Math.min(w, x0 + tw + M) - rx
      const rh = Math.min(h, y0 + th + M) - ry
      tiles.push({
        tx, ty, x0, y0, tw, th, rx, ry, rw, rh,
        dx: x0 - rx, dy: y0 - ry, dw: tw, dh: th,
        tile: [rx / w, ry / h, rw / w, rh / h],
      })
    }
  }
  return { w, h, long, T, tile: T, M, margin: M, one, nx, ny, count: tiles.length, tiles }
}

// Output size in original pixels. With both original dimensions known, crop
// and rotation are applied in that space so the long-edge downscale of the
// working texture cannot round an extra pixel in (3000 x 2001 stays 2001, not
// 2002). Without origH the legacy single width ratio is kept.
export function fullOutSize(source: Source, p: Recipe): Dims {
  if (source.origW && source.origH && (source.origW > source.w || source.origH > source.h)) {
    return outSize({ w: source.origW, h: source.origH }, p.geo)
  }
  const [ow, oh] = outSize(source, p.geo)
  const kx = source.origW && source.origW > source.w ? source.origW / source.w : 1
  return [Math.round(ow * kx), Math.round(oh * kx)]
}

// Legacy index.html:7591-7600.
export function exportDims(source: Source, p: Recipe, o: SizeOptions = {}): Dims {
  const [fw, fh] = fullOutSize(source, p)
  const full = Math.max(fw, fh)
  let long = full
  const sz = o.size || { mode: o.long ? 'long' : 'full', long: o.long }
  if (sz.mode === 'long' && sz.long) long = Math.min(full, sz.long)
  if (sz.mode === 'mp' && sz.mp) {
    long = Math.min(full, Math.round(Math.sqrt(sz.mp * 1e6 * Math.max(fw, fh) / Math.min(fw, fh))))
  }
  long = Math.min(long, o.cpu ? 4096 : 16384)
  const s = long / full
  return [Math.max(8, Math.round(fw * s)), Math.max(8, Math.round(fh * s))]
}

// Legacy index.html:7602-7609.
export function exportOutDims(source: Source, p: Recipe, o: SizeOptions = {}): Dims {
  if (o.target === 'post') return [1080, 1350]
  if (o.target === 'story') return [1080, 1920]
  const [w, h] = exportDims(source, p, o)
  if (o.layout === 'pair') return [w * 2 + Math.max(2, Math.round(w * 0.012)), h]
  if (o.frame === false || o.layout === 'split') return [w, h]
  const L = frameLayout(w, h, p.frame)
  return L ? [Math.round(L.W), Math.round(L.H)] : [w, h]
}

function abortError(): Error {
  const err = new Error('The operation was aborted.')
  err.name = 'AbortError'
  return err
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return
  throw signal.reason !== undefined ? signal.reason : abortError()
}

function yieldToPage(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0))
}

function snapshotRecipe(p: Recipe): Recipe {
  return structuredClone(p)
}

// Legacy index.html:7515-7538. Renders the full frame at w x h in overlapping
// tiles (or the synchronous CPU fallback), yielding between tiles so a long
// export keeps the page responsive. The recipe is snapshotted before any await.
export async function renderTiled(
  source: Source,
  p: Recipe,
  w: number,
  h: number,
  options: RenderTileOptions = {},
): Promise<HTMLCanvasElement> {
  const { force, sharp, signal, onProgress, cpu } = options
  throwIfAborted(signal)
  const recipe = snapshotRecipe(p)
  const session = new EngineSession(source, force)
  try {
    Object.assign(session.recipe, recipe)
    if (cpu) {
      const out = session.render2D(w, h, false).after
      throwIfAborted(signal)
      return out
    }

    const [ow] = outSize(source, recipe.geo)
    const plan = tilePlan(w, h)
    const long = plan.long
    const s = w / ow // output px per working-copy px, what the pipeline calls scale
    const cv = document.createElement('canvas')
    cv.width = w
    cv.height = h
    const x = cv.getContext('2d')
    if (!x) throw new Error('Not enough memory for this export. Choose a smaller size.')

    const render = (t: typeof plan.tiles[number]) => {
      const job = session.renderGLAsync(t.rw, t.rh, {
        scale: s,
        sel: -1,
        outSharp: [0, 0.4, 0.8, 1.3][sharp || 0],
        seed: 0,
        tile: t.tile,
        longPx: long,
      })
      job.catch(() => {}) // an abandoned tile (abort, dispose) must not be an unhandled rejection
      return job
    }
    let done = 0
    let next = render(plan.tiles[0])
    for (let k = 0; k < plan.tiles.length; k++) {
      const t = plan.tiles[k]
      throwIfAborted(signal)
      const pixels = await next
      throwIfAborted(signal)
      // Queue the next tile before this one's CPU work so the GPU never idles.
      // GL runs commands in order, so this tile's pixel buffer is already safe.
      if (k + 1 < plan.tiles.length) next = render(plan.tiles[k + 1])
      for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
      x.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer), t.rw, t.rh), t.rx, t.ry, t.dx, t.dy, t.dw, t.dh)
      done++
      onProgress?.(done / plan.tiles.length)
      throwIfAborted(signal)
      if (plan.tiles.length > 1) {
        await yieldToPage()
        throwIfAborted(signal)
      }
    }
    return cv
  } finally {
    session.dispose()
  }
}
