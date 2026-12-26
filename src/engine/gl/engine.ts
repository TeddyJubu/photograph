import { skinMask, skyMask, subjectMask } from '../analysis/detectors'
import { proxyPlanes, upsampleMask, type PixelGrid, type ProxyPlanes } from '../analysis/mask-grid'
import { refinePlanes, refineRaster, type RefineOptions, type RefinePlanes } from '../analysis/refinement'
import { growRegion, type Box, type Point } from '../analysis/region'
import { clamp, ToneLut } from '../math/color'
import { geoMatrix, m3ap } from '../math/geometry'
import { MASK_RES, MAX_MASKS, newMask, newRecipe, type Mask } from '../model/recipe'
import type { RawSource } from '../raw/source'
import { cpuRender } from './fallback2d'
import { createPipeline, type Pipeline, type ViewOptions } from './pipeline'
import { buildUniforms, type RenderOptions } from './uniforms'

export type Source = {
  readonly bitmap: CanvasImageSource
  readonly raw?: RawSource
  readonly w: number
  readonly h: number
  readonly origW?: number
  readonly origH?: number
  readonly stats?: { readonly p50: number, readonly air?: readonly number[] }
}

type Detector = 'sky' | 'subject' | 'skin'
type Detection = { raster: Uint8Array; cover: number; ym?: number }

// One session per preview, thumbnail or export. The caller owns the read-only source.
export class EngineSession {
  readonly recipe = newRecipe()
  private readonly lut = new ToneLut()
  private pipeline?: ReturnType<typeof createPipeline>
  private proxy?: ProxyPlanes
  private guide?: RefinePlanes
  private lost = false
  private disposed = false

  constructor(
    readonly source: Source,
    private readonly force?: '8bit',
    private canvas?: HTMLCanvasElement,
  ) {}

  get glMode() {
    return this.pipeline?.mode
  }

  get rawActive() {
    return this.pipeline?.rawActive ?? false
  }

  private clearSource() {
    this.pipeline = undefined
    this.proxy = undefined
    this.guide = undefined
  }

  private onLost = (event: Event) => {
    event.preventDefault()
    this.lost = true
    // WebGL invalidates every handle. Re-upload from the retained source on the next render.
    this.clearSource()
  }

  private onRestored = () => {
    this.lost = false
  }

  private gpu() {
    if (this.disposed) throw new Error('Engine session is disposed.')
    if (this.lost) throw new Error('WebGL context is lost.')
    const { bitmap } = this.source
    if (bitmap instanceof SVGImageElement) throw new Error('Rasterize SVG images before WebGL upload.')
    if (!this.pipeline) {
      const canvas = this.canvas ??= document.createElement('canvas')
      canvas.addEventListener('webglcontextlost', this.onLost)
      canvas.addEventListener('webglcontextrestored', this.onRestored)
      this.pipeline = createPipeline(canvas, this.force)
    }
    return { pipeline: this.pipeline, bitmap }
  }

  // Legacy setProxy and sourcePixels sample the uncropped source, never an edited frame.
  private sourcePixels(long: number, min = 16): PixelGrid {
    const { pipeline, bitmap } = this.gpu()
    const { w: sw, h: sh, raw } = this.source
    const scale = long / Math.max(sw, sh)
    const w = Math.max(min, Math.round(sw * scale)), h = Math.max(min, Math.round(sh * scale))
    return { px: pipeline.readSource(bitmap, sw, sh, w, h, raw), w, h }
  }

  analysisGrid(): PixelGrid {
    return this.sourcePixels(320, 8)
  }

  detectMask(kind: Detector, options?: { feather?: number; e?: number; d?: number }): Detection {
    const planes = this.proxy ??= proxyPlanes(this.analysisGrid())
    if (kind === 'sky') return skyMask(planes, options)
    if (kind === 'subject') return subjectMask(planes, options)
    return skinMask(planes)
  }

  refineMask(raster: Uint8Array, options?: RefineOptions) {
    if (raster.length !== MASK_RES * MASK_RES) throw new RangeError('Invalid mask raster size.')
    const long = Math.min(1280, Math.max(this.source.w, this.source.h))
    const planes = this.guide ??= refinePlanes(this.sourcePixels(long))
    return refineRaster(planes, raster, options)
  }

