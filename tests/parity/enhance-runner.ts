import { computeStats, fixRecipe } from '../../src/engine/analysis/enhance'
import { EngineSession } from '../../src/engine/gl/engine'
import { newRecipe, type Recipe } from '../../src/engine/model/recipe'

type Photo = { img: { stats: { p50: number; air: number[] } } }
declare const legacy: {
  makePhoto(bitmap: HTMLCanvasElement, w: number, h: number): Photo
  enhance(img: Photo['img']): Recipe
  makePipe(): unknown
  renderGL(pipe: unknown, img: Photo['img'], p: Recipe, w: number, h: number, options: object): Uint8Array
  freePipe(pipe: unknown): void
  freePhoto(photo: Photo): void
}

export function compare() {
  const bitmap = document.createElement('canvas')
  const w = bitmap.width = 240, h = bitmap.height = 160
  const ctx = bitmap.getContext('2d')!
  for (const [sky, ground] of [['#79bbef', '#8f7550'], ['#232136', '#100f18'], ['#faf9e8', '#4b963c']]) {
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = ground
    ctx.fillRect(0, 75, w, h)
    ctx.fillStyle = '#32241b'
    ctx.fillRect(60, 45, 70, 100)
    const photo = legacy.makePhoto(bitmap, w, h)
    const pipe = legacy.makePipe()
    const source = { bitmap, w, h, stats: { p50: 0, air: [] as number[] } }
    const session = new EngineSession(source)
    try {
      const grid = session.analysisGrid()
      const stats = computeStats(grid.px, grid.w, grid.h)
      if (stats.p50 !== photo.img.stats.p50 || stats.air.some((v, i) => v !== photo.img.stats.air[i])) {
        throw new Error(`Statistics differ for ${sky}`)
      }
      Object.assign(source.stats, stats)
      const expected = legacy.renderGL(pipe, photo.img, legacy.enhance(photo.img), w, h, { sel: -1 })
      Object.assign(session.recipe, fixRecipe(grid, newRecipe()).p)
      const actual = session.renderGL(w, h, { sel: -1 })
      const index = actual.findIndex((v, i) => v !== expected[i])
      if (index !== -1 || actual.length !== expected.length) throw new Error(`Enhance ${sky} differs at byte ${index}`)
    } finally {
      session.dispose()
      legacy.freePipe(pipe)
      legacy.freePhoto(photo)
    }
  }
}
