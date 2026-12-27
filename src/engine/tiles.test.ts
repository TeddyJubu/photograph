import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Source } from './gl/engine'
import { newMask, newRecipe, type Recipe } from './model/recipe'
import {
  EXPORT_TILE, exportDims, exportOutDims, fullOutSize, renderTiled, tilePlan,
} from './tiles'

const mock = vi.hoisted(() => {
  const state: {
    sessions: unknown[]
    renders: { w: number; h: number; options: Record<string, unknown>; recipe: Recipe }[]
    disposed: number
    hook?: (session: unknown, index: number) => void
  } = { sessions: [], renders: [], disposed: 0 }
  class EngineSession {
    recipe: Recipe = {} as Recipe
    readonly source: Source
    readonly force?: '8bit'
    constructor(source: Source, force?: '8bit') {
      this.source = source
      this.force = force
      state.sessions.push(this)
    }
    renderGL(w: number, h: number, options: Record<string, unknown>) {
      state.renders.push({ w, h, options, recipe: structuredClone(this.recipe) })
      state.hook?.(this, state.renders.length - 1)
      const px = new Uint8Array(w * h * 4)
      for (let i = 0; i < px.length; i += 4) {
        px[i] = 11
        px[i + 1] = 22
        px[i + 2] = 33
        px[i + 3] = 77
      }
      return px
    }
    async renderGLAsync(w: number, h: number, options: Record<string, unknown>) {
      return this.renderGL(w, h, options)
    }
    render2D(w: number, h: number, full: boolean) {
      return {
        before: { kind: 'before', width: w, height: h },
        after: { kind: 'after', width: w, height: h, full },
      }
    }
    dispose() {
      state.disposed++
    }
  }
  return { state, EngineSession }
})

vi.mock('./gl/engine', () => ({ EngineSession: mock.EngineSession }))

function source(w: number, h: number, extra: Partial<Source> = {}): Source {
  return { bitmap: {} as CanvasImageSource, w, h, ...extra }
}

type PutCall = {
  data: Uint8ClampedArray
  width: number
  height: number
  dx: number
  dy: number
  dirtyX: number
  dirtyY: number
  dirtyW: number
  dirtyH: number
}

let puts: PutCall[]