  // Points and boxes use normalized source coordinates. Only selectObject takes output UV.
  growRegion(fg: readonly Point[], bg: readonly Point[] = [], boxes: readonly Box[] = []) {
    return growRegion(this.sourcePixels(420), fg, bg, boxes)
  }

  private addRefined(name: string, raster: Uint8Array, wide = 0) {
    const base = this.refineMask(raster, { wide })
    const mask = newMask('brush', { name, raster: base, base, refined: true, edgeShift: 0, edgeFeather: 0 })
    this.recipe.masks.push(mask)
    return mask
  }

  selectObject(u: number, v: number): Mask | null {
    if (this.recipe.masks.length >= MAX_MASKS) return null
    const [x, y] = m3ap(geoMatrix(this.source, this.recipe.geo), u, v)
    const region = this.growRegion([[clamp(x, 0, 1), clamp(y, 0, 1)]])
    if (region.cover < 0.004 || region.cover > 0.92) return null
    return this.addRefined('Object', upsampleMask(region.q, region.w, region.h))
  }

  addAutoMask(kind: Detector | 'background', options: { refine?: boolean } = {}): Mask | null {
    const { masks } = this.recipe
    if (masks.length >= MAX_MASKS) return null
    const { cover, raster } = this.detectMask(kind === 'background' ? 'subject' : kind)
    if (kind === 'background') {
      if (cover < 0.03) return null
      const mask = newMask('subject', { raster, name: 'Background blur', invert: true })
      mask.adj.blur = 55
      masks.push(mask)
      return mask
    }
    if (kind === 'skin') return cover < 0.003 ? null : this.addRefined('Skin', raster)
    if (cover < 0.01) return null
    if (options.refine) return this.addRefined(kind === 'sky' ? 'Sky' : 'Subject', raster, 0.01)
    const mask = newMask(kind, { raster })
    const same = masks.filter(m => m.type === kind).length
    if (same) mask.name += ` ${same + 1}`
    masks.push(mask)
    return mask
  }

  // Like legacy readFinal, byte zero belongs to the top left pixel, not the screen pass.
  renderGL(width: number, height: number, options: Partial<RenderOptions> = {}): Uint8Array {
    const { pipeline, args } = this.renderArgs(width, height, options)
    try {
      return pipeline.render(...args)
    } catch (error) {
      this.dropPipeline(pipeline)
      throw error
    }
  }

  // Same pixels as renderGL; the main thread keeps painting while the GPU works.
  async renderGLAsync(width: number, height: number, options: Partial<RenderOptions> = {}): Promise<Uint8Array> {
    const { pipeline, args } = this.renderArgs(width, height, options)
    try {
      return await pipeline.renderAsync(...args)
    } catch (error) {
      this.dropPipeline(pipeline)
      throw error
    }
  }

  private renderArgs(width: number, height: number, options: Partial<RenderOptions>) {
    const { pipeline, bitmap } = this.gpu()
    const u = buildUniforms(this.source, this.recipe, { ...options, scale: options.scale ?? 1 })
    const lut = this.lut.build(u._e, this.source.stats?.p50)
    const masks = this.recipe.masks.slice(0, u.nm).map(mask => mask.raster)
    const args: Parameters<Pipeline['render']> = [bitmap, u, lut, masks, width, height, this.source.raw]
    return { pipeline, args }
  }

  // A failed resize can leave a partially allocated pyramid. Never reuse it.
  private dropPipeline(pipeline: Pipeline) {
    pipeline.dispose()
    if (this.pipeline === pipeline) this.clearSource()
  }

  render2D(width: number, height: number, full = false) {
    if (this.disposed) throw new Error('Engine session is disposed.')
    return cpuRender(this.source, this.recipe, width, height, full, this.lut)
  }

  // Draw the last successful render to the session's WebGL canvas.
  view(rect: readonly [number, number, number, number], options?: ViewOptions) {
    if (!this.pipeline) throw new Error('Render a WebGL frame before drawing the view.')
    this.pipeline.view(rect, options)
  }

  dispose() {
    this.disposed = true
    this.canvas?.removeEventListener('webglcontextlost', this.onLost)
    this.canvas?.removeEventListener('webglcontextrestored', this.onRestored)
    this.pipeline?.dispose()
    this.clearSource()
    this.canvas = undefined
  }
}
