import { EngineSession } from '../../src/engine/gl/engine'
import type { RenderOptions } from '../../src/engine/gl/uniforms'
import { newRecipe, type Recipe } from '../../src/engine/model/recipe'
import type { RawSource } from '../../src/engine/raw/source'

type Stats = { p50: number; air?: number[] }
type LegacyPhoto = { img: unknown; stats: Stats }
type Legacy = {
  GL: boolean
  mode: string
  float: boolean
  newP(): Recipe
  makeRawPhoto(raw: RawSource, w: number, h: number): LegacyPhoto
  makePipe(): unknown
  freePipe(pipe: unknown): void
  freePhoto(photo: LegacyPhoto): void
  renderGL(pipe: unknown, img: unknown, p: Recipe, w: number, h: number, o: RenderOptions): Uint8Array
}

declare const legacy: Legacy

type Pair = { legacy: LegacyPhoto; pipe: unknown; session: EngineSession }
type Rendered = { legacy: Uint8Array; port: Uint8Array }
type Difference = { name: string; rmse: number; max: number; firstByte: number; mismatches: number }
type DownsampleCase = { orient: number; w: number; h: number; taps: boolean }
type Headroom = { max: number; changed: number; aboveWhite: number }
type Report = {
  renders: number
  pixels: number
  differences: Difference[]
  orientations: number[]
  downsample: DownsampleCase[]
  headroom: Headroom
}

const SEED = 23
const SCALE = 1
const SENSOR_W = 64
const SENSOR_H = 40
const RANGE: readonly [number, number] = [-12, 4]
// Display white sits at sensor value 1.0: log2(display) = 0.5 * log2(sensor).
const WHITE_SENSOR = 1

function toHalf(value: number): number {
  if (value === 0) return 0
  const sign = value < 0 ? 0x8000 : 0
  const f32 = new Float32Array(1)
  const u32 = new Uint32Array(f32.buffer)
  f32[0] = Math.abs(value)
  const bits = u32[0]
  const exp = ((bits >>> 23) & 0xff) - 127
  const mantissa = bits & 0x7fffff
  if (exp > 15) return sign | 0x7c00
  if (exp < -14) {
    if (exp < -24) return sign
    const m = (mantissa | 0x800000) >>> (-14 - exp + 13)
    return sign | m
  }
  let halfExp = exp + 15
  let m = mantissa >>> 13
  const rem = mantissa & 0x1fff
  if (rem > 0x1000 || (rem === 0x1000 && (m & 1) === 1)) {
    m++
    if (m === 0x400) {
      m = 0
      halfExp++
    }
  }
  if (halfExp >= 31) return sign | 0x7c00
  return sign | (halfExp << 10) | m
}

function makeCurve() {
  const curve = new Float32Array(256)
  for (let i = 0; i < curve.length; i++) {
    const t = i / (curve.length - 1)
    const logSensor = RANGE[0] + (RANGE[1] - RANGE[0]) * t
    curve[i] = 0.5 * logSensor
  }
  return curve
}

// Asymmetric f16 sensor: directional ramps, diagonal waves, two off-axis highlights and
// a pixel checker so flips/rotations and the four-tap downsample path cannot hide.
function buildSensor(clipToWhite: boolean) {
  const data = new Uint16Array(SENSOR_W * SENSOR_H * 3)
  let aboveWhite = 0
  const encode = (value: number) => {
    if (value > WHITE_SENSOR) {
      if (!clipToWhite) aboveWhite++
      return toHalf(clipToWhite ? WHITE_SENSOR : value)
    }
    return toHalf(value)
  }
  for (let y = 0; y < SENSOR_H; y++) for (let x = 0; x < SENSOR_W; x++) {
    const u = (x + 0.5) / SENSOR_W
    const v = (y + 0.5) / SENSOR_H
    let base = -7 + 5.2 * u + 2.2 * v
      + 0.55 * Math.sin((u * 3 + v * 5) * Math.PI * 2)
      + 0.18 * Math.cos((u * 7 - v * 2) * Math.PI * 2)
    const spotA = Math.max(0, 1 - Math.hypot((u - 0.2) / 0.18, (v - 0.28) / 0.22))
    const spotB = Math.max(0, 1 - Math.hypot((u - 0.78) / 0.12, (v - 0.72) / 0.16))
    base += 5.5 * spotA * spotA + 3.2 * spotB * spotB
    const r = base + 0.75 * (0.5 - u) + 0.22 * Math.sin((u * 11 + v * 4) * Math.PI)
    const g = base + 0.45 * (v - 0.5) + 0.16 * Math.cos((u * 5 - v * 9) * Math.PI)
    const b = base + 0.85 * (0.5 - v) + 0.25 * Math.sin((u * 4 + v * 7) * Math.PI)
    const checker = (x + y) % 2 === 0 ? -0.22 : 0.22
    const i = (y * SENSOR_W + x) * 3
    data[i] = encode(Math.pow(2, r + checker))
    data[i + 1] = encode(Math.pow(2, g - checker * 0.7))
    data[i + 2] = encode(Math.pow(2, b + checker * 0.5))
  }
  return { data, aboveWhite }
}

