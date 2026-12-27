import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Source } from '../../engine/gl/engine'
import { MAX_MASKS, newMask, newRecipe, rangeOf, type Recipe, type Sliders } from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import {
  applicableDelta,
  describePoint,
  limits,
  maskLimits,
  SNAPSHOT_MAX_EDGE,
  suggestion,
  snapshot,
  summarizeSelection,
  withSelection,
  type Delta,
} from './context'

const mock = vi.hoisted(() => {
  const state: {
    sessions: unknown[]
    renders: { w: number; h: number; options: Record<string, unknown>; recipe: Recipe }[]
    cpuRenders: { w: number; h: number; recipe: Recipe }[]
    disposed: number
    failRender: boolean
  } = { sessions: [], renders: [], cpuRenders: [], disposed: 0, failRender: false }
  class EngineSession {
    recipe = {} as Recipe
    readonly source: Source
    constructor(source: Source) {
      this.source = source
      state.sessions.push(this)
    }
    renderGL(w: number, h: number, options: Record<string, unknown>) {
      state.renders.push({ w, h, options, recipe: structuredClone(this.recipe) })
      if (state.failRender) throw new Error('render failed')
      const px = new Uint8Array(w * h * 4)
      for (let i = 0; i < px.length; i += 4) {
        px[i] = 11
        px[i + 1] = 22
        px[i + 2] = 33
        px[i + 3] = 77
      }
      return px
    }
    render2D(w: number, h: number) {
      state.cpuRenders.push({ w, h, recipe: structuredClone(this.recipe) })
      if (state.failRender) throw new Error('render failed')
      return {
        before: { width: w, height: h },
        after: { width: w, height: h, kind: 'after' },
      }
    }
    dispose() {
      state.disposed++
    }
  }
  return { state, EngineSession }
})

vi.mock('../../engine/gl/engine', () => ({ EngineSession: mock.EngineSession }))

class FakeImageData {
  readonly data: Uint8ClampedArray
  readonly width: number
  readonly height: number
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data
    this.width = width
    this.height = height
  }
}

type FakeContext = {
  drawImage: ReturnType<typeof vi.fn>
  putImageData: ReturnType<typeof vi.fn>
  getImageData: ReturnType<typeof vi.fn>
}

function installCanvas(toDataUrl: (type: string, quality?: number) => string) {
  const calls: { width: number; height: number; type?: string; quality?: number; context: FakeContext | null }[] = []
  let nextContext: FakeContext | null = {
    drawImage: vi.fn(),
    putImageData: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    })),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn((type: string) => {
      if (type !== '2d') return null
      return nextContext
    }),
    toDataURL: vi.fn((type: string, quality?: number) => {
      calls.push({ width: canvas.width, height: canvas.height, type, quality, context: nextContext })
      return toDataUrl(type, quality)
    }),
  }
  vi.stubGlobal('document', {
    createElement: vi.fn((tag: string) => {
      expect(tag).toBe('canvas')
      return canvas
    }),
  })
  return {
    canvas,
    calls,
    setContext: (ctx: FakeContext | null) => {
      nextContext = ctx
    },
  }
}

function fakeImage(
  width: number,
  height: number,
  options: { cpu?: boolean; label?: string; exif?: Record<string, unknown> } = {},
) {
  const viewerSession = {
    recipe: { exposure: 0.25 } as unknown as Recipe,
    renderGL: vi.fn(),
    render2D: vi.fn(),
    dispose: vi.fn(),
  }
  const source = {
    bitmap: {} as CanvasImageSource,
    w: width,
    h: height,
    origW: width,
    origH: height,
    exif: options.exif,
  }
  const image = {
    session: viewerSession,
    source,
    grid: { px: new Uint8Array(), w: 1, h: 1 },
    cpu: options.cpu ?? false,
    label: options.label ?? '/private/secret-original.raw',
    context: {} as HTMLCanvasElement,
    close: vi.fn(),
  } as unknown as OpenPhoto
  return { image, viewerSession, source }
}

const minimalJpegBase64 = '/9j/2Q==' // FF D8 FF D9
const minimalJpegUrl = `data:image/jpeg;base64,${minimalJpegBase64}`