beforeEach(() => {
  mock.state.sessions.length = 0
  mock.state.renders.length = 0
  mock.state.disposed = 0
  mock.state.hook = undefined
  puts = []
  const ctx = {
    putImageData(data: ImageData, dx: number, dy: number, dirtyX: number, dirtyY: number, dirtyW: number, dirtyH: number) {
      puts.push({
        data: data.data, width: data.width, height: data.height,
        dx, dy, dirtyX, dirtyY, dirtyW, dirtyH,
      })
    },
  }
  vi.stubGlobal('document', {
    createElement: vi.fn((tag: string) => {
      if (tag !== 'canvas') throw new Error(`unexpected element ${tag}`)
      return { width: 0, height: 0, getContext: vi.fn((kind: string) => kind === '2d' ? ctx : null) }
    }),
  })
  vi.stubGlobal('ImageData', class FakeImageData {
    readonly data: Uint8ClampedArray
    readonly width: number
    readonly height: number
    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data
      this.width = width
      this.height = height
    }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('tile plan', () => {
  test('small frames render as one full tile without overlap', () => {
    const plan = tilePlan(1000, 800)
    expect(plan.one).toBe(true)
    expect(plan.nx).toBe(1)
    expect(plan.ny).toBe(1)
    expect(plan.T).toBe(EXPORT_TILE)
    expect(plan.M).toBe(60)
    expect(plan.margin).toBe(60)
    expect(plan.tiles).toHaveLength(1)
    expect(plan.tiles[0]).toMatchObject({
      x0: 0, y0: 0, tw: 1000, th: 800,
      rx: 0, ry: 0, rw: 1000, rh: 800,
      dx: 0, dy: 0, dw: 1000, dh: 800,
      tile: [0, 0, 1, 1],
    })
  })

  test('one-tile cutoff matches legacy T + 2M rule', () => {
    const fits = tilePlan(1700, 1000)
    expect(fits.M).toBe(102)
    expect(fits.one).toBe(true)
    expect(fits.count).toBe(1)

    const splits = tilePlan(1800, 1000)
    expect(splits.M).toBe(108)
    expect(splits.one).toBe(false)
    expect(splits.nx).toBe(2)
    expect(splits.ny).toBe(1)
    expect(splits.tiles.map(t => [t.x0, t.tw])).toEqual([[0, 1536], [1536, 264]])
  })

  test('large frames overlap reads by M and clip at the frame edges', () => {
    const plan = tilePlan(4000, 3000)
    expect(plan.one).toBe(false)
    expect(plan.M).toBe(240)
    expect(plan.nx).toBe(3)
    expect(plan.ny).toBe(2)
    expect(plan.count).toBe(6)
    expect(plan.tiles).toHaveLength(6)

    // row-major order, legacy tx/ty order
    expect(plan.tiles.map(t => [t.tx, t.ty])).toEqual([
      [0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1],
    ])

    const first = plan.tiles[0]
    expect(first).toMatchObject({
      x0: 0, y0: 0, tw: 1536, th: 1536,
      rx: 0, ry: 0, rw: 1776, rh: 1776,
      dx: 0, dy: 0, dw: 1536, dh: 1536,
    })
    expect(first.tile).toEqual([0, 0, 1776 / 4000, 1776 / 3000])

    const middle = plan.tiles[1]
    expect(middle).toMatchObject({
      x0: 1536, y0: 0, tw: 1536, th: 1536,
      rx: 1296, ry: 0, rw: 2016, rh: 1776,
      dx: 240, dy: 0, dw: 1536, dh: 1536,
    })
    expect(middle.tile).toEqual([1296 / 4000, 0, 2016 / 4000, 1776 / 3000])

    const last = plan.tiles[5]
    expect(last).toMatchObject({
      x0: 3072, y0: 1536, tw: 928, th: 1464,
      rx: 2832, ry: 1296, rw: 1168, rh: 1704,
      dx: 240, dy: 240, dw: 928, dh: 1464,
    })
    expect(last.tile).toEqual([2832 / 4000, 1296 / 3000, 1168 / 4000, 1704 / 3000])

    for (const t of plan.tiles) {
      expect(t.rx).toBe(Math.max(0, t.x0 - plan.M))
      expect(t.ry).toBe(Math.max(0, t.y0 - plan.M))
      expect(t.rw).toBe(Math.min(4000, t.x0 + t.tw + plan.M) - t.rx)
      expect(t.rh).toBe(Math.min(3000, t.y0 + t.th + plan.M) - t.ry)
      expect(t.rx).toBeLessThanOrEqual(t.x0)
      expect(t.ry).toBeLessThanOrEqual(t.y0)
      expect(t.rx + t.rw).toBeGreaterThanOrEqual(t.x0 + t.tw)
      expect(t.ry + t.rh).toBeGreaterThanOrEqual(t.y0 + t.th)
      expect(t.dx).toBe(t.x0 - t.rx)
      expect(t.dy).toBe(t.y0 - t.ry)
      expect(t.dw).toBe(t.tw)
      expect(t.dh).toBe(t.th)
      expect(t.rx).toBeGreaterThanOrEqual(0)
      expect(t.ry).toBeGreaterThanOrEqual(0)
      expect(t.rx + t.rw).toBeLessThanOrEqual(4000)
      expect(t.ry + t.rh).toBeLessThanOrEqual(3000)
    }

    // core rectangles partition the output exactly: no gaps, no double blits
    const area = plan.tiles.reduce((sum, t) => sum + t.tw * t.th, 0)
    expect(area).toBe(4000 * 3000)
    const rowEnds = [0, 1].map(ty => Math.max(...plan.tiles.filter(t => t.ty === ty).map(t => t.x0 + t.tw)))
    expect(rowEnds).toEqual([4000, 4000])
    const colEnds = [0, 1, 2].map(tx => Math.max(...plan.tiles.filter(t => t.tx === tx).map(t => t.y0 + t.th)))
    expect(colEnds).toEqual([3000, 3000, 3000])
  })

  test('rejects invalid dimensions before attempting to allocate tiles', () => {
    for (const n of [0, -1, NaN, Infinity, 1.25, 16385]) expect(() => tilePlan(4000, n)).toThrow(RangeError)
  })
})

describe('sizing', () => {
  test('fullOutSize applies original dimensions through crop and rotation', () => {
    const p = newRecipe()
    p.geo.crop = [0.25, 0.25, 0.5, 0.5]
    expect(fullOutSize(source(2000, 1000, { origW: 4000, origH: 2000 }), p)).toEqual([2000, 1000])

    const rotated = newRecipe()
    rotated.geo.rot = 1
    rotated.geo.crop = [0, 0, 0.5, 0.25]
    expect(fullOutSize(source(2000, 1000, { origW: 4000, origH: 2000 }), rotated)).toEqual([1000, 1000])

    // without origH the legacy single scale is kept
    expect(fullOutSize(source(1000, 750, { origW: 2000 }), newRecipe())).toEqual([2000, 1500])
    // with both original dimensions the odd edge is kept, not rounded up through the proxy
    expect(fullOutSize(source(1000, 750, { origW: 2000, origH: 1499 }), newRecipe())).toEqual([2000, 1499])
    expect(fullOutSize(source(2560, 1708, { origW: 3000, origH: 2001 }), newRecipe())).toEqual([3000, 2001])
  })

  test('exportDims keeps full size, long edge, megapixels and CPU texture caps', () => {
    const p = newRecipe()
    const big = source(8000, 6000, { origW: 8000, origH: 6000 })
    expect(exportDims(big, p)).toEqual([8000, 6000])
    expect(exportDims(big, p, { cpu: true })).toEqual([4096, 3072])
    expect(exportDims(big, p, { size: { mode: 'full' }, cpu: true })).toEqual([4096, 3072])

    expect(exportDims(big, p, { long: 2000 })).toEqual([2000, 1500])
    expect(exportDims(big, p, { size: { mode: 'long', long: 2000 } })).toEqual([2000, 1500])
    expect(exportDims(big, p, { long: 20000 })).toEqual([8000, 6000])
    expect(exportDims(big, p, { size: { mode: 'long' } })).toEqual([8000, 6000])

    const fourThree = source(4000, 3000, { origW: 4000, origH: 3000 })
    expect(exportDims(fourThree, p, { size: { mode: 'mp', mp: 3 } })).toEqual([2000, 1500])
    expect(exportDims(fourThree, p, { size: { mode: 'mp', mp: 50 } })).toEqual([4000, 3000])
    expect(exportDims(fourThree, p, { size: { mode: 'bytes', mb: 2 } })).toEqual([4000, 3000])

    // crop scales with the long edge, minimum 8 px
    const cropped = newRecipe()
    cropped.geo.crop = [0.1, 0.1, 0.5, 0.5]
    expect(exportDims(fourThree, cropped, { long: 1000 })).toEqual([1000, 750])
    expect(exportDims(source(8, 8), p, { long: 1 })).toEqual([8, 8])
  })

  test('exportOutDims covers targets, pair gap, split and frame inclusion', () => {
    const p = newRecipe()
    const s = source(2000, 1500, { origW: 2000, origH: 1500 })

    expect(exportOutDims(s, p, { target: 'post' })).toEqual([1080, 1350])
    expect(exportOutDims(s, p, { target: 'story', layout: 'pair', frame: false })).toEqual([1080, 1920])

    expect(exportOutDims(s, p, { layout: 'pair' })).toEqual([4024, 1500])
    expect(exportOutDims(source(100, 100), p, { layout: 'pair' })).toEqual([202, 100])
    expect(exportOutDims(s, p, { layout: 'split' })).toEqual([2000, 1500])
    expect(exportOutDims(s, p, { layout: 'single' })).toEqual([2000, 1500])
    expect(exportOutDims(s, p, { frame: false })).toEqual([2000, 1500])

    const framed = newRecipe()
    framed.frame = { ...framed.frame, style: 'white', size: 10, aspect: 'fit' }
    const framedDims = exportOutDims(s, framed, { layout: 'single' })
    expect(framedDims[0]).toBeGreaterThan(2000)
    expect(framedDims[1]).toBeGreaterThan(1500)
    expect(exportOutDims(s, framed, { layout: 'split' })).toEqual([2000, 1500])
    expect(exportOutDims(s, framed, { frame: false })).toEqual([2000, 1500])
    expect(exportOutDims(s, framed, { layout: 'pair' })).toEqual([4024, 1500])
  })
})

describe('renderTiled', () => {
  test('pre-aborted signal rejects before creating a session or touching the DOM', async () => {
    const controller = new AbortController()
    controller.abort()
    const progress: number[] = []
    await expect(renderTiled(source(100, 100), newRecipe(), 100, 100, {
      cpu: true, signal: controller.signal, onProgress: v => progress.push(v),
    })).rejects.toMatchObject({ name: 'AbortError' })
    expect(mock.state.sessions).toHaveLength(0)
    expect(mock.state.disposed).toBe(0)
    expect(progress).toEqual([])
  })

  test('aborting between tiles stops progress and disposes the session', async () => {
    const controller = new AbortController()
    const progress: number[] = []
    await expect(renderTiled(source(4000, 3000), newRecipe(), 4000, 3000, {
      signal: controller.signal,
      onProgress: v => {
        progress.push(v)
        controller.abort()
      },
    })).rejects.toMatchObject({ name: 'AbortError' })
    expect(progress).toEqual([1 / 6])
    // Tile 2 is queued (pipelined) before tile 1 reports progress; nothing after it.
    expect(mock.state.renders).toHaveLength(2)
    expect(mock.state.sessions).toHaveLength(1)
    expect(mock.state.disposed).toBe(1)
  })

  test('renders every tile with legacy scale, sharpness, overlap and opaque alpha', async () => {
    const p = newRecipe()
    p.exposure = 0.75
    const s = source(4000, 3000)
    const progress: number[] = []
    const cv = await renderTiledResult(s, p, 4000, 3000, {
      force: '8bit', sharp: 2, onProgress: v => progress.push(v),
    })
    const plan = tilePlan(4000, 3000)
    expect(cv.width).toBe(4000)
    expect(cv.height).toBe(3000)
    expect(progress).toEqual([1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1])
    expect(mock.state.sessions).toHaveLength(1)
    expect(mock.state.disposed).toBe(1)
    expect(mock.state.renders).toHaveLength(plan.count)
    expect(puts).toHaveLength(plan.count)

    for (let i = 0; i < plan.count; i++) {
      const t = plan.tiles[i]
      const r = mock.state.renders[i]
      expect(r.w).toBe(t.rw)
      expect(r.h).toBe(t.rh)
      expect(r.options).toEqual({
        scale: 1,
        sel: -1,
        outSharp: 0.8,
        seed: 0,
        tile: t.tile,
        longPx: 4000,
      })
      expect(r.recipe.exposure).toBe(0.75)

      const put = puts[i]
      expect(put).toMatchObject({
        width: t.rw, height: t.rh,
        dx: t.rx, dy: t.ry,
        dirtyX: t.dx, dirtyY: t.dy,
        dirtyW: t.dw, dirtyH: t.dh,
      })
      expect(put.data).toHaveLength(t.rw * t.rh * 4)
      expect([put.data[0], put.data[1], put.data[2], put.data[3]]).toEqual([11, 22, 33, 255])
      let opaque = true
      for (let j = 3; j < put.data.length; j += 4) {
        if (put.data[j] !== 255) {
          opaque = false
          break
        }
      }
      expect(opaque).toBe(true)
    }
  })

  test('snapshots the recipe before awaits and ignores caller mutation between tiles', async () => {
    const p = newRecipe()
    p.exposure = 1
    p.geo.crop = [0, 0, 1, 1]
    p.masks = [newMask('brush', { raster: new Uint8Array([1, 2, 3, 4]) })]
    mock.state.hook = (_session, index) => {
      if (index !== 0) return
      p.exposure = 9
      p.geo.crop = [0.1, 0.1, 0.2, 0.2]
      p.masks[0].raster![0] = 99
      p.masks.push(newMask('linear'))
    }
    await renderTiled(source(4000, 3000), p, 4000, 3000)
    expect(mock.state.renders).toHaveLength(6)
    for (const render of mock.state.renders) {
      expect(render.recipe.exposure).toBe(1)
      expect(render.recipe.geo.crop).toEqual([0, 0, 1, 1])
      expect(render.recipe.masks).toHaveLength(1)
      expect(Array.from(render.recipe.masks[0].raster!)).toEqual([1, 2, 3, 4])
    }
    expect(mock.state.disposed).toBe(1)
  })

  test('uses the CPU fallback canvas and disposes the session', async () => {
    const out = await renderTiled(source(320, 200), newRecipe(), 320, 200, { cpu: true, force: '8bit' })
    expect(out).toMatchObject({ kind: 'after', width: 320, height: 200, full: false })
    expect(mock.state.renders).toHaveLength(0)
    expect(mock.state.disposed).toBe(1)
    expect(puts).toHaveLength(0)
  })

  test('releases the session when a tile render throws', async () => {
    mock.state.hook = () => {
      throw new Error('gpu failed')
    }
    await expect(renderTiled(source(4000, 3000), newRecipe(), 4000, 3000)).rejects.toThrow('gpu failed')
    expect(mock.state.sessions).toHaveLength(1)
    expect(mock.state.disposed).toBe(1)
  })
})

function renderTiledResult(
  sourceArg: Source,
  recipe: Recipe,
  w: number,
  h: number,
  options: Parameters<typeof renderTiled>[4],
) {
  return renderTiled(sourceArg, recipe, w, h, options)
}
