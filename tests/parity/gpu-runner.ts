import { EngineSession } from '../../src/engine/gl/engine'
import type { ViewOptions } from '../../src/engine/gl/pipeline'
import type { RenderOptions } from '../../src/engine/gl/uniforms'
import { newAdj, newMask, newRecipe, type Mask, type MaskAdj, type Recipe } from '../../src/engine/model/recipe'

type Stats = { p50: number; air?: number[] }
type LegacyPhoto = { img: unknown; stats: Stats }
type Legacy = {
  newP(): Recipe
  LOOKS: { id: string }[]
  GL: boolean
  mode: string
  float: boolean
  makePhoto(canvas: HTMLCanvasElement, w: number, h: number, statsOverride?: Stats): LegacyPhoto
  makePipe(): unknown
  view(pipe: unknown, options: ViewOptions): HTMLCanvasElement
  freePipe(pipe: unknown): void
  freePhoto(photo: LegacyPhoto): void
  renderGL(pipe: unknown, img: unknown, p: Recipe, w: number, h: number, o: RenderOptions): Uint8Array
}

declare const legacy: Legacy

type Source = { name: string; bitmap: HTMLCanvasElement; w: number; h: number }
type Pair = { legacy: LegacyPhoto; pipe: unknown; session: EngineSession; canvas: HTMLCanvasElement }
type Rendered = { legacy: Uint8Array; port: Uint8Array }
type Difference = { name: string; rmse: number; max: number; firstByte: number; mismatches: number }

const SEED = 23
const SCALE = 1
const MASK_RES = 768

async function loadSource(src: string): Promise<Source> {
  const image = new Image()
  image.src = src
  await image.decode()
  const w = 96, h = 64
  const bitmap = document.createElement('canvas')
  bitmap.width = w
  bitmap.height = h
  bitmap.getContext('2d')!.drawImage(image, 0, 0, w, h)
  return { name: 'webp', bitmap, w, h }
}

function colorRamp(w: number, h: number): Source {
  const bitmap = document.createElement('canvas')
  bitmap.width = w
  bitmap.height = h
  const context = bitmap.getContext('2d')!
  const ramp = context.createImageData(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    ramp.data.set([255 * x / (w - 1), 255 * y / (h - 1), y < h / 2 ? 255 : 0, 255], (y * w + x) * 4)
  }
  context.putImageData(ramp, 0, 0)
  return { name: 'ramp', bitmap, w, h }
}

function createPair(source: Source, force: '8bit' | undefined, statsOverride?: Stats): Pair {
  const photo = legacy.makePhoto(source.bitmap, source.w, source.h, statsOverride)
  const canvas = document.createElement('canvas')
  canvas.width = source.w
  canvas.height = source.h
  const session = new EngineSession({ ...source, stats: photo.stats }, force, canvas)
  return { legacy: photo, pipe: legacy.makePipe(), session, canvas }
}

function disposePair(pair: Pair) {
  legacy.freePipe(pair.pipe)
  legacy.freePhoto(pair.legacy)
  pair.session.dispose()
}

function makeRaster(kind: number) {
  const out = new Uint8Array(MASK_RES * MASK_RES)
  for (let y = 0; y < MASK_RES; y++) for (let x = 0; x < MASK_RES; x++) {
    const u = (x + 0.5) / MASK_RES, v = (y + 0.5) / MASK_RES
    let value: number
    if (kind === 0) {
      const dx = (u - 0.5) / 0.34, dy = (v - 0.45) / 0.4
      const circle = Math.max(0, Math.min(1, (1 - Math.hypot(dx, dy)) * 2.4))
      value = circle * (0.35 + 0.65 * u)
    } else {
      const band = Math.max(0, Math.min(1, (v - 0.2) / 0.25)) * Math.max(0, Math.min(1, (0.8 - v) / 0.25))
      const holes = 0.5 + 0.5 * Math.sin((u * 7 + v * 4) * Math.PI * 2)
      value = band * (0.3 + 0.7 * holes) * (0.4 + 0.6 * (1 - u))
    }
    out[y * MASK_RES + x] = Math.round(255 * value)
  }
  return out
}

function makeMask(type: Mask['type'], extra: Partial<Omit<Mask, 'adj'>> & { adj?: Partial<MaskAdj> }) {
  return newMask(type, { ...extra, adj: { ...newAdj(), ...extra.adj } })
}