beforeEach(() => {
  mock.state.sessions.length = 0
  mock.state.renders.length = 0
  mock.state.cpuRenders.length = 0
  mock.state.disposed = 0
  mock.state.failRender = false
  vi.stubGlobal('ImageData', FakeImageData)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('limits', () => {
  it('exposes exact global and mask engine ranges as frozen readonly tuples', () => {
    expect(Object.keys(limits)).toEqual([
      'exposure', 'contrast', 'temp', 'tint', 'highlights', 'shadows',
      'whites', 'blacks', 'vibrance', 'saturation',
      'texture', 'clarity', 'dehaze', 'sharpen', 'nr', 'nrColor',
      'vignette', 'grain', 'lookAmt', 'lookMood',
    ])
    expect(Object.isFrozen(limits)).toBe(true)
    for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
      expect(Object.isFrozen(limits[key])).toBe(true)
      expect(limits[key]).toEqual(rangeOf(key as keyof Sliders))
    }
    expect(limits.exposure).toEqual([-5, 5])
    expect(limits.sharpen).toEqual([0, 150])
    expect(maskLimits.exposure).toEqual([-4, 4])
    expect(maskLimits.noise).toEqual([0, 100])
    expect(maskLimits.blur).toEqual([0, 100])
    expect(Object.isFrozen(maskLimits)).toBe(true)
  })
})

describe('describePoint', () => {
  it('describes only normalized cropped coordinates and rejects invalid points', () => {
    const text = describePoint({ u: 0.12345, v: 1.2, seq: 9 } as { u: number; v: number })
    expect(text).toBe('Selected point in the cropped image (normalized coordinates): u=0.123, v=1.000.')
    expect(text.toLowerCase()).toContain('normalized')
    expect(text).not.toContain('9')
    expect(text.toLowerCase()).not.toContain('pixel')
    expect(describePoint({ u: -0.5, v: 0 })).toContain('u=0.000, v=0.000')
    expect(describePoint({ u: Number.NaN, v: 0.5 })).toBe('')
    expect(describePoint({ u: 0.5, v: Number.POSITIVE_INFINITY })).toBe('')
    expect(describePoint(null)).toBe('')
    expect(describePoint()).toBe('')
  })
})

describe('withSelection', () => {
  it('appends the selected mask without mutating the base and preserves id-less identity', () => {
    const base = newRecipe()
    const selected = newMask('brush', { name: 'Object' })
    expect('id' in selected).toBe(false)

    const effective = withSelection(base, selected)
    expect(effective).not.toBe(base)
    expect(effective.masks).toEqual([selected])
    expect(effective.masks[0]).toBe(selected)
    expect(base.masks).toEqual([])
    expect(withSelection(effective, selected)).toBe(effective)
    expect(withSelection(base)).toBe(base)

    const full = newRecipe()
    full.masks = Array.from({ length: MAX_MASKS }, (_, i) => newMask('linear', { id: i + 1 }))
    expect(() => withSelection(full, selected)).toThrow(/mask limit/i)
    expect(() => withSelection({ ...base, masks: null as unknown as [] }, selected)).toThrow(/no masks/i)
  })
})

describe('applicableDelta', () => {
  it('drops unsupported channels for a selected mask, leaving vibrance-only edits empty', () => {
    const selected = newMask('brush')
    expect(applicableDelta({ vibrance: 25 }, selected)).toEqual({})
    expect(applicableDelta({ vibrance: 25, exposure: 0.5, contrast: Number.NaN }, selected))
      .toEqual({ exposure: 0.5 })
    expect(applicableDelta({ vibrance: 25, exposure: 0.5, look: 'evil' } as unknown as Delta))
      .toEqual({ vibrance: 25, exposure: 0.5 })
    expect(applicableDelta(null as unknown as Delta, selected)).toEqual({})
  })
})

describe('suggestion', () => {
  it('applies a delta to an id-less selected mask by reference without touching globals', () => {
    const selected = newMask('brush', { name: 'Object' })
    expect('id' in selected).toBe(false)
    const base = withSelection(newRecipe(), selected)
    const before = JSON.stringify(base)

    const out = suggestion(base, { exposure: 1, vibrance: 40 }, selected)
    expect(out.masks[0].adj.exposure).toBe(1)
    expect(out.exposure).toBe(0)
    expect(out.vibrance).toBe(0)
    expect(selected.adj.exposure).toBe(0)
    expect(JSON.stringify(base)).toBe(before)

    const vibranceOnly = suggestion(base, { vibrance: 40 }, selected)
    expect(JSON.stringify(vibranceOnly)).toBe(before)
  })

  it('adds and clamps only recognized numeric sliders without mutating the source', () => {
    const base = newRecipe()
    base.exposure = 4.5
    base.contrast = -90
    base.temp = 10
    const mask = newMask('sky', { id: 7, name: 'Sky' })
    mask.adj.exposure = 1
    base.masks = [mask]
    const before = JSON.stringify(base)

    const out = suggestion(base, {
      exposure: 2,
      contrast: -50,
      temp: 15,
      vibrance: 25,
      whites: -500,
      blacks: 500,
    })

    expect(out).not.toBe(base)
    expect(out.exposure).toBe(5)
    expect(out.contrast).toBe(-100)
    expect(out.temp).toBe(25)
    expect(out.vibrance).toBe(25)
    expect(out.whites).toBe(-100)
    expect(out.blacks).toBe(100)
    expect(out.look).toBe(base.look)
    expect(out.masks[0]).not.toBe(mask)
    expect(out.masks[0].adj).not.toBe(mask.adj)

    expect(JSON.stringify(base)).toBe(before)
    expect(base.exposure).toBe(4.5)
    expect(base.contrast).toBe(-90)
    expect(base.temp).toBe(10)
    expect(base.vibrance).toBe(0)
    expect(mask.adj.exposure).toBe(1)

    out.curve.rgb[0][0] = 0.4
    out.masks[0].adj.contrast = 50
    expect(base.curve.rgb[0][0]).toBe(0)
    expect(mask.adj.contrast).toBe(0)
  })

  it('ignores unknown keys and non-numeric or non-finite delta values', () => {
    const base = newRecipe()
    const out = suggestion(base, {
      exposure: 1,
      contrast: Number.NaN,
      temp: Number.POSITIVE_INFINITY,
      tint: -Infinity,
      highlights: '20' as unknown as number,
      shadows: null as unknown as number,
      look: 'evil',
      masks: [],
      text: [],
      __proto__: { exposure: 5 },
    } as unknown as Delta)

    expect(out.exposure).toBe(1)
    expect(out.contrast).toBe(0)
    expect(out.temp).toBe(0)
    expect(out.tint).toBe(0)
    expect(out.highlights).toBe(0)
    expect(out.shadows).toBe(0)
    expect(out.look).toBe('none')
    expect(out.masks).toEqual([])
    expect(out.text).toEqual([])
    expect(base.exposure).toBe(0)
  })

  it('applies a selected delta only to that mask and leaves globals and other masks alone', () => {
    const base = newRecipe()
    base.exposure = 1
    const selected = newMask('sky', { id: 1 })
    selected.adj.exposure = 0.5
    selected.adj.contrast = 20
    selected.adj.clarity = 90
    const other = newMask('subject', { id: 2 })
    other.adj.exposure = -1
    other.adj.contrast = 5
    base.masks = [selected, other]
    const before = JSON.stringify(base)

    const out = suggestion(base, {
      exposure: 2,
      contrast: -50,
      clarity: 50,
      dehaze: 10,
      saturation: 5,
      vibrance: 30,
    }, selected)

    expect(out).not.toBe(base)
    expect(out.exposure).toBe(1)
    expect(out.vibrance).toBe(0)
    expect(out.masks).toHaveLength(2)
    expect(out.masks[0]).not.toBe(selected)
    expect(out.masks[0].adj).not.toBe(selected.adj)
    expect(out.masks[0].adj.exposure).toBe(2.5)
    expect(out.masks[0].adj.contrast).toBe(-30)
    expect(out.masks[0].adj.clarity).toBe(100)
    expect(out.masks[0].adj.dehaze).toBe(10)
    expect(out.masks[0].adj.saturation).toBe(5)
    expect('vibrance' in out.masks[0].adj).toBe(false)
    expect(out.masks[1].adj.exposure).toBe(-1)
    expect(out.masks[1].adj.contrast).toBe(5)

    expect(JSON.stringify(base)).toBe(before)
    expect(selected.adj.exposure).toBe(0.5)
    expect(selected.adj.contrast).toBe(20)
    expect(other.adj.exposure).toBe(-1)

    const clamped = suggestion(base, { exposure: 10 }, selected)
    expect(clamped.masks[0].adj.exposure).toBe(4)
    expect(selected.adj.exposure).toBe(0.5)
  })

  it('matches a selected mask by id and returns an unchanged clone for an empty delta', () => {
    const base = newRecipe()
    const selected = newMask('sky', { id: 42 })
    selected.adj.contrast = 20
    base.masks = [selected]
    const copy = { ...selected, adj: { ...selected.adj } }

    const out = suggestion(base, { contrast: 10 }, copy)
    expect(out.masks[0].adj.contrast).toBe(30)
    expect(selected.adj.contrast).toBe(20)

    const unchanged = suggestion(base, {}, selected)
    expect(unchanged).not.toBe(base)
    expect(unchanged.masks[0]).not.toBe(selected)
    expect(JSON.stringify(unchanged)).toBe(JSON.stringify(base))
  })

  it('rejects stale, ambiguous and overflowing mask selections', () => {
    const base = newRecipe()
    const selected = newMask('sky', { id: 1 })
    base.masks = [selected]

    const foreign = newMask('radial', { id: 99 })
    expect(() => suggestion(base, { exposure: 1 }, foreign)).toThrow(RangeError)
    expect(() => suggestion(base, { exposure: 1 }, { ...foreign, id: undefined })).toThrow(RangeError)

    const a = newMask('sky', { id: 5 })
    const b = newMask('radial', { id: 5 })
    const duplicateIds = { ...newRecipe(), masks: [a, b] }
    expect(() => suggestion(duplicateIds, { exposure: 1 }, { ...a, id: 5 })).toThrow(/ambiguous/i)

    const overflowing = newRecipe()
    overflowing.masks = Array.from({ length: MAX_MASKS + 1 }, (_, i) => newMask('linear', { id: i + 1 }))
    expect(() => suggestion(overflowing, { exposure: 1 }, overflowing.masks[0])).toThrow(/mask limit/i)

    expect(base.exposure).toBe(0)
    expect(selected.adj.exposure).toBe(0)
  })
})

describe('snapshot', () => {
  it('renders a max-1280 GL JPEG in a private session and leaves the viewer session untouched', async () => {
    const canvas = installCanvas(() => minimalJpegUrl)
    const { image, viewerSession } = fakeImage(2000, 1000)
    const recipe = { ...newRecipe(), exposure: 0.5, contrast: 20 }
    recipe.masks = [newMask('sky', { id: 1 })]

    const result = await snapshot(image, recipe)

    expect(SNAPSHOT_MAX_EDGE).toBe(1280)
    expect(mock.state.sessions).toHaveLength(1)
    expect(mock.state.sessions[0]).not.toBe(viewerSession)
    expect((mock.state.sessions[0] as { source: Source }).source).toBe(image.source)
    expect(mock.state.renders).toHaveLength(1)
    expect(mock.state.renders[0].w).toBe(1280)
    expect(mock.state.renders[0].h).toBe(640)
    expect(mock.state.renders[0].options).toEqual({ scale: 0.64, sel: -1, seed: 0 })
    expect(mock.state.renders[0].recipe.exposure).toBe(0.5)
    expect(mock.state.renders[0].recipe.contrast).toBe(20)
    expect(mock.state.renders[0].recipe.masks).toHaveLength(1)

    expect(canvas.calls).toHaveLength(1)
    expect(canvas.calls[0]).toMatchObject({ width: 1280, height: 640, type: 'image/jpeg', quality: 0.88 })
    const put = canvas.calls[0].context?.putImageData
    expect(put).toHaveBeenCalledTimes(1)
    const drawn = put?.mock.calls[0][0] as FakeImageData
    expect(drawn.width).toBe(1280)
    expect(drawn.height).toBe(640)
    expect(drawn.data[0]).toBe(11)
    expect(drawn.data[3]).toBe(255)
    expect(drawn.data[7]).toBe(255)

    expect(result.jpeg).toBe(minimalJpegBase64)
    expect(result.jpeg).not.toContain('data:')
    expect(result.jpeg).not.toContain('Exif')
    expect(mock.state.disposed).toBe(1)
    expect(viewerSession.renderGL).not.toHaveBeenCalled()
    expect(viewerSession.render2D).not.toHaveBeenCalled()
    expect(viewerSession.dispose).not.toHaveBeenCalled()
    expect(viewerSession.recipe).toEqual({ exposure: 0.25 })
    expect(image.close).not.toHaveBeenCalled()

    const parsed = JSON.parse(result.context) as { image?: { size: number[]; tone: Record<string, number>; clip: Record<string, number>; scene: Record<string, boolean> } }
    expect(parsed.image?.size).toEqual([2000, 1000])
    expect(parsed.image?.tone.p50).toBeTypeOf('number')
    expect(parsed.image?.clip.lo).toBeGreaterThan(0.9)
    expect(parsed.image?.scene).toMatchObject({ night: true })
  })

  it('returns privacy-safe context with telemetry, built-in looks, and zero PII/EXIF/mask names', async () => {
    installCanvas(() => minimalJpegUrl)
    const { image } = fakeImage(1200, 800, {
      label: '/Users/teddy/private/secret-filename.raw',
      exif: { make: 'SECRETCAM', model: 'SECRETMODEL', lens: 'SECRETLENS' },
    })
    const recipe: Recipe = {
      ...newRecipe(),
      exposure: 0.5,
      temp: -20,
      whites: 500,
      sharpen: 35,
      vignette: -12,
      look: 'my-secret-look',
      text: [{ t: 'SECRET TEXT', font: 'sans', size: 10, x: 0.5, y: 0.5, color: '#fff', align: 'center' }],
      frame: { style: 'white', size: 5, color: '#fff', aspect: 'fit', date: true, dateText: 'PRIVATE DATE' },
      masks: [
        newMask('sky', { id: 1, name: 'Secret Mask Name' }),
        newMask('radial', { id: 2, name: 'Hidden Mask', on: false }),
      ],
    }

    const result = await snapshot(image, recipe)
    const parsed = JSON.parse(result.context) as Record<string, unknown>

    expect(Object.keys(parsed).sort()).toEqual(['image', 'masks', 'sliders'])
    expect(parsed.sliders).toEqual({ exposure: 0.5, temp: -20, whites: 100, sharpen: 35, vignette: -12 })
    expect(parsed.masks).toEqual({ total: 2, enabled: 1, types: ['sky'] })
    expect(result.context.length).toBeLessThan(800)
    for (const secret of [
      'secret', 'SECRET', 'private', 'PRIVATE', 'teddy', 'Secret Mask Name',
      'Hidden Mask', 'my-secret-look', 'SECRETCAM', 'SECRETLENS', 'SECRET TEXT', 'PRIVATE DATE',
    ]) {
      expect(result.context).not.toContain(secret)
    }

    const withLook = { ...recipe, look: 'pacific', lookAmt: 65, lookMood: -10 }
    const lookCtx = JSON.parse((await snapshot(image, withLook)).context) as { look?: Record<string, unknown> }
    expect(lookCtx.look).toEqual({ id: 'pacific', amount: 65, mood: -10 })
  })

  it('includes an id-less selected mask in context without highlight or mask bytes', async () => {
    installCanvas(() => minimalJpegUrl)
    const { image } = fakeImage(800, 600)
    const selected = newMask('brush', {
      name: 'Secret Object',
      raster: new Uint8Array(16).fill(7),
      base: new Uint8Array(16).fill(8),
    })
    expect('id' in selected).toBe(false)
    const base = newRecipe()
    const effective = withSelection(base, selected)

    const result = await snapshot(image, effective)

    expect(base.masks).toEqual([])
    expect(mock.state.renders[0].options).toEqual({ scale: 1, sel: -1, seed: 0 })
    const parsed = JSON.parse(result.context) as Record<string, unknown>
    expect(parsed.sliders).toEqual({})
    expect(parsed.masks).toEqual({ total: 1, enabled: 1, types: ['brush'] })
    for (const secret of ['Secret Object', 'raster', 'base', 'selected point']) {
      expect(result.context.toLowerCase()).not.toContain(secret.toLowerCase())
    }
    expect(result.jpeg).toBe(minimalJpegBase64)
    expect(result.jpeg).not.toContain('Secret Object')
    expect(mock.state.disposed).toBe(1)
  })

  it('uses the CPU fallback when requested and still disposes its session', async () => {
    const canvas = installCanvas(() => minimalJpegUrl)
    const { image, viewerSession } = fakeImage(400, 300, { cpu: true })
    const recipe = { ...newRecipe(), exposure: 0.25 }

    const result = await snapshot(image, recipe)

    expect(mock.state.renders).toHaveLength(0)
    expect(mock.state.cpuRenders).toHaveLength(1)
    expect(mock.state.cpuRenders[0]).toMatchObject({ w: 400, h: 300 })
    expect(canvas.calls[0].context?.drawImage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'after' }), 0, 0, 400, 300,
    )
    expect(result.jpeg).toBe(minimalJpegBase64)
    expect(mock.state.disposed).toBe(1)
    expect(viewerSession.dispose).not.toHaveBeenCalled()
  })

  it('strips an APP1 Exif segment from the encoded JPEG', async () => {
    const exifJpeg = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xe1, 0x00, 0x10,
      0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      1, 2, 3, 4, 5, 6, 7, 8,
      0xff, 0xd9,
    ])
    const base64 = Buffer.from(exifJpeg).toString('base64')
    installCanvas(() => `data:image/jpeg;base64,${base64}`)
    const { image } = fakeImage(100, 100)

    const result = await snapshot(image, newRecipe())

    expect(result.jpeg).toBe(minimalJpegBase64)
    expect(Buffer.from(result.jpeg, 'base64').toString('latin1')).not.toContain('Exif')
  })

  it('disposes the private session when rendering fails', async () => {
    installCanvas(() => minimalJpegUrl)
    const { image, viewerSession } = fakeImage(640, 480)
    mock.state.failRender = true

    await expect(snapshot(image, newRecipe())).rejects.toThrow('render failed')
    expect(mock.state.disposed).toBe(1)
    expect(viewerSession.dispose).not.toHaveBeenCalled()
  })

  it('does not mutate the recipe passed to snapshot', async () => {
    installCanvas(() => minimalJpegUrl)
    const { image } = fakeImage(640, 480)
    const recipe = { ...newRecipe(), exposure: 0.75 }
    recipe.masks = [newMask('sky', { id: 1 })]
    const before = JSON.stringify(recipe)

    await snapshot(image, recipe)

    expect(JSON.stringify(recipe)).toBe(before)
  })
})

describe('summarizeSelection', () => {
  it('computes normalized region stats for Point-and-Say masks', () => {
    const w = 16, h = 16
    const px = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i++) {
      px[i * 4] = 180
      px[i * 4 + 1] = 175
      px[i * 4 + 2] = 170
      px[i * 4 + 3] = 255
    }
    const side = 16
    const raster = new Uint8Array(side * side)
    for (let y = 4; y < 12; y++) {
      for (let x = 4; x < 12; x++) {
        raster[y * side + x] = 255
        const i = (y * w + x) * 4
        px[i] = 40
        px[i + 1] = 30
        px[i + 2] = 20
      }
    }
    const { image } = fakeImage(w, h)
    image.grid = { px, w, h }
    const mask = newMask('brush', { id: 1, raster })
    const summary = summarizeSelection(image, newRecipe(), mask)
    expect(summary).toBeDefined()
    expect(summary!.coveragePct).toBeCloseTo(25, 0)
    expect(summary!.meanLuma).toBeLessThan(0.2)
    expect(summary!.cast).toBe('warm')
    const desc = describePoint({ u: 0.5, v: 0.5 }, summary)
    expect(desc).toContain('Selected region stats:')
    expect(desc).toContain('mean luma')
  })

})