function orientedSize(orient: number) {
  return orient >= 5 ? { w: SENSOR_H, h: SENSOR_W } : { w: SENSOR_W, h: SENSOR_H }
}

function makeRaw(data: Uint16Array, orient: number, curve: Float32Array): RawSource {
  return { data, w: SENSOR_W, h: SENSOR_H, orient, curve, range: RANGE }
}

function fallbackBitmap(w: number, h: number) {
  const bitmap = document.createElement('canvas')
  bitmap.width = w
  bitmap.height = h
  const context = bitmap.getContext('2d')!
  context.fillStyle = '#00ff00'
  context.fillRect(0, 0, w, h)
  context.fillStyle = '#ff00ff'
  for (let y = 0; y < h; y += 2) context.fillRect(0, y, Math.ceil(w / 2), 1)
  context.fillStyle = '#ffff00'
  for (let x = 0; x < w; x += 2) context.fillRect(x, 0, 1, Math.ceil(h / 3))
  return bitmap
}

function createPair(raw: RawSource, w: number, h: number): Pair {
  const photo = legacy.makeRawPhoto(raw, w, h)
  const session = new EngineSession({
    bitmap: fallbackBitmap(w, h), w, h, raw, stats: photo.stats,
  })
  return { legacy: photo, pipe: legacy.makePipe(), session }
}

function disposePair(pair: Pair) {
  legacy.freePipe(pair.pipe)
  legacy.freePhoto(pair.legacy)
  pair.session.dispose()
}

function checkBitmapFallback(raw: RawSource) {
  const bitmap = fallbackBitmap(raw.w, raw.h)
  const source = { bitmap, w: raw.w, h: raw.h }
  for (const force of [undefined, '8bit'] as const) {
    // A truncated plane must not poison the float context. An encoded
    // context must ignore even a complete sensor plane.
    const sensor = force ? raw : { ...raw, data: raw.data.subarray(3) }
    const expected = new EngineSession(source, force)
    const session = new EngineSession({ ...source, raw: sensor }, force)
    try {
      const pixels = expected.renderGL(raw.w, raw.h)
      const fallback = session.renderGL(raw.w, raw.h)
      if (session.rawActive || !bytesEqual(pixels, fallback)) throw new Error('Incorrect RAW bitmap fallback')
    } finally {
      expected.dispose()
      session.dispose()
    }
  }
}

function bytesEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

