import { ToneLut } from '../math/color'
import { newRecipe } from '../model/recipe'
import { cpuRender } from './fallback2d'

export type Source = {
  readonly bitmap: CanvasImageSource
  readonly w: number
  readonly h: number
  readonly stats?: { readonly p50: number }
}

// One session per preview, thumbnail or export. The caller owns the read-only source.
export class EngineSession {
  readonly recipe = newRecipe()
  private readonly lut = new ToneLut()

  constructor(readonly source: Source) {}

  render2D(width: number, height: number, full = false) {
    return cpuRender(this.source, this.recipe, width, height, full, this.lut)
  }
}