function pixelAt(bytes: Uint8Array, w: number, x: number, y: number) {
  const i = (y * w + x) * 4
  return [bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]
}

export async function compare(src: string, expectedMode: 'gl16' | 'gl8') {
  if (!legacy.GL) throw new Error('Legacy WebGL2 is unavailable; refusing to compare against the Canvas 2D fallback')
  if (legacy.mode !== expectedMode) throw new Error(`Legacy mode is ${legacy.mode}, expected ${expectedMode}`)
  if (legacy.float !== (expectedMode === 'gl16')) {
    throw new Error(`Legacy float support is ${legacy.float}, expected ${expectedMode === 'gl16'}`)
  }

  const force = expectedMode === 'gl8' ? '8bit' : undefined
  const webp = await loadSource(src)
  const ramp = colorRamp(96, 64)
  const webpPair = createPair(webp, force)
  const rampPair = createPair(ramp, force)
  const differences: Difference[] = []
  const baseline = new Map<string, Uint8Array>()
  let renders = 0, pixelsCompared = 0

  function validateBytes(label: string, bytes: Uint8Array, width: number, height: number) {
    if (!(bytes instanceof Uint8Array)) throw new Error(`${label}: expected Uint8Array`)
    if (bytes.length !== width * height * 4) throw new Error(`${label}: got ${bytes.length} bytes for ${width}x${height}`)
    let min = 255, max = 0
    for (let i = 0; i < bytes.length; i += 4) {
      const r = bytes[i], g = bytes[i + 1], b = bytes[i + 2]
      min = Math.min(min, r, g, b)
      max = Math.max(max, r, g, b)
    }
    if (max - min < 12) throw new Error(`${label}: blank or flat output (range ${min}..${max})`)
  }

  function compareBytes(name: string, expected: Uint8Array, actual: Uint8Array, width: number, height: number,
    baselineKey?: string): Rendered {
    validateBytes(`${name}/legacy`, expected, width, height)
    validateBytes(`${name}/port`, actual, width, height)

    let sum = 0, max = 0, firstByte = -1, mismatches = 0
    for (let i = 0; i < expected.length; i++) {
      const delta = Math.abs(expected[i] - actual[i])
      if (delta) {
        if (firstByte < 0) firstByte = i
        mismatches++
        if (delta > max) max = delta
        sum += delta * delta
      }
    }
    const rmse = Math.sqrt(sum / expected.length)
    if (mismatches) differences.push({ name, rmse, max, firstByte, mismatches })

    if (baselineKey) {
      const base = baseline.get(baselineKey)
      if (!base) throw new Error(`${name}: missing baseline ${baselineKey}`)
      if (base.length !== expected.length) throw new Error(`${name}: baseline dimensions do not match`)
      let changeMax = 0, changed = 0
      for (let i = 0; i < base.length; i += 4) {
        let pixelChanged = false
        for (let c = 0; c < 3; c++) {
          const delta = Math.abs(base[i + c] - expected[i + c])
          if (delta) pixelChanged = true
          if (delta > changeMax) changeMax = delta
        }
        if (pixelChanged) changed++
      }
      if (changeMax < 2 || changed < width * height * 0.002) {
        throw new Error(`${name}: edit is trivial vs baseline (max ${changeMax}, ${changed} changed pixels)`)
      }
    }

    renders++
    pixelsCompared += width * height
    return { legacy: expected, port: actual }
  }

  function editCase(name: string, pair: Pair, edit: (p: Recipe) => void = () => {}, width = 96, height = 64,
    options: RenderOptions = { scale: SCALE, seed: SEED }, baselineKey?: string) {
    const p = legacy.newP()
    edit(p)
    Object.assign(pair.session.recipe, newRecipe())
    edit(pair.session.recipe)
    const expected = legacy.renderGL(pair.pipe, pair.legacy.img, p, width, height, options)
    const actual = pair.session.renderGL(width, height, options)
    if (pair.session.glMode !== expectedMode) {
      throw new Error(`${name}: port glMode is ${String(pair.session.glMode)}, expected ${expectedMode}`)
    }
    return compareBytes(name, expected, actual, width, height, baselineKey)
  }

  function screenCase(name: string, pair: Pair, options: ViewOptions) {
    // Read like a canvas consumer, not readPixels: the display pass alone must flip Y.
    const { width, height } = pair.canvas
    const snapshot = (canvas: HTMLCanvasElement) => {
      const copy = document.createElement('canvas')
      copy.width = width
      copy.height = height
      const ctx = copy.getContext('2d')!
      ctx.drawImage(canvas, 0, 0)
      return new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer)
    }
    const expected = snapshot(legacy.view(pair.pipe, options))
    pair.session.view([0, 0, 1, 1], options)
    return compareBytes(name, expected, snapshot(pair.canvas), width, height)
  }

  function checkRampOrientation(name: string, rendered: Rendered, w: number, h: number,
    vertical: 'normal' | 'flipped', horizontal: 'normal' | 'flipped') {
    for (const side of ['legacy', 'port'] as const) {
      const bytes = rendered[side]
      const top = pixelAt(bytes, w, Math.floor(w / 2), 0)
      const bottom = pixelAt(bytes, w, Math.floor(w / 2), h - 1)
      const left = pixelAt(bytes, w, 0, Math.floor(h / 4))
      const right = pixelAt(bytes, w, w - 1, Math.floor(h / 4))
      const verticalOk = vertical === 'normal' ? top[2] > bottom[2] + 50 : bottom[2] > top[2] + 50
      if (!verticalOk) {
        throw new Error(`${name}/${side}: unexpected vertical orientation (top blue ${top[2]}, bottom blue ${bottom[2]})`)
      }
      const horizontalOk = horizontal === 'normal' ? right[0] > left[0] + 80 : left[0] > right[0] + 80
      if (!horizontalOk) {
        throw new Error(`${name}/${side}: unexpected horizontal orientation (left red ${left[0]}, right red ${right[0]})`)
      }
    }
  }

  try {
    const baseOpts: RenderOptions = { scale: SCALE, seed: SEED }
    const webpKey = 'webp:96x64'
    const rampKey = 'ramp:96x64'

    // Neutral baseline and orientation contract: top-first output, asymmetric flips.
    const neutral = editCase('neutral', webpPair)
    baseline.set(webpKey, neutral.legacy)

    const rampNeutral = editCase('ramp neutral', rampPair)
    baseline.set(rampKey, rampNeutral.legacy)
    checkRampOrientation('ramp neutral', rampNeutral, 96, 64, 'normal', 'normal')
    const display = screenCase('ramp screen', rampPair, { bg: 0, split: 0, nearest: true })
    checkRampOrientation('ramp screen', display, 96, 64, 'normal', 'normal')

    const rampFlipV = editCase('ramp flipV', rampPair, p => { p.geo.flipV = true }, 96, 64, baseOpts, rampKey)
    checkRampOrientation('ramp flipV', rampFlipV, 96, 64, 'flipped', 'normal')

    const rampFlipH = editCase('ramp flipH', rampPair, p => { p.geo.flipH = true }, 96, 64, baseOpts, rampKey)
    checkRampOrientation('ramp flipH', rampFlipH, 96, 64, 'normal', 'flipped')

    // Curves, light and colour.
    editCase('curves and light', webpPair, p => {
      Object.assign(p, {
        exposure: 0.55, contrast: -12, shadows: 38, highlights: -65, blacks: 12, whites: -18,
        temp: 28, tint: -8, saturation: 18, vibrance: 40, vignette: 30, vigMid: 35, vigFeather: 60,
        pcSh: -24, pcDa: 34, pcLi: -27, pcHi: 9, pcS1: 18, pcS2: 55, pcS3: 82,
      })
      p.curve.rgb = [[0, 0.08], [0.4, 0.35], [0.6, 0.75], [1, 1]]
      p.curve.r = [[0, 0], [0.7, 0.8], [1, 0.95]]
      p.curve.g = [[0, 0.02], [1, 0.99]]
      p.curve.b = [[0, 0.1], [0.5, 0.42], [1, 1]]
    }, 96, 64, baseOpts, webpKey)

    editCase('hsl and grade', webpPair, p => {
      Object.assign(p, { saturation: 10, vibrance: 15 })
      p.hsl = [[12, 25, -5], [-8, 10, 4], [4, -18, 2], [28, -34, -12], [6, 18, 4], [-12, 22, -6], [8, 0, 0], [14, 0, 6]]
      p.grade = { sh: [210, 25, -8], mid: [40, 12, 3], hi: [35, 20, 6], blend: 65, balance: -25 }
    }, 96, 64, baseOpts, webpKey)

    for (const { id: look } of legacy.LOOKS) {
      if (look === 'none') continue
      editCase(`look ${look}`, webpPair, p => {
        Object.assign(p, { look, lookAmt: 85, lookMood: -30 })
      }, 96, 64, baseOpts, webpKey)
    }

    editCase('guided dehaze', webpPair, p => { p.dehaze = 80 }, 96, 64, baseOpts, webpKey)
    editCase('masked dehaze', rampPair, p => {
      p.masks = [makeMask('linear', { adj: { dehaze: -55 } })]
    }, 96, 64, baseOpts, rampKey)

    // Geometry, perspective and lens.
    editCase('crop and rotate', webpPair, p => {
      p.geo = { ...p.geo, crop: [0.125, 0.25, 0.75, 0.5], rot: 1, angle: 7, flipH: true, flipV: false }
    }, 48, 48, baseOpts)

    editCase('full ignores crop', webpPair, p => {
      p.geo = { ...p.geo, crop: [0.1, 0.2, 0.4, 0.5], rot: 3, angle: 0, flipH: false, flipV: true }
    }, 64, 96, { ...baseOpts, full: true })

    editCase('perspective and lens', webpPair, p => {
      p.geo = { ...p.geo, perspV: 35, perspH: -25, angle: -5, flipV: true }
      Object.assign(p, { lensDist: 30, lensVig: -25, defringeP: 55, defringeG: 35, ca: 25 })
    }, 96, 64, baseOpts, webpKey)

    // Detail, noise reduction and output sharpening.
    editCase('nr and sharpen', webpPair, p => {
      Object.assign(p, {
        nr: 55, nrColor: 40, sharpen: 90, sharpRadius: 1.8, sharpDetail: 65, sharpMask: 25,
        texture: 45, clarity: 35,
      })
    }, 96, 64, baseOpts, webpKey)

    editCase('output sharpening', webpPair, p => {
      Object.assign(p, { clarity: 15 })
    }, 96, 64, { ...baseOpts, outSharp: 0.7 }, webpKey)

    // Bloom/halation and the finishing FX stack.
    editCase('bloom halation glow', webpPair, p => {
      Object.assign(p, { halation: 55, bloom: 35, glow: 30, diffuse: 35, vignette: 25, vigMid: 40, vigFeather: 55 })
    }, 96, 64, baseOpts, webpKey)

    editCase('film fx and grain', webpPair, p => {
      Object.assign(p, {
        tilt: 45, tiltPos: 35, tiltWidth: 35, tiltAngle: 25,
        motion: 35, motionAngle: 60,
        dust: 35, scratches: 40, leak: 35, leakType: 2, leakRot: 40, leakMode: 1, fxSeed: 19,
        grain: 55, grainSize: 40, grainRough: 55, vignette: 20,
      })
    }, 96, 64, baseOpts, webpKey)

    // Local masks: grouped vector masks and raster layers.
    editCase('vector masks', webpPair, p => {
      p.masks = [
        makeMask('linear', { p0: [0.5, 0.05], p1: [0.5, 0.55], adj: { exposure: -0.55, contrast: 12, temp: 18, highlights: -20 } }),
        makeMask('radial', { c: [0.35, 0.4], r: [0.18, 0.25], feather: 70, op: 'sub' }),
        makeMask('radial', { c: [0.72, 0.6], r: [0.22, 0.18], feather: 55, rot: 30, op: 'add' }),
        makeMask('lum', { lo: 15, hi: 65, smooth: 35, op: 'int' }),
        makeMask('color', { lab: [0.65, 0.04, 0.06], tol: 40, adj: { saturation: -45, hue: 25, tint: 12, exposure: -0.2 } }),
        makeMask('radial', { c: [0.5, 0.5], r: [0.4, 0.4], feather: 80, invert: true, opacity: 60, adj: { exposure: 0.3, blacks: 20 } }),
        makeMask('linear', { on: false, adj: { exposure: -1 } }),
      ]
    }, 96, 64, baseOpts, webpKey)

    const rasterA = makeRaster(0)
    const rasterB = makeRaster(1)
    const selected = editCase('raster masks', webpPair, p => {
      p.masks = [
        makeMask('brush', {
          raster: rasterA, opacity: 85,
          adj: {
            exposure: 0.55, contrast: 5, highlights: -10, shadows: 15, whites: 10, blacks: -10,
            temp: -10, tint: 5, hue: -15, saturation: 35, texture: 15, clarity: 25, sharpen: 25, noise: 20,
          },
        }),
        makeMask('sky', {
          raster: rasterB, invert: true, opacity: 70,
          adj: { exposure: -0.35, saturation: -25, temp: 15, noise: 30 },
        }),
      ]
    }, 96, 64, { ...baseOpts, sel: 0 }, webpKey)
    if (!selected.legacy.some((byte, i) => i % 4 === 3 && byte > 0 && byte < 255)) {
      throw new Error('Expected a soft mask in the selection channel')
    }
    screenCase('split and mask overlay', webpPair, { bg: 0, split: 0.32, overlay: 0.7 })

    // Heal and clone spots.
    editCase('heal and clone', webpPair, p => {
      p.spots = [
        { x: 0.3, y: 0.35, r: 0.09, dx: 0.2, dy: 0.05, g: 1.3 },
        { x: 0.72, y: 0.6, r: 0.08, dx: -0.18, dy: -0.04, g: 1, c: 1 },
        { x: 0.5, y: 0.8, r: 0.05, dx: 0.05, dy: -0.2, g: 0.8 },
      ]
    }, 96, 64, baseOpts, webpKey)

    // Scene median affects the look LUT; compare dark and light stats sessions separately.
    const darkPair = createPair(webp, force, { p50: 0.05 })
    const lightPair = createPair(webp, force, { p50: 0.4 })
    try {
      const dark = editCase('dark stats paper', darkPair, p => { p.look = 'paper' }, 96, 64, baseOpts)
      const light = editCase('light stats paper', lightPair, p => { p.look = 'paper' }, 96, 64, baseOpts)
      let statsMax = 0
      for (let i = 0; i < dark.legacy.length; i++) statsMax = Math.max(statsMax, Math.abs(dark.legacy[i] - light.legacy[i]))
      if (statsMax < 2) throw new Error(`dark/light stats did not change the render (max ${statsMax})`)
    } finally {
      disposePair(darkPair)
      disposePair(lightPair)
    }

    // Interleaved sessions, recipe mutation, target resize and cache revisit.
    const pairA = createPair(webp, force)
    const pairB = createPair(ramp, force)
    try {
      const a1 = editCase('interleaved A', pairA, p => {
        Object.assign(p, { look: 'verde', lookAmt: 80, exposure: 0.25 })
      }, 96, 64, baseOpts)
      editCase('interleaved B', pairB, p => {
        p.geo.flipV = true
        Object.assign(p, { contrast: 20, temp: -15 })
      }, 80, 56, baseOpts)
      editCase('interleaved A resize', pairA, p => {
        Object.assign(p, { look: 'verde', lookAmt: 80, exposure: 0.25 })
      }, 64, 48, baseOpts)
      editCase('interleaved B resize', pairB, p => {
        p.geo.flipV = true
        Object.assign(p, { look: 'paper', lookAmt: 75, contrast: 20, temp: -15, vibrance: 20 })
      }, 48, 32, baseOpts)
      editCase('interleaved A crop', pairA, p => {
        Object.assign(p, { look: 'neon', lookAmt: 65 })
        p.geo = { ...p.geo, crop: [0.125, 0.25, 0.75, 0.5], rot: 1, angle: 5, flipH: true }
      }, 48, 48, baseOpts)
      editCase('interleaved B back', pairB, p => {
        p.geo.flipV = true
        p.hsl = [[0, 10, 0], [0, 0, 0], [10, -10, 0], [15, 5, -5], [0, 10, 0], [-10, 10, -5], [0, 0, 0], [0, 0, 0]]
        Object.assign(p, { grade: { sh: [220, 20, -5], mid: [50, 10, 2], hi: [30, 15, 4], blend: 55, balance: 15 } })
      }, 96, 64, baseOpts)
      const a2 = editCase('interleaved A revisit', pairA, p => {
        Object.assign(p, { look: 'verde', lookAmt: 80, exposure: 0.25 })
      }, 96, 64, baseOpts)
      for (const side of ['legacy', 'port'] as const) {
        for (let i = 0; i < a1[side].length; i++) {
          if (a1[side][i] !== a2[side][i]) {
            throw new Error(`interleaved A revisit/${side}: differs from first render at byte ${i}`)
          }
        }
      }
    } finally {
      disposePair(pairA)
      disposePair(pairB)
    }

    return { renders, pixels: pixelsCompared, differences }
  } finally {
    disposePair(webpPair)
    disposePair(rampPair)
  }
}