export async function compare(): Promise<Report> {
  if (!legacy.GL) throw new Error('Legacy WebGL2 is unavailable; refusing to compare against the Canvas 2D fallback')
  if (legacy.mode !== 'gl16') throw new Error(`Legacy mode is ${legacy.mode}, expected gl16`)
  if (!legacy.float) throw new Error('Legacy float support is false, expected gl16')

  const baseOpts: RenderOptions = { scale: SCALE, seed: SEED }
  const differences: Difference[] = []
  let renders = 0
  let pixelsCompared = 0

  function validateBytes(label: string, bytes: Uint8Array, width: number, height: number) {
    if (!(bytes instanceof Uint8Array)) throw new Error(`${label}: expected Uint8Array`)
    if (bytes.length !== width * height * 4) throw new Error(`${label}: got ${bytes.length} bytes for ${width}x${height}`)
    let min = 255
    let max = 0
    for (let i = 0; i < bytes.length; i += 4) {
      if (bytes[i + 3] !== 0) throw new Error(`${label}: alpha selection is ${bytes[i + 3]}, expected 0`)
      const r = bytes[i]
      const g = bytes[i + 1]
      const b = bytes[i + 2]
      min = Math.min(min, r, g, b)
      max = Math.max(max, r, g, b)
    }
    if (max - min < 12) throw new Error(`${label}: blank or flat output (range ${min}..${max})`)
  }

  function compareBytes(name: string, expected: Uint8Array, actual: Uint8Array, width: number, height: number): Rendered {
    validateBytes(`${name}/legacy`, expected, width, height)
    validateBytes(`${name}/port`, actual, width, height)
    let sum = 0
    let max = 0
    let firstByte = -1
    let mismatches = 0
    for (let i = 0; i < expected.length; i++) {
      const delta = Math.abs(expected[i] - actual[i])
      if (delta) {
        if (firstByte < 0) firstByte = i
        mismatches++
        if (delta > max) max = delta
        sum += delta * delta
      }
    }
    if (mismatches) differences.push({ name, rmse: Math.sqrt(sum / expected.length), max, firstByte, mismatches })
    renders++
    pixelsCompared += width * height
    return { legacy: expected, port: actual }
  }

  function editCase(name: string, pair: Pair, edit: (p: Recipe) => void, width: number, height: number): Rendered {
    const p = legacy.newP()
    edit(p)
    Object.assign(pair.session.recipe, newRecipe())
    edit(pair.session.recipe)
    const expected = legacy.renderGL(pair.pipe, pair.legacy.img, p, width, height, baseOpts)
    const actual = pair.session.renderGL(width, height, baseOpts)
    if (pair.session.rawActive !== true) throw new Error(`${name}: session did not use the RAW source`)
    if (pair.session.glMode !== 'gl16') {
      throw new Error(`${name}: port glMode is ${String(pair.session.glMode)}, expected gl16`)
    }
    return compareBytes(name, expected, actual, width, height)
  }

  const curve = makeCurve()
  const sensor = buildSensor(false)
  checkBitmapFallback(makeRaw(sensor.data, 1, curve))
  const clipped = buildSensor(true)
  const orientations: number[] = []
  const downsample: DownsampleCase[] = []
  const orientedOutputs: { orient: number; bytes: Uint8Array }[] = []
  let headroom: Headroom = { max: 0, changed: 0, aboveWhite: sensor.aboveWhite }

  // EXIF orientations 1-8, full oriented source size.
  for (let orient = 1; orient <= 8; orient++) {
    const { w, h } = orientedSize(orient)
    const pair = createPair(makeRaw(sensor.data, orient, curve), w, h)
    try {
      const rendered = editCase(`orient ${orient}`, pair, () => {}, w, h)
      for (const previous of orientedOutputs) {
        if (bytesEqual(rendered.port, previous.bytes)) {
          throw new Error(`orient ${orient} produced the same output as orient ${previous.orient}`)
        }
      }
      orientedOutputs.push({ orient, bytes: rendered.port })
      orientations.push(orient)
    } finally {
      disposePair(pair)
    }

    // Half-size source: max(sensor) > max(target) * 1.25, so the legacy raw shader takes four taps.
    const dw = w / 2
    const dh = h / 2
    const taps = Math.max(SENSOR_W, SENSOR_H) > Math.max(dw, dh) * 1.25
    if (!taps) throw new Error(`orient ${orient}: fixture does not engage the four-tap downsample path`)
    const downPair = createPair(makeRaw(sensor.data, orient, curve), dw, dh)
    try {
      editCase(`orient ${orient} four-tap`, downPair, () => {}, dw, dh)
      downsample.push({ orient, w: dw, h: dh, taps })
    } finally {
      disposePair(downPair)
    }
  }

  // Edited highlight recovery on the full sensor versus a copy clipped at display white.
  const recovery = (p: Recipe) => {
    Object.assign(p, { highlights: -100, whites: -100, exposure: -0.35, shadows: 20 })
  }
  const rawPair = createPair(makeRaw(sensor.data, 1, curve), SENSOR_W, SENSOR_H)
  const clippedPair = createPair(makeRaw(clipped.data, 1, curve), SENSOR_W, SENSOR_H)
  try {
    const rawRender = editCase('highlight recovery raw', rawPair, recovery, SENSOR_W, SENSOR_H)
    const clippedRender = editCase('highlight recovery clipped', clippedPair, recovery, SENSOR_W, SENSOR_H)
    let max = 0
    let changed = 0
    for (let i = 0; i < rawRender.port.length; i += 4) {
      let pixelChanged = false
      for (let c = 0; c < 3; c++) {
        const delta = Math.abs(rawRender.port[i + c] - clippedRender.port[i + c])
        if (delta) pixelChanged = true
        if (delta > max) max = delta
      }
      if (pixelChanged) changed++
    }
    if (max < 4 || changed < Math.ceil(SENSOR_W * SENSOR_H * 0.005)) {
      throw new Error(`highlight recovery did not prove headroom over clipped sensor (max ${max}, ${changed} changed pixels)`)
    }
    headroom = { max, changed, aboveWhite: sensor.aboveWhite }
  } finally {
    disposePair(rawPair)
    disposePair(clippedPair)
  }

  return { renders, pixels: pixelsCompared, differences, orientations, downsample, headroom }
}
