import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Source } from './gl/engine'
import { newAdj, newMask, newRecipe, type Recipe } from './model/recipe'
import {
  MAX_REPLAY_BYTES, cloneRecipe, exportReplay, fixReplayRecipe, lerpP, rawOf,
  replayDims, replaySteps, selectReplayMime, type ReplayStep,
} from './replay'

const mock = vi.hoisted(() => {
  const state: {
    sessions: unknown[]
    renders: { w: number; h: number; options: Record<string, unknown>; recipe: Recipe }[]
    cpuRenders: { w: number; h: number; full: boolean; recipe: Recipe }[]
    disposed: number
    hook?: (session: unknown, index: number, kind: 'gl' | '2d') => void
    failGL?: unknown
  } = { sessions: [], renders: [], cpuRenders: [], disposed: 0 }
  class EngineSession {
    recipe: Recipe = {} as Recipe
    readonly source: Source
    constructor(source: Source) {
      this.source = source
      state.sessions.push(this)
    }
    renderGL(w: number, h: number, options: Record<string, unknown>) {
      const recipe = structuredClone(this.recipe)
      const index = state.renders.length
      state.renders.push({ w, h, options, recipe })
      if (state.failGL) throw state.failGL
      state.hook?.(this, index, 'gl')
      const px = new Uint8Array(w * h * 4)
      for (let i = 0; i < px.length; i += 4) {
        px[i] = 11
        px[i + 1] = 22
        px[i + 2] = 33
        px[i + 3] = 77
      }
      return px
    }
    render2D(w: number, h: number, full: boolean) {
      const recipe = structuredClone(this.recipe)
      const index = state.cpuRenders.length
      state.cpuRenders.push({ w, h, full, recipe })
      state.hook?.(this, index, '2d')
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

type FakeCtx = {
  font: string
  textBaseline: string
  fillStyle: string
  save: ReturnType<typeof vi.fn>
  restore: ReturnType<typeof vi.fn>
  fillRect: ReturnType<typeof vi.fn>
  fillText: ReturnType<typeof vi.fn>
  measureText: ReturnType<typeof vi.fn>
  putImageData: ReturnType<typeof vi.fn>
  drawImage: ReturnType<typeof vi.fn>
}

type FakeTrack = { stop: ReturnType<typeof vi.fn> }

type RecorderInstance = {
  state: string
  mimeType: string
  options: { mimeType: string; videoBitsPerSecond: number }
  started: number
  timeslice?: number
  stopped: number
  ondataavailable: ((event: { data: Blob | null }) => void) | null
  onerror: ((event: { error?: unknown }) => void) | null
  onstop: (() => void) | null
  start(): void
  stop(): void
  emit(data: Blob | null): void
  fail(error: unknown): void
}

type PutCall = {
  data: Uint8ClampedArray
  width: number
  height: number
  dx: number
  dy: number
}

type SetupOptions = {
  supported?: readonly string[]
  noMediaRecorder?: boolean
  noCaptureStream?: boolean
  recorderMimeType?: string
}

type Harness = {
  ctx: FakeCtx
  canvas: { width: number; height: number; getContext: ReturnType<typeof vi.fn>; captureStream?: ReturnType<typeof vi.fn> }
  createElement: ReturnType<typeof vi.fn>
  tracks: FakeTrack[]
  recorders: RecorderInstance[]
  puts: PutCall[]
  isTypeSupported: ReturnType<typeof vi.fn>
  captureStream: ReturnType<typeof vi.fn> | undefined
}

function setup(options: SetupOptions = {}): Harness {
  const tracks: FakeTrack[] = [{ stop: vi.fn() }]
  const stream = { getTracks: () => tracks }
  const puts: PutCall[] = []
  const ctx: FakeCtx = {
    font: '',
    textBaseline: '',
    fillStyle: '',
    save: vi.fn(),
    restore: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: String(text).length * 7 })),
    putImageData: vi.fn((image: { data: Uint8ClampedArray; width: number; height: number }, dx: number, dy: number) => {
      puts.push({ data: image.data, width: image.width, height: image.height, dx, dy })
    }),
    drawImage: vi.fn(),
  }
  const canvas: Harness['canvas'] = {
    width: 0,
    height: 0,
    getContext: vi.fn((kind: string) => kind === '2d' ? ctx : null),
  }
  let captureStream: ReturnType<typeof vi.fn> | undefined
  if (!options.noCaptureStream) {
    captureStream = vi.fn((_fps: number) => stream)
    canvas.captureStream = captureStream
  }
  const createElement = vi.fn((tag: string) => {
    if (tag !== 'canvas') throw new Error(`unexpected element ${tag}`)
    return canvas
  })
  vi.stubGlobal('document', { createElement })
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

  const recorders: RecorderInstance[] = []
  const supported = new Set(options.supported ?? ['video/mp4;codecs=avc1', 'video/webm'])
  const isTypeSupported = vi.fn((type: string) => supported.has(type))
  if (options.noMediaRecorder) {
    vi.stubGlobal('MediaRecorder', undefined)
  } else {
    class FakeMediaRecorder {
      static isTypeSupported = isTypeSupported
      state = 'inactive'
      mimeType: string
      started = 0
      stopped = 0
      ondataavailable: ((event: { data: Blob | null }) => void) | null = null
      onerror: ((event: { error?: unknown }) => void) | null = null
      onstop: (() => void) | null = null
      readonly options: { mimeType: string; videoBitsPerSecond: number }
      constructor(readonly stream: unknown, init: { mimeType: string; videoBitsPerSecond: number }) {
        this.options = init
        this.mimeType = options.recorderMimeType ?? init.mimeType
        recorders.push(this as unknown as RecorderInstance)
      }
      timeslice?: number
      start(timeslice?: number) {
        this.timeslice = timeslice
        this.state = 'recording'
        this.started++
      }
      stop() {
        if (this.state === 'inactive') throw new Error('InvalidStateError')
        this.state = 'inactive'
        this.stopped++
        this.ondataavailable?.({ data: new Blob(['chunk'], { type: this.mimeType }) })
        this.onstop?.()
      }
      emit(data: Blob | null) {
        this.ondataavailable?.({ data })
      }
      fail(error: unknown) {
        this.onerror?.({ error })
      }
    }
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
  }
  return { ctx, canvas, createElement, tracks, recorders, puts, isTypeSupported, captureStream }
}

function source(w = 2000, h = 1500): Source {
  return { bitmap: {} as CanvasImageSource, w, h }
}

function makeSteps(): ReplayStep[] {
  const first = newRecipe()
  first.exposure = 0.5
  first.geo.crop = [0.1, 0.2, 0.5, 0.5]
  first.spots = [{ x: 0.1, y: 0.2, r: 0.05, dx: 0.01, dy: 0.02, g: 1 }]
  first.masks = [newMask('radial', { id: 1, adj: { ...newAdj(), exposure: 1 } })]
  const second = newRecipe()
  second.exposure = 1.5
  second.geo.crop = [0.2, 0.1, 0.6, 0.6]
  second.spots = [{ x: 0.5, y: 0.5, r: 0.1, dx: -0.05, dy: 0.04, g: 0.8 }]
  second.look = 'apricot'
  second.lookAmt = 80
  second.masks = [newMask('radial', { id: 1, adj: { ...newAdj(), exposure: 2 } })]
  return [{ label: 'Develop: First', P: first }, { label: 'Claude: Second', P: second }]
}

beforeEach(() => {
  vi.useFakeTimers()
  mock.state.sessions.length = 0
  mock.state.renders.length = 0
  mock.state.cpuRenders.length = 0
  mock.state.disposed = 0
  mock.state.hook = undefined
  mock.state.failGL = undefined
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('pure helpers', () => {
  test('replaySteps thins long histories while preserving first, last and even indices', () => {
    const make = (n: number): ReplayStep[] =>
      Array.from({ length: n }, (_, i) => ({ label: `S${i}`, P: newRecipe() }))
    const twelve = make(12)
    expect(replaySteps(twelve).map(s => s.label)).toEqual(twelve.map(s => s.label))
    const thirteen = make(13)
    expect(replaySteps(thirteen).map(s => s.label)).toEqual(['S0', 'S2', 'S4', 'S6', 'S8', 'S10', 'S12'])
    const fourteen = make(14)
    expect(replaySteps(fourteen).map(s => s.label)).toEqual(['S0', 'S2', 'S4', 'S6', 'S8', 'S10', 'S12', 'S13'])
    expect(thirteen).toHaveLength(13)
  })

  test('rawOf resets develop settings and masks while preserving geometry and spots by value', () => {
    const p = newRecipe()
    p.exposure = 2
    p.look = 'apricot'
    p.lookAmt = 55
    p.masks = [newMask('radial', { id: 3 })]
    p.geo.crop = [0.1, 0.2, 0.3, 0.4]
    p.geo.angle = 12
    p.spots = [{ x: 0.2, y: 0.3, r: 0.05, dx: 0.01, dy: -0.02, g: 0.7 }]
    const r = rawOf(p)
    expect(r).not.toBe(p)
    expect(r.exposure).toBe(0)
    expect(r.look).toBe('none')
    expect(r.lookAmt).toBe(70)
    expect(r.masks).toEqual([])
    expect(r.geo).toEqual(p.geo)
    expect(r.spots).toEqual(p.spots)
    expect(r.geo).not.toBe(p.geo)
    expect(r.spots).not.toBe(p.spots)
    expect(r.spots[0]).not.toBe(p.spots[0])
    r.geo.crop[0] = 0.9
    r.spots[0].x = 0.9
    expect(p.geo.crop[0]).toBe(0.1)
    expect(p.spots[0].x).toBe(0.2)
    const noSpots = { ...p, spots: undefined } as unknown as Recipe
    expect(rawOf(noSpots).spots).toEqual([])
  })

  test('cloneRecipe deep-copies recipe data and keeps mask rasters by reference', () => {
    const p = newRecipe()
    const raster = new Uint8Array([1, 2, 3])
    const base = new Uint8Array([4, 5, 6])
    p.masks = [newMask('brush', { id: 1, raster, base, refined: true })]
    p.geo.angle = 7
    const c = cloneRecipe(p)
    expect(c).not.toBe(p)
    expect(c.geo).toEqual(p.geo)
    expect(c.geo).not.toBe(p.geo)
    expect(c.masks[0]).not.toBe(p.masks[0])
    expect(c.masks[0].raster).toBe(raster)
    expect(c.masks[0].base).toBe(base)
    expect(c.masks[0].adj).not.toBe(p.masks[0].adj)
    c.masks[0].adj.exposure = 3
    c.geo.angle = 9
    expect(p.masks[0].adj.exposure).toBe(0)
    expect(p.geo.angle).toBe(7)
  })

  test('lerpP interpolates sliders, look strength, HSL, grade sat/lum and mask adj like legacy', () => {
    const a = newRecipe()
    const b = newRecipe()
    a.exposure = 0
    b.exposure = 2
    a.look = 'none'
    b.look = 'apricot'
    a.lookAmt = 70
    b.lookAmt = 60
    a.lookMood = 0
    b.lookMood = 80
    b.curve.rgb = [[0, 0.1], [1, 0.9]]
    a.hsl[2] = [10, 20, 30]
    b.hsl[2] = [30, 60, 90]
    a.grade.sh = [10, 20, 30]
    b.grade.sh = [110, 60, 90]
    a.grade.mid = [20, 40, 50]
    b.grade.mid = [120, 80, 10]
    a.grade.hi = [30, 60, 70]
    b.grade.hi = [130, 100, 90]
    a.grade.blend = 10
    b.grade.blend = 90
    a.grade.balance = -5
    b.grade.balance = 15
    const raster = new Uint8Array([7, 8])
    a.masks = [newMask('radial', { id: 1, adj: { ...newAdj(), exposure: 1, contrast: 10 } })]
    b.masks = [newMask('radial', { id: 1, adj: { ...newAdj(), exposure: 3, contrast: 30 }, raster })]
    b.masks.push(newMask('linear', { id: 2, adj: { ...newAdj(), exposure: 4 } }))

    const out = lerpP(a, b, 0.5)
    expect(out.exposure).toBe(1)
    expect(out.look).toBe('apricot')
    expect(out.lookAmt).toBe(30) // look changed: legacy uses b.lookAmt * t
    expect(out.lookMood).toBe(40)
    expect(out.curve.rgb).toEqual(b.curve.rgb)
    expect(out.hsl[2]).toEqual([20, 40, 60])
    expect(out.grade.sh).toEqual([110, 40, 60]) // hue stays from b; sat/lum lerp
    expect(out.grade.mid).toEqual([120, 60, 30])
    expect(out.grade.hi).toEqual([130, 80, 80])
    expect(out.grade.blend).toBe(90)
    expect(out.grade.balance).toBe(15)
    expect(out.masks[0].adj.exposure).toBe(2)
    expect(out.masks[0].adj.contrast).toBe(20)
    expect(out.masks[0].raster).toBe(raster)
    expect(out.masks[1].adj.exposure).toBe(2) // missing in a: starts from 0
    expect(a.exposure).toBe(0)
    expect(b.exposure).toBe(2)
    expect(out.masks[0]).not.toBe(b.masks[0])
    expect(out.masks[0].adj).not.toBe(b.masks[0].adj)

    const sameA = newRecipe()
    const sameB = newRecipe()
    sameA.look = 'apricot'
    sameB.look = 'apricot'
    sameA.lookAmt = 20
    sameB.lookAmt = 80
    expect(lerpP(sameA, sameB, 0.5).lookAmt).toBe(50)
  })

  test('fixReplayRecipe clones the step and applies final geometry and spots', () => {
    const step = newRecipe()
    step.exposure = 1
    step.geo.angle = 5
    step.spots = [{ x: 0.1, y: 0.1, r: 0.02, dx: 0, dy: 0, g: 1 }]
    const geo = newRecipe().geo
    geo.crop = [0.2, 0.2, 0.5, 0.5]
    geo.angle = 30
    const spots = [{ x: 0.8, y: 0.7, r: 0.1, dx: 0.05, dy: -0.05, g: 0.5 }]
    const out = fixReplayRecipe(step, geo, spots)
    expect(out.exposure).toBe(1)
    expect(out.geo).toEqual(geo)
    expect(out.geo).not.toBe(geo)
    expect(out.spots).toEqual(spots)
    expect(out.spots).not.toBe(spots)
    expect(step.geo.angle).toBe(5)
    out.geo.angle = 0
    out.spots[0].x = 0
    expect(geo.angle).toBe(30)
    expect(spots[0].x).toBe(0.8)
  })

  test('selectReplayMime prefers mp4 and falls back to webm with its extension', () => {
    expect(selectReplayMime(() => true)).toEqual({ mime: 'video/mp4;codecs=avc1', extension: 'mp4' })
    expect(selectReplayMime(type => type === 'video/mp4')).toEqual({ mime: 'video/mp4', extension: 'mp4' })
    expect(selectReplayMime(type => type === 'video/webm;codecs=vp9')).toEqual({ mime: 'video/webm;codecs=vp9', extension: 'webm' })
    expect(selectReplayMime(type => type === 'video/webm')).toEqual({ mime: 'video/webm', extension: 'webm' })
    expect(selectReplayMime(() => false)).toBeNull()
    expect(selectReplayMime(() => { throw new Error('boom') })).toBeNull()
  })

  test('replayDims fits within 960 px and rounds to even dimensions', () => {
    expect(replayDims({ w: 4000, h: 3000 }, newRecipe().geo)).toEqual({ w: 960, h: 720, scale: 0.24 })
    expect(replayDims({ w: 500, h: 400 }, newRecipe().geo)).toEqual({ w: 500, h: 400, scale: 1 })
    expect(replayDims({ w: 501, h: 401 }, newRecipe().geo)).toEqual({ w: 502, h: 402, scale: 1 })
    expect(replayDims({ w: 8, h: 100000 }, newRecipe().geo)).toEqual({ w: 2, h: 960, scale: 960 / 100000 })
    const rotated = newRecipe().geo
    rotated.rot = 1
    expect(replayDims({ w: 4000, h: 3000 }, rotated)).toEqual({ w: 720, h: 960, scale: 0.24 })
  })
})

describe('exportReplay', () => {
  test('records raw, interpolated and final frames with labels, opaque alpha, mp4 and cleanup', async () => {
    const h = setup({ supported: ['video/mp4;codecs=avc1', 'video/webm'] })
    const steps = makeSteps()
    const progress: number[] = []
    const p = exportReplay(source(2000, 1500), steps, { onProgress: v => progress.push(v) })
    await vi.advanceTimersByTimeAsync(6000)
    const blob = await p

    expect(blob.type).toBe('video/mp4;codecs=avc1')
    expect(blob.size).toBeGreaterThan(0)
    expect(h.captureStream).toHaveBeenCalledWith(30)
    expect(h.recorders).toHaveLength(1)
    const rec = h.recorders[0]
    expect(rec.timeslice).toBeGreaterThan(0)
    expect(rec.timeslice).toBeLessThanOrEqual(1000)
    expect(rec.options).toEqual({ mimeType: 'video/mp4;codecs=avc1', videoBitsPerSecond: 5e6 })
    expect(rec.state).toBe('inactive')
    expect(rec.stopped).toBe(1)
    expect(h.tracks[0].stop).toHaveBeenCalledTimes(1)
    expect(mock.state.sessions).toHaveLength(1)
    expect(mock.state.disposed).toBe(1)
    expect(progress).toEqual([0.5, 1])

    // 11 raw + 10 per step * 2 steps + 14 final = 45 paints
    expect(mock.state.renders).toHaveLength(45)
    const first = mock.state.renders[0]
    expect(first).toMatchObject({ w: 960, h: 720 })
    // final geo crop is 0.6 x 0.6 of 2000x1500 -> 1200x900, scaled by 960/1200
    expect(first.options).toEqual({ scale: 0.8, sel: -1, outSharp: 0, seed: 0 })
    expect(first.recipe.exposure).toBe(0)
    expect(first.recipe.look).toBe('none')
    expect(first.recipe.masks).toEqual([])
    expect(first.recipe.geo).toEqual(steps[1].P.geo)
    expect(first.recipe.spots).toEqual(steps[1].P.spots)

    const last = mock.state.renders[44]
    expect(last.recipe.exposure).toBe(1.5)
    expect(last.recipe.look).toBe('apricot')
    expect(last.recipe.lookAmt).toBe(80)
    expect(last.recipe.geo).toEqual(steps[1].P.geo)

    expect(h.puts).toHaveLength(45)
    for (const put of h.puts) {
      expect(put.width).toBe(960)
      expect(put.height).toBe(720)
      expect(put.dx).toBe(0)
      expect(put.dy).toBe(0)
      expect(put.data.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true)
    }

    const labels = h.ctx.fillText.mock.calls.map(call => call[0] as string)
    expect(labels[0]).toBe('As shot')
    expect(labels).toContain('First')
    expect(labels).toContain('Second')
    expect(labels[labels.length - 1]).toBe('Edited in Photograph')
    expect(labels).not.toContain('Develop: First')
    expect(labels).not.toContain('Claude: Second')
  })

  test('falls back to webm and reports the recorder true MIME', async () => {
    const h = setup({ supported: ['video/webm;codecs=vp9'] })
    const p = exportReplay(source(500, 400), makeSteps())
    await vi.advanceTimersByTimeAsync(6000)
    const blob = await p
    expect(h.recorders[0].options.mimeType).toBe('video/webm;codecs=vp9')
    expect(blob.type).toBe('video/webm;codecs=vp9')
    expect(mock.state.disposed).toBe(1)
  })

  test('uses the selected webm MIME when the recorder reports an empty mimeType', async () => {
    const h = setup({ supported: ['video/webm'], recorderMimeType: '' })
    const p = exportReplay(source(500, 400), makeSteps())
    await vi.advanceTimersByTimeAsync(6000)
    const blob = await p
    expect(h.recorders[0].options.mimeType).toBe('video/webm')
    expect(blob.type).toBe('video/webm')
  })

  test('falls back to CPU render2D when WebGL2 is unavailable', async () => {
    const h = setup({ supported: ['video/mp4'] })
    mock.state.failGL = new Error('Photograph: WebGL2 is not available for this canvas.')
    const p = exportReplay(source(500, 400), makeSteps())
    await vi.advanceTimersByTimeAsync(6000)
    const blob = await p
    expect(blob.type).toBe('video/mp4')
    expect(mock.state.renders).toHaveLength(1)
    expect(mock.state.cpuRenders).toHaveLength(45)
    expect(mock.state.cpuRenders[0]).toMatchObject({ w: 300, h: 240, full: false })
    expect(h.puts).toHaveLength(0)
    expect(h.ctx.drawImage).toHaveBeenCalledTimes(45)
    expect(mock.state.disposed).toBe(1)
    expect(h.tracks[0].stop).toHaveBeenCalledTimes(1)
  })

  test('rejects histories with fewer than two steps before DOM or session work', async () => {
    const h = setup()
    await expect(exportReplay(source(), [])).rejects.toThrow('Make an edit first: the replay plays your History.')
    await expect(exportReplay(source(), [{ label: 'Only', P: newRecipe() }]))
      .rejects.toThrow('Make an edit first: the replay plays your History.')
    expect(mock.state.sessions).toHaveLength(0)
    expect(h.createElement).not.toHaveBeenCalled()
  })

  test('pre-aborted signal rejects with AbortError before DOM, session or progress', async () => {
    const h = setup()
    const controller = new AbortController()
    controller.abort()
    const progress: number[] = []
    await expect(exportReplay(source(), makeSteps(), {
      signal: controller.signal, onProgress: v => progress.push(v),
    })).rejects.toMatchObject({ name: 'AbortError' })
    expect(mock.state.sessions).toHaveLength(0)
    expect(h.createElement).not.toHaveBeenCalled()
    expect(progress).toEqual([])
  })

  test('rejects clearly when MediaRecorder is unavailable', async () => {
    const h = setup({ noMediaRecorder: true })
    await expect(exportReplay(source(), makeSteps())).rejects.toThrow(/MediaRecorder is unavailable/)
    expect(mock.state.sessions).toHaveLength(0)
    expect(h.createElement).not.toHaveBeenCalled()
  })

  test('rejects clearly when no video MIME is supported', async () => {
    const h = setup({ supported: [] })
    await expect(exportReplay(source(), makeSteps())).rejects.toThrow(/no supported video format/i)
    expect(mock.state.sessions).toHaveLength(0)
    expect(h.createElement).not.toHaveBeenCalled()
  })

  test('rejects clearly when canvas captureStream is unavailable', async () => {
    const h = setup({ supported: ['video/mp4'], noCaptureStream: true })
    await expect(exportReplay(source(), makeSteps())).rejects.toThrow(/canvas capture is unavailable/)
    expect(h.createElement).toHaveBeenCalledTimes(1)
    expect(mock.state.sessions).toHaveLength(0)
  })

  test('render failure stops the recorder, tracks and session', async () => {
    const h = setup({ supported: ['video/mp4'] })
    mock.state.hook = (_session, index) => {
      if (index === 2) throw new Error('gpu failed')
    }
    const p = exportReplay(source(500, 400), makeSteps())
    const rejection = expect(p).rejects.toThrow('gpu failed')
    await vi.advanceTimersByTimeAsync(200)
    await rejection
    expect(mock.state.sessions).toHaveLength(1)
    expect(mock.state.disposed).toBe(1)
    expect(h.recorders).toHaveLength(1)
    expect(h.recorders[0].started).toBe(1)
    expect(h.recorders[0].state).toBe('inactive')
    expect(h.recorders[0].stopped).toBe(1)
    expect(h.tracks[0].stop).toHaveBeenCalledTimes(1)
  })

  test('aborting mid-recording rejects with AbortError and cleans up everything', async () => {
    const h = setup({ supported: ['video/mp4'] })
    const controller = new AbortController()
    mock.state.hook = (_session, index) => {
      if (index === 1) controller.abort()
    }
    const p = exportReplay(source(500, 400), makeSteps(), { signal: controller.signal })
    const rejection = expect(p).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(100)
    await rejection
    expect(mock.state.disposed).toBe(1)
    expect(h.tracks[0].stop).toHaveBeenCalledTimes(1)
    expect(h.recorders).toHaveLength(1)
    expect(h.recorders[0].started).toBe(1)
    expect(h.recorders[0].state).toBe('inactive')
    expect(h.recorders[0].stopped).toBe(1)
  })

  test('surfaces recorder errors and cleans up', async () => {
    const h = setup({ supported: ['video/mp4'] })
    mock.state.hook = () => {
      const rec = h.recorders[0]
      if (rec && rec.state === 'recording') rec.fail(new Error('encoder failed'))
    }
    const p = exportReplay(source(500, 400), makeSteps())
    const rejection = expect(p).rejects.toThrow('encoder failed')
    await vi.advanceTimersByTimeAsync(100)
    await rejection
    expect(mock.state.disposed).toBe(1)
    expect(h.tracks[0].stop).toHaveBeenCalledTimes(1)
    expect(h.recorders[0].state).toBe('inactive')
    expect(h.recorders[0].stopped).toBe(1)
  })

  test('aborts when accumulated recorder chunks exceed the memory bound', async () => {
    const h = setup({ supported: ['video/mp4'] })
    mock.state.hook = () => {
      const rec = h.recorders[0]
      if (rec && rec.state === 'recording') rec.emit({ size: MAX_REPLAY_BYTES + 1 } as unknown as Blob)
    }
    const p = exportReplay(source(500, 400), makeSteps())
    const rejection = expect(p).rejects.toThrow(/maximum size/i)
    await vi.advanceTimersByTimeAsync(100)
    await rejection
    expect(mock.state.disposed).toBe(1)
    expect(h.tracks[0].stop).toHaveBeenCalledTimes(1)
    expect(h.recorders[0].state).toBe('inactive')
    expect(h.recorders[0].stopped).toBe(1)
  })
})
