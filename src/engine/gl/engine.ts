import { ToneLut } from '../math/color'
import { newRecipe } from '../model/recipe'
import type { RawSource } from '../raw/source'
import { cpuRender } from './fallback2d'
import { createPipeline, type ViewOptions } from './pipeline'
import { buildUniforms, type RenderOptions } from './uniforms'

export type Source = {
  readonly bitmap: CanvasImageSource
  readonly raw?: RawSource
  readonly w: number
  readonly h: number
  readonly origW?: number
  readonly stats?: { readonly p50: number, readonly air?: readonly number[] }
}

// One session per preview, thumbnail or export. The caller owns the read-only source.
export class EngineSession {
  readonly recipe = newRecipe()
  private readonly lut = new ToneLut()
  private pipeline?: ReturnType<typeof createPipeline>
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

  private onLost = (event: Event) => {
    event.preventDefault()
    this.lost = true
    // WebGL invalidates every handle. Re-upload from the retained source on the next render.
    this.pipeline = undefined
  }

  private onRestored = () => {
    this.lost = false
  }

  // Like legacy readFinal, byte zero belongs to the top left pixel, not the screen pass.
  renderGL(width: number, height: number, options: Partial<RenderOptions> = {}): Uint8Array {
    if (this.disposed) throw new Error('Engine session is disposed.')
    if (this.lost) throw new Error('WebGL context is lost.')
    const { bitmap, stats } = this.source
    if (bitmap instanceof SVGImageElement) throw new Error('Rasterize SVG images before WebGL upload.')
    if (!this.pipeline) {
      const canvas = this.canvas ??= document.createElement('canvas')
      canvas.addEventListener('webglcontextlost', this.onLost)
      canvas.addEventListener('webglcontextrestored', this.onRestored)
      this.pipeline = createPipeline(canvas, this.force)
    }
    const u = buildUniforms(this.source, this.recipe, { ...options, scale: options.scale ?? 1 })
    const lut = this.lut.build(u._e, stats?.p50)
    const masks = this.recipe.masks.slice(0, u.nm).map(mask => mask.raster)
    try {
      return this.pipeline.render(bitmap, u, lut, masks, width, height, this.source.raw)
    } catch (error) {
      // A failed resize can leave a partially allocated pyramid. Never reuse it.
      this.pipeline.dispose()
      this.pipeline = undefined
      throw error
    }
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
    this.pipeline = undefined
    this.canvas = undefined
  }
}
