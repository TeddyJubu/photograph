import { composeFrame, dateString, frameLayout, paintText, type ImgMeta, type TextHit } from '../../src/engine/frame'
import type { Source } from '../../src/engine/gl/engine'
import { EXPORT_TILE, exportDims, exportOutDims, renderTiled, type RenderTileOptions, type SizeOptions } from '../../src/engine/tiles'
import {
  FRAME_ASPECTS, FRAME_STYLES, MASK_RES, TEXT_FONTS, newAdj, newMask, newRecipe,
  type Frame, type FrameAspect, type FrameStyle, type Recipe, type TextFont, type TextLayer,
} from '../../src/engine/model/recipe'

type Stats = { p50: number; air?: number[] }
type LegacyPhoto = { img: Record<string, unknown> & { origW?: number }; stats: Stats }
type Legacy = {
  GL: boolean
  mode: string
  float: boolean
  S: { cur: unknown }
  newP(): Recipe
  makePhoto(canvas: HTMLCanvasElement, w: number, h: number, statsOverride?: Stats): LegacyPhoto
  freePhoto(photo: LegacyPhoto): void
  frameLayout(w: number, h: number, F: Frame | null | undefined): ReturnType<typeof frameLayout>
  composeFrame(photo: HTMLCanvasElement, p: Recipe, img?: ImgMeta | null): Promise<HTMLCanvasElement>
  paintText(ctx: CanvasRenderingContext2D, rect: [number, number, number, number], p: Recipe, hits: TextHit[] | null): void
  dateString(F: Frame, img?: ImgMeta | null): string
  renderTiled(img: unknown, p: Recipe, w: number, h: number, sharp?: number, onProgress?: (fraction: number) => void): Promise<HTMLCanvasElement>
  exportDims(img: unknown, p: Recipe, o: SizeOptions): [number, number]
  exportOutDims(img: unknown, p: Recipe, o: SizeOptions): [number, number]
}

declare const legacy: Legacy

type Difference = { name: string; rmse: number; max: number; firstByte: number; mismatches: number }
export type Report = {
  frames: number
  tiles: number
  textLayers: number
  progress: { small: number[]; multi: number[] }
  cancellations: number
  sizing: number
  glProbe: number
  immutability: boolean
  differences: Difference[]
  pixels: number
}

const FONT_IDS = TEXT_FONTS.map(([id]) => id) as TextFont[]

function clampByte(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)))
}

function patternCanvas(w: number, h: number, seed: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const context = canvas.getContext('2d')!
  const image = context.createImageData(w, h)
  const data = image.data
  const cols = Math.max(1, Math.round(w / 7))
  const rows = Math.max(1, Math.round(h / 5))
  for (let y = 0; y < h; y++) {
    const v = h > 1 ? y / (h - 1) : 0
    const by = Math.floor(y / rows)
    for (let x = 0; x < w; x++) {
      const u = w > 1 ? x / (w - 1) : 0
      const bx = Math.floor(x / cols)
      const checker = ((x >> 2) + (y >> 2) + seed) & 1
      let r = 28 + 170 * u + 30 * checker + (bx % 2) * 12
      let g = 36 + 150 * v + 24 * ((x >> 3) & 1) + (by % 2) * 16
      let b = 52 + 140 * (1 - u * v) + 20 * checker
      if (bx === 2 && by === 1) { r = 230; g = 80; b = 40 }
      if (bx === 5 && by === 3) { r = 40; g = 210; b = 120 }
      if (bx === 1 && by === 3) { r = 240; g = 228; b = 205 }
      const i = (y * w + x) * 4
      data[i] = clampByte(r)
      data[i + 1] = clampByte(g)
      data[i + 2] = clampByte(b)
      data[i + 3] = 255
    }
  }
  context.putImageData(image, 0, 0)
  return canvas
}

function canvasPixels(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('2D canvas context unavailable')
  return context.getImageData(0, 0, canvas.width, canvas.height).data
}

function copyCanvas(source: HTMLCanvasElement) {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  canvas.getContext('2d')!.putImageData(
    new ImageData(new Uint8ClampedArray(canvasPixels(source)), source.width, source.height), 0, 0,
  )
  return canvas
}

function isBytes(value: unknown): value is Uint8Array | Uint8ClampedArray {
  return value instanceof Uint8Array || value instanceof Uint8ClampedArray
}

function cloneValue<T>(value: T): T {
  if (value instanceof Uint8Array) return new Uint8Array(value) as T
  if (value instanceof Uint8ClampedArray) return new Uint8ClampedArray(value) as T
  if (Array.isArray(value)) return value.map(item => cloneValue(item)) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value)) out[key] = cloneValue((value as Record<string, unknown>)[key])
    return out as T
  }
  return value
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (isBytes(a) && isBytes(b)) {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false
    return true
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !isBytes(a) && !isBytes(b)) {
    const left = a as Record<string, unknown>
    const right = b as Record<string, unknown>
    const keys = Object.keys(left)
    if (keys.length !== Object.keys(right).length) return false
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(right, key)) return false
      if (!sameValue(left[key], right[key])) return false
    }
    return true
  }
  return false
}

function bytesEqual(a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function hashBytes(bytes: ArrayLike<number>) {
  let hash = 2166136261
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i]
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function assertSame(label: string, before: unknown, after: unknown) {
  if (!sameValue(before, after)) throw new Error(`${label}: input snapshot was mutated`)
}

function sourceSnapshot(source: Source) {
  return {
    bytes: new Uint8ClampedArray(canvasPixels(source.bitmap as HTMLCanvasElement)),
    w: source.w,
    h: source.h,
    origW: source.origW,
    origH: source.origH,
    stats: cloneValue(source.stats),
  }
}

function frame(style: FrameStyle, extra: Partial<Frame> = {}): Frame {
  return {
    style, size: style === 'none' ? 0 : 8, color: '#c9b79a', aspect: 'fit', date: false, dateText: '', ...extra,
  }
}

function cloneFrame(F: Frame): Frame {
  return { ...F }
}

function cloneText(text: TextLayer[]): TextLayer[] {
  return text.map(layer => ({ ...layer }))
}

function makeMaskRaster() {
  const out = new Uint8Array(MASK_RES * MASK_RES)
  for (let y = 0; y < MASK_RES; y++) {
    const v = y / (MASK_RES - 1)
    for (let x = 0; x < MASK_RES; x++) {
      const u = x / (MASK_RES - 1)
      const dx = (u - 0.45) / 0.5
      const dy = (v - 0.55) / 0.6
      const radial = Math.max(0, 1 - Math.hypot(dx, dy))
      const linear = 1 - u * 0.35 - v * 0.25
      out[y * MASK_RES + x] = clampByte(Math.max(0, Math.min(1, radial * 0.65 + linear * 0.35)) * 255)
    }
  }
  return out
}

function applyEdit(p: Recipe, crop: [number, number, number, number], raster: Uint8Array) {
  Object.assign(p, {
    exposure: 0.2, contrast: 8, shadows: 10, highlights: -12, temp: -5, tint: 3,
    saturation: 8, vibrance: 14, grain: 24, grainSize: 28, grainRough: 45,
  })
  p.geo.crop = [crop[0], crop[1], crop[2], crop[3]]
  p.masks = [newMask('brush', {
    raster,
    opacity: 85,
    adj: { ...newAdj(), exposure: 0.4, shadows: 18, clarity: 12, sharpen: 25, temp: 5 },
  })]
}

function applyCrop(p: Recipe, crop: [number, number, number, number]) {
  p.geo.crop = [crop[0], crop[1], crop[2], crop[3]]
}

async function probeWebGL2<T>(run: () => Promise<T>): Promise<{ result: T; webgl2: number }> {
  const proto = HTMLCanvasElement.prototype as unknown as {
    getContext: (this: HTMLCanvasElement, type: string, ...args: unknown[]) => RenderingContext | null
  }
  const original = proto.getContext
  let webgl2 = 0
  proto.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
    if (type === 'webgl2') webgl2++
    return original.call(this, type, ...args)
  }
  try {
    return { result: await run(), webgl2 }
  } finally {
    proto.getContext = original
  }
}

async function expectAbort(label: string, promise: Promise<unknown>) {
  let rejected: unknown
  try {
    await promise
  } catch (error) {
    rejected = error
  }
  if (!rejected) throw new Error(`${label}: expected an abort rejection`)
  const error = rejected as { name?: string; message?: string }
  const message = String(error?.message ?? rejected)
  if (error?.name !== 'AbortError' && !/abort/i.test(message)) {
    throw new Error(`${label}: expected AbortError, got ${String(error?.name)}: ${message}`)
  }
}

export async function compare(expectedMode: 'gl16' | 'gl8'): Promise<Report> {
  if (!legacy.GL) throw new Error('Legacy WebGL2 is unavailable; refusing to compare against the Canvas 2D fallback')
  if (legacy.mode !== expectedMode) throw new Error(`Legacy mode is ${legacy.mode}, expected ${expectedMode}`)
  if (legacy.float !== (expectedMode === 'gl16')) {
    throw new Error(`Legacy float support is ${legacy.float}, expected ${expectedMode}`)
  }
  const force = expectedMode === 'gl8' ? '8bit' : undefined
  const differences: Difference[] = []
  const styles = FRAME_STYLES.map(([id]) => id) as FrameStyle[]
  const aspects = [...FRAME_ASPECTS] as FrameAspect[]
  let frames = 0
  let tiles = 0
  let sizing = 0
  let cancellations = 0
  let glProbe = 0
  let pixelsCompared = 0
  const progress = { small: [] as number[], multi: [] as number[] }

  function validateBytes(label: string, bytes: ArrayLike<number>, width: number, height: number) {
    if (bytes.length !== width * height * 4) throw new Error(`${label}: got ${bytes.length} bytes for ${width}x${height}`)
    let min = 255
    let max = 0
    for (let i = 0; i < bytes.length; i += 4) {
      const alpha = bytes[i + 3]
      if (alpha !== 255) throw new Error(`${label}: alpha ${alpha} at pixel ${i / 4}, expected 255`)
      min = Math.min(min, bytes[i], bytes[i + 1], bytes[i + 2])
      max = Math.max(max, bytes[i], bytes[i + 1], bytes[i + 2])
    }
    if (max - min < 12) throw new Error(`${label}: blank or flat output (range ${min}..${max})`)
  }

  function compareBytes(name: string, expected: ArrayLike<number>, actual: ArrayLike<number>, width: number, height: number) {
    validateBytes(`${name}/legacy`, expected, width, height)
    validateBytes(`${name}/port`, actual, width, height)
    if (expected.length !== actual.length) {
      throw new Error(`${name}: byte length mismatch legacy ${expected.length}, port ${actual.length}`)
    }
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
    pixelsCompared += width * height
    return {
      legacy: new Uint8ClampedArray(Array.from(expected)),
      port: new Uint8ClampedArray(Array.from(actual)),
    }
  }

  function compareCanvas(name: string, expected: HTMLCanvasElement, actual: HTMLCanvasElement, width: number, height: number, kind: 'frame' | 'tile') {
    if (expected.width !== width || expected.height !== height) {
      throw new Error(`${name}: legacy canvas is ${expected.width}x${expected.height}, expected ${width}x${height}`)
    }
    if (actual.width !== width || actual.height !== height) {
      throw new Error(`${name}: port canvas is ${actual.width}x${actual.height}, expected ${width}x${height}`)
    }
    const result = compareBytes(name, canvasPixels(expected), canvasPixels(actual), width, height)
    if (kind === 'frame') frames++
    else tiles++
    return result
  }

  function assertChanged(name: string, before: ArrayLike<number>, after: ArrayLike<number>, minPixels: number, minMax: number) {
    if (before.length !== after.length) throw new Error(`${name}: dimensions differ, cannot compare change`)
    let changed = 0
    let max = 0
    for (let i = 0; i < before.length; i += 4) {
      let pixelChanged = false
      for (let c = 0; c < 3; c++) {
        const delta = Math.abs(before[i + c] - after[i + c])
        if (delta) pixelChanged = true
        if (delta > max) max = delta
      }
      if (pixelChanged) changed++
    }
    if (changed < minPixels || max < minMax) {
      throw new Error(`${name}: expected a visible change (${changed} pixels, max delta ${max})`)
    }
  }

  function expectDims(name: string, actual: [number, number], expected: [number, number]) {
    if (!sameValue(actual, expected)) throw new Error(`${name}: got ${actual.join('x')}, expected ${expected.join('x')}`)
  }

  function assertWithinOutSize(label: string, source: Source, p: Recipe, w: number, h: number) {
    const [ow, oh] = exportDims(source, p, { size: { mode: 'full' } })
    if (w > ow || h > oh) throw new Error(`${label}: requested ${w}x${h} exceeds working outSize ${ow}x${oh}`)
  }

  // Guards: frameLayout rejects missing frames and the unframed fit layout.
  const layoutGuards: { name: string; F: Frame | null | undefined }[] = [
    { name: 'null frame', F: null },
    { name: 'undefined frame', F: undefined },
    { name: 'none fit', F: frame('none') },
  ]
  for (const { name, F } of layoutGuards) {
    const expected = legacy.frameLayout(120, 80, F)
    const actual = frameLayout(120, 80, F)
    if (!sameValue(expected, actual)) {
      throw new Error(`frameLayout guard ${name}: legacy ${JSON.stringify(expected)}, port ${JSON.stringify(actual)}`)
    }
  }

  // Every frame style and aspect at two sizes: layout numbers must match exactly.
  for (const [w, h] of [[240, 160], [101, 77]] as const) {
    for (const style of styles) {
      for (const aspect of aspects) {
        const F = frame(style, { aspect })
        const expected = legacy.frameLayout(w, h, F)
        const actual = frameLayout(w, h, F)
        if (!sameValue(expected, actual)) {
          throw new Error(`frameLayout ${style} ${aspect} ${w}x${h}: legacy ${JSON.stringify(expected)}, port ${JSON.stringify(actual)}`)
        }
      }
    }
  }

  // Ten frame styles composed over a deterministic photo, strict byte equality.
  const framePhoto = patternCanvas(240, 160, 3)
  const framePhotoSnapshot = new Uint8ClampedArray(canvasPixels(framePhoto))
  const plainBytes = new Uint8ClampedArray(canvasPixels(framePhoto))
  const exifMeta: ImgMeta = { exif: { taken: '2023:11:09 15:30:00' } }
  const exifMetaSnapshot = cloneValue(exifMeta)
  const styleOutputs = new Map<string, Uint8ClampedArray>()
  const styleHashes = new Map<string, number>()
  for (const style of styles) {
    const F = frame(style)
    const legacyRecipe = legacy.newP()
    legacyRecipe.frame = cloneFrame(F)
    const portRecipe = newRecipe()
    portRecipe.frame = cloneFrame(F)
    const legacySnapshot = cloneValue(legacyRecipe)
    const portSnapshot = cloneValue(portRecipe)
    const expected = await legacy.composeFrame(framePhoto, legacyRecipe, exifMeta)
    const actual = await composeFrame(framePhoto, portRecipe, exifMeta)
    assertSame(`composeFrame ${style} legacy recipe`, legacySnapshot, legacyRecipe)
    assertSame(`composeFrame ${style} port recipe`, portSnapshot, portRecipe)
    const L = frameLayout(framePhoto.width, framePhoto.height, F)
    const width = L ? Math.round(L.W) : framePhoto.width
    const height = L ? Math.round(L.H) : framePhoto.height
    const result = compareCanvas(`frame ${style}`, expected, actual, width, height, 'frame')
    styleOutputs.set(style, result.port)
    styleHashes.set(style, hashBytes(result.port))
    if (style === 'none') {
      if (!bytesEqual(result.port, plainBytes)) throw new Error('composeFrame none fit did not preserve the photo')
    } else if (result.port.length === plainBytes.length && bytesEqual(result.port, plainBytes)) {
      throw new Error(`frame ${style}: framed output is unchanged from the plain photo`)
    }
  }
  if (new Set(styleHashes.values()).size !== styles.length) throw new Error('frame styles are not visually distinct')
  assertSame('composeFrame source photo', framePhotoSnapshot, new Uint8ClampedArray(canvasPixels(framePhoto)))
  assertSame('composeFrame exif meta', exifMetaSnapshot, exifMeta)

  // Aspect ratios alter the outer canvas; none+non-fit also gets white paper.
  const aspectFrames: { style: FrameStyle; extra: Partial<Frame> }[] = [
    { style: 'color', extra: { color: '#e9dcc6', size: 5, aspect: '4:5' } },
    { style: 'ticket', extra: { size: 6, aspect: '9:16' } },
    { style: 'none', extra: { size: 0, aspect: '1:1' } },
    { style: 'gallery', extra: { size: 6, aspect: '3:2' } },
  ]
  for (const { style, extra } of aspectFrames) {
    const F = frame(style, extra)
    const legacyRecipe = legacy.newP()
    legacyRecipe.frame = cloneFrame(F)
    const portRecipe = newRecipe()
    portRecipe.frame = cloneFrame(F)
    const expected = await legacy.composeFrame(framePhoto, legacyRecipe, exifMeta)
    const actual = await composeFrame(framePhoto, portRecipe, exifMeta)
    const L = frameLayout(framePhoto.width, framePhoto.height, F)
    if (!L) throw new Error(`aspect ${style} ${F.aspect}: expected a layout`)
    const result = compareCanvas(`aspect ${style} ${F.aspect}`, expected, actual, Math.round(L.W), Math.round(L.H), 'frame')
    if (result.port.length === plainBytes.length && bytesEqual(result.port, plainBytes)) {
      throw new Error(`aspect ${style} ${F.aspect}: output is unchanged from the plain photo`)
    }
  }

  // Date stamp: custom text, EXIF taken date and fallbacks.
  const plainDateFrame = frame('none', { date: true, dateText: '' })
  const customDateFrame = frame('none', { date: true, dateText: "'24  5  17" })
  const dateCases: { name: string; F: Frame; img: ImgMeta | null | undefined; expected?: string }[] = [
    { name: 'custom', F: customDateFrame, img: exifMeta, expected: "'24  5  17" },
    { name: 'exif', F: plainDateFrame, img: exifMeta, expected: "'23  11  9" },
    { name: 'invalid exif fallback', F: plainDateFrame, img: { exif: { taken: 'not-a-date' } } },
    { name: 'missing exif fallback', F: plainDateFrame, img: {} },
    { name: 'undefined image fallback', F: plainDateFrame, img: undefined },
    { name: 'null image fallback', F: plainDateFrame, img: null },
  ]
  for (const entry of dateCases) {
    const expected = legacy.dateString(entry.F, entry.img)
    const actual = dateString(entry.F, entry.img as unknown as ImgMeta | undefined)
    if (expected !== actual) {
      throw new Error(`dateString ${entry.name}: legacy ${JSON.stringify(expected)}, port ${JSON.stringify(actual)}`)
    }
    if (entry.expected !== undefined) {
      if (actual !== entry.expected) throw new Error(`dateString ${entry.name}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(entry.expected)}`)
    } else if (!/^'\d{2}  \d{1,2}  \d{1,2}$/.test(actual)) {
      throw new Error(`dateString ${entry.name}: unexpected fallback ${JSON.stringify(actual)}`)
    }
  }
  {
    const legacyRecipe = legacy.newP()
    legacyRecipe.frame = cloneFrame(plainDateFrame)
    const portRecipe = newRecipe()
    portRecipe.frame = cloneFrame(plainDateFrame)
    const meta = { exif: { taken: '2023:11:09 15:30:00' } }
    const metaSnapshot = cloneValue(meta)
    const expected = await legacy.composeFrame(framePhoto, legacyRecipe, meta)
    const actual = await composeFrame(framePhoto, portRecipe, meta)
    const result = compareCanvas('date exif plain', expected, actual, framePhoto.width, framePhoto.height, 'frame')
    assertChanged('date exif plain', plainBytes, result.port, 30, 10)
    assertSame('date exif meta', metaSnapshot, meta)
  }
  {
    const F = frame('instant', { date: true, dateText: "'99  1  2" })
    const legacyRecipe = legacy.newP()
    legacyRecipe.frame = cloneFrame(F)
    const portRecipe = newRecipe()
    portRecipe.frame = cloneFrame(F)
    const expected = await legacy.composeFrame(framePhoto, legacyRecipe, exifMeta)
    const actual = await composeFrame(framePhoto, portRecipe, exifMeta)
    const result = compareCanvas('date custom instant', expected, actual, expected.width, expected.height, 'frame')
    assertChanged('date custom instant', styleOutputs.get('instant')!, result.port, 40, 10)
  }

  // All six fonts, multiline, alignment, letter spacing, uppercase and width shrink, plus hit testing.
  const textW = 420
  const textH = 360
  const backdrop = patternCanvas(textW, textH, 5)
  const backdropBytes = new Uint8ClampedArray(canvasPixels(backdrop))
  const textLayers: TextLayer[] = [
    { t: 'Grotesk line\nSecond sans line', font: 'sans', size: 7, x: 0.5, y: 0.1, color: '#ffffff', align: 'center' },
    { t: 'Didone italic\nMultiline serif', font: 'serif', size: 6.5, x: 0.08, y: 0.26, color: '#111111', align: 'left', ls: 0.02 },
    { t: 'typewriter one\nTYPEWRITER TWO', font: 'mono', size: 5.5, x: 0.92, y: 0.42, color: '#f1e4c8', align: 'right', up: true },
    { t: 'Handwritten\nSecond line', font: 'hand', size: 9, x: 0.5, y: 0.58, color: '#1c1c1c', align: 'center' },
    { t: 'WIDE DISPLAY\nTWO LINES', font: 'wide', size: 6, x: 0.5, y: 0.74, color: '#ff8a3a', align: 'center', ls: 0.08 },
    {
      t: 'A very long masthead line that must shrink to fit inside the rectangle width guard\nSecond masthead line',
      font: 'mast', size: 10, x: 0.5, y: 0.9, color: '#ffffff', align: 'center',
    },
  ]
  if (FONT_IDS.some(id => !textLayers.some(layer => layer.font === id))) throw new Error('Text fixture is missing a font')
  {
    const legacyRecipe = legacy.newP()
    legacyRecipe.text = cloneText(textLayers)
    const portRecipe = newRecipe()
    portRecipe.text = cloneText(textLayers)
    const legacySnapshot = cloneValue(legacyRecipe)
    const portSnapshot = cloneValue(portRecipe)
    const legacyCanvas = copyCanvas(backdrop)
    const portCanvas = copyCanvas(backdrop)
    const legacyHits: TextHit[] = []
    const portHits: TextHit[] = []
    legacy.paintText(legacyCanvas.getContext('2d')!, [0, 0, textW, textH], legacyRecipe, legacyHits)
    paintText(portCanvas.getContext('2d')!, [0, 0, textW, textH], portRecipe, portHits)
    assertSame('paintText legacy recipe', legacySnapshot, legacyRecipe)
    assertSame('paintText port recipe', portSnapshot, portRecipe)
    if (!sameValue(legacyHits, portHits)) {
      throw new Error(`paintText hits differ: legacy ${JSON.stringify(legacyHits)}, port ${JSON.stringify(portHits)}`)
    }
    if (portHits.length !== textLayers.length) throw new Error(`paintText produced ${portHits.length} hits for ${textLayers.length} layers`)
    portHits.forEach((hit, index) => {
      if (hit.i !== index || hit.r.length !== 4 || !hit.r.every(Number.isFinite) || hit.r[2] <= 20 || hit.r[3] <= 10) {
        throw new Error(`paintText hit ${index} is invalid: ${JSON.stringify(hit)}`)
      }
    })
    const mastHit = portHits[textLayers.length - 1]
    if (mastHit.r[2] > textW * 0.92 + 16.01) throw new Error(`paintText width guard did not shrink the masthead line (${mastHit.r[2]})`)
    const result = compareCanvas('paintText all fonts multiline', legacyCanvas, portCanvas, textW, textH, 'frame')
    assertChanged('paintText all fonts multiline', backdropBytes, result.port, 100, 10)
  }
  {
    const legacyRecipe = legacy.newP()
    legacyRecipe.text = []
    const portRecipe = newRecipe()
    portRecipe.text = []
    const legacyCanvas = copyCanvas(backdrop)
    const portCanvas = copyCanvas(backdrop)
    const legacyHits: TextHit[] = []
    const portHits: TextHit[] = []
    legacy.paintText(legacyCanvas.getContext('2d')!, [0, 0, textW, textH], legacyRecipe, legacyHits)
    paintText(portCanvas.getContext('2d')!, [0, 0, textW, textH], portRecipe, portHits)
    if (legacyHits.length || portHits.length) throw new Error('paintText empty text produced hit boxes')
    compareCanvas('paintText empty guard', legacyCanvas, portCanvas, textW, textH, 'frame')
    if (!bytesEqual(canvasPixels(portCanvas), backdropBytes)) throw new Error('paintText empty text changed the canvas')
  }
  {
    const fallbackLayer: TextLayer = {
      t: 'Fallback\nGuard', font: 'missing' as TextFont, size: 6, x: 0.5, y: 0.5, color: '#ffffff', align: 'center',
    }
    const legacyRecipe = legacy.newP()
    legacyRecipe.text = [fallbackLayer]
    const portRecipe = newRecipe()
    portRecipe.text = [{ ...fallbackLayer }]
    const legacyCanvas = copyCanvas(backdrop)
    const portCanvas = copyCanvas(backdrop)
    const legacyHits: TextHit[] = []
    const portHits: TextHit[] = []
    legacy.paintText(legacyCanvas.getContext('2d')!, [0, 0, textW, textH], legacyRecipe, legacyHits)
    paintText(portCanvas.getContext('2d')!, [0, 0, textW, textH], portRecipe, portHits)
    if (!sameValue(legacyHits, portHits)) throw new Error('paintText unknown font fallback hits differ')
    const result = compareCanvas('paintText unknown font fallback', legacyCanvas, portCanvas, textW, textH, 'frame')
    assertChanged('paintText unknown font fallback', backdropBytes, result.port, 40, 8)
  }

  // Multiline text composed onto a framed canvas.
  const ticketFrame = frame('ticket', { size: 6 })
  const ticketText: TextLayer[] = [
    { t: 'ADMIT\nONE', font: 'wide', size: 6.5, x: 0.89, y: 0.42, color: '#5a3a22', align: 'center', ls: 0.04 },
    { t: 'No. 0412', font: 'mono', size: 3.4, x: 0.89, y: 0.7, color: '#5a3a22', align: 'center' },
  ]
  let ticketBaseline: Uint8ClampedArray
  {
    const legacyRecipe = legacy.newP()
    legacyRecipe.frame = cloneFrame(ticketFrame)
    const portRecipe = newRecipe()
    portRecipe.frame = cloneFrame(ticketFrame)
    const expected = await legacy.composeFrame(framePhoto, legacyRecipe, exifMeta)
    const actual = await composeFrame(framePhoto, portRecipe, exifMeta)
    ticketBaseline = compareCanvas('frame ticket baseline', expected, actual, expected.width, expected.height, 'frame').port
  }
  {
    const legacyRecipe = legacy.newP()
    legacyRecipe.frame = cloneFrame(ticketFrame)
    legacyRecipe.text = cloneText(ticketText)
    const portRecipe = newRecipe()
    portRecipe.frame = cloneFrame(ticketFrame)
    portRecipe.text = cloneText(ticketText)
    const legacySnapshot = cloneValue(legacyRecipe)
    const portSnapshot = cloneValue(portRecipe)
    const expected = await legacy.composeFrame(framePhoto, legacyRecipe, exifMeta)
    const actual = await composeFrame(framePhoto, portRecipe, exifMeta)
    assertSame('composeFrame text legacy recipe', legacySnapshot, legacyRecipe)
    assertSame('composeFrame text port recipe', portSnapshot, portRecipe)
    const result = compareCanvas('frame ticket multiline text', expected, actual, expected.width, expected.height, 'frame')
    assertChanged('frame ticket multiline text', ticketBaseline, result.port, 100, 10)
  }

  // Tiled export: deterministic canvases, read-only source and recipe snapshots.
  const smallCanvas = patternCanvas(240, 180, 11)
  const smallPhoto = legacy.makePhoto(smallCanvas, 240, 180)
  const smallSource: Source = {
    bitmap: smallCanvas, w: 240, h: 180,
    stats: { p50: smallPhoto.stats.p50, air: smallPhoto.stats.air ? [...smallPhoto.stats.air] : undefined },
  }
  const wideCanvas = patternCanvas(3200, 520, 13)
  const widePhoto = legacy.makePhoto(wideCanvas, 3200, 520)
  const wideSource: Source = {
    bitmap: wideCanvas, w: 3200, h: 520,
    stats: { p50: widePhoto.stats.p50, air: widePhoto.stats.air ? [...widePhoto.stats.air] : undefined },
  }
  const maskRaster = makeMaskRaster()

  async function renderPair(
    name: string, source: Source, photo: LegacyPhoto, legacyRecipe: Recipe, portRecipe: Recipe,
    w: number, h: number, sharp: number, options: { probe?: boolean; expectProgress?: number[] } = {},
  ) {
    assertWithinOutSize(name, source, portRecipe, w, h)
    const legacySnapshot = cloneValue(legacyRecipe)
    const portSnapshot = cloneValue(portRecipe)
    const sourceBefore = sourceSnapshot(source)
    legacy.S.cur = photo.img
    const legacyProgress: number[] = []
    const expected = await legacy.renderTiled(photo.img, legacyRecipe, w, h, sharp, fraction => legacyProgress.push(fraction))
    const portProgress: number[] = []
    const tileOptions: RenderTileOptions = {
      force, sharp, onProgress: fraction => portProgress.push(fraction),
    }
    let actual: HTMLCanvasElement
    if (options.probe) {
      const probe = await probeWebGL2(() => renderTiled(source, portRecipe, w, h, tileOptions))
      glProbe += probe.webgl2
      actual = probe.result
    } else {
      actual = await renderTiled(source, portRecipe, w, h, tileOptions)
    }
    assertSame(`${name} legacy recipe`, legacySnapshot, legacyRecipe)
    assertSame(`${name} port recipe`, portSnapshot, portRecipe)
    assertSame(`${name} source snapshot`, sourceBefore, sourceSnapshot(source))
    if (!sameValue(legacyProgress, portProgress)) {
      throw new Error(`${name}: progress legacy ${JSON.stringify(legacyProgress)}, port ${JSON.stringify(portProgress)}`)
    }
    if (!portProgress.length || portProgress[portProgress.length - 1] !== 1) {
      throw new Error(`${name}: progress did not finish at 1: ${JSON.stringify(portProgress)}`)
    }
    for (let i = 1; i < portProgress.length; i++) {
      if (!(portProgress[i] > portProgress[i - 1])) throw new Error(`${name}: progress is not increasing: ${JSON.stringify(portProgress)}`)
    }
    if (options.expectProgress && !sameValue(options.expectProgress, portProgress)) {
      throw new Error(`${name}: expected progress ${JSON.stringify(options.expectProgress)}, got ${JSON.stringify(portProgress)}`)
    }
    const result = compareCanvas(name, expected, actual, w, h, 'tile')
    return { ...result, portProgress }
  }

  try {
    const smallNeutral = await renderPair(
      'small neutral', smallSource, smallPhoto, legacy.newP(), newRecipe(), 160, 112, 0,
      { probe: true, expectProgress: [1] },
    )
    progress.small = [...smallNeutral.portProgress]

    const smallCrop: [number, number, number, number] = [0.115, 0.17, 0.8, 0.72]
    const smallEditLegacy = legacy.newP()
    applyEdit(smallEditLegacy, smallCrop, maskRaster)
    const smallEditPort = newRecipe()
    applyEdit(smallEditPort, smallCrop, maskRaster)
    const smallSharp = await renderPair(
      'small edited masked sharp', smallSource, smallPhoto, smallEditLegacy, smallEditPort, 160, 112, 2,
      { expectProgress: [1] },
    )
    assertChanged('small edited vs neutral', smallNeutral.port, smallSharp.port, 500, 8)

    const smallUnsharpLegacy = legacy.newP()
    applyEdit(smallUnsharpLegacy, smallCrop, maskRaster)
    const smallUnsharpPort = newRecipe()
    applyEdit(smallUnsharpPort, smallCrop, maskRaster)
    const smallUnsharp = await renderPair(
      'small edited masked unsharp', smallSource, smallPhoto, smallUnsharpLegacy, smallUnsharpPort, 160, 112, 0,
      { expectProgress: [1] },
    )
    assertChanged('sharpening changes output', smallUnsharp.port, smallSharp.port, 50, 1)

    const wideCrop: [number, number, number, number] = [0.115, 0.17, 0.8, 0.42]
    if (!(2400 > EXPORT_TILE && 2400 <= EXPORT_TILE * 2 && 180 <= EXPORT_TILE)) {
      throw new Error(`2400x180 does not straddle EXPORT_TILE=${EXPORT_TILE} into exactly two tiles`)
    }
    const wideEditLegacy = legacy.newP()
    applyEdit(wideEditLegacy, wideCrop, maskRaster)
    const wideEditPort = newRecipe()
    applyEdit(wideEditPort, wideCrop, maskRaster)
    const wideOut = exportDims(wideSource, wideEditPort, { size: { mode: 'full' } })
    if (wideOut[0] < 2400 || wideOut[1] < 180) throw new Error(`Wide crop ${wideOut.join('x')} does not cover 2400x180`)
    const multi = await renderPair(
      'multi-tile edited masked sharp', wideSource, widePhoto, wideEditLegacy, wideEditPort, 2400, 180, 2,
      { expectProgress: [0.5, 1] },
    )
    progress.multi = [...multi.portProgress]

    const wideNeutral = legacy.newP()
    applyCrop(wideNeutral, wideCrop)
    legacy.S.cur = widePhoto.img
    const baselineCanvas = await legacy.renderTiled(widePhoto.img, wideNeutral, 2400, 180, 0)
    const baselineBytes = new Uint8ClampedArray(canvasPixels(baselineCanvas))
    validateBytes('multi-tile neutral baseline', baselineBytes, 2400, 180)
    assertChanged('multi-tile edited vs neutral', baselineBytes, multi.port, Math.round(2400 * 180 * 0.1), 10)

    // Cancellation: pre-aborted and mid-run on a two-tile export.
    const preController = new AbortController()
    preController.abort()
    const preRecipe = newRecipe()
    applyEdit(preRecipe, smallCrop, maskRaster)
    const preRecipeSnapshot = cloneValue(preRecipe)
    const preSourceSnapshot = sourceSnapshot(smallSource)
    const preProgress: number[] = []
    await expectAbort('pre-aborted renderTiled', renderTiled(smallSource, preRecipe, 160, 112, {
      force, sharp: 0, signal: preController.signal, onProgress: fraction => preProgress.push(fraction),
    }))
    if (preProgress.length) throw new Error(`pre-aborted renderTiled reported progress ${JSON.stringify(preProgress)}`)
    assertSame('pre-abort recipe', preRecipeSnapshot, preRecipe)
    assertSame('pre-abort source', preSourceSnapshot, sourceSnapshot(smallSource))
    cancellations++

    const midController = new AbortController()
    const midRecipe = newRecipe()
    applyEdit(midRecipe, wideCrop, maskRaster)
    const midRecipeSnapshot = cloneValue(midRecipe)
    const midSourceSnapshot = sourceSnapshot(wideSource)
    const midProgress: number[] = []
    await expectAbort('mid-run renderTiled', renderTiled(wideSource, midRecipe, 2400, 180, {
      force, sharp: 2, signal: midController.signal,
      onProgress: fraction => {
        midProgress.push(fraction)
        if (midProgress.length === 1) midController.abort()
      },
    }))
    if (midProgress.length !== 1 || midProgress[0] >= 1) {
      throw new Error(`mid-run cancellation progress ${JSON.stringify(midProgress)}`)
    }
    assertSame('mid-abort recipe', midRecipeSnapshot, midRecipe)
    assertSame('mid-abort source', midSourceSnapshot, sourceSnapshot(wideSource))
    cancellations++

    const recovered = await renderTiled(smallSource, newRecipe(), 160, 112, { force, sharp: 0 })
    if (recovered.width !== 160 || recovered.height !== 112) throw new Error('renderTiled after cancellation returned wrong dimensions')
    if (!bytesEqual(canvasPixels(recovered), smallNeutral.port)) {
      throw new Error('renderTiled after cancellation differs from the first render')
    }

    // Export sizing: dimensions, original-size scaling, caps and output layouts.
    function checkDims(
      name: string, legacyRecipe: Recipe, portRecipe: Recipe, options: SizeOptions,
      source: Source = smallSource, photo: LegacyPhoto = smallPhoto,
    ) {
      const legacySnapshot = cloneValue(legacyRecipe)
      const portSnapshot = cloneValue(portRecipe)
      const sourceBefore = sourceSnapshot(source)
      const expectedDims = legacy.exportDims(photo.img, legacyRecipe, options)
      const actualDims = exportDims(source, portRecipe, options)
      const expectedOut = legacy.exportOutDims(photo.img, legacyRecipe, options)
      const actualOut = exportOutDims(source, portRecipe, options)
      assertSame(`${name} legacy recipe`, legacySnapshot, legacyRecipe)
      assertSame(`${name} port recipe`, portSnapshot, portRecipe)
      assertSame(`${name} source snapshot`, sourceBefore, sourceSnapshot(source))
      if (!sameValue(expectedDims, actualDims)) {
        throw new Error(`${name}: exportDims legacy ${JSON.stringify(expectedDims)}, port ${JSON.stringify(actualDims)}`)
      }
      if (!sameValue(expectedOut, actualOut)) {
        throw new Error(`${name}: exportOutDims legacy ${JSON.stringify(expectedOut)}, port ${JSON.stringify(actualOut)}`)
      }
      for (const dims of [actualDims, actualOut]) {
        if (!dims.every(value => Number.isFinite(value) && value > 0)) {
          throw new Error(`${name}: non-positive dimensions ${JSON.stringify(dims)}`)
        }
      }
      sizing++
      return { dims: actualDims, out: actualOut }
    }

    const neutralLegacy = legacy.newP()
    const neutralPort = newRecipe()
    expectDims('default full', checkDims('default full', neutralLegacy, neutralPort, {}).dims, [240, 180])
    const cropRotLegacy = legacy.newP()
    const cropRotPort = newRecipe()
    for (const p of [cropRotLegacy, cropRotPort]) {
      applyCrop(p, smallCrop)
      p.geo.rot = 1
      p.geo.flipH = true
    }
    expectDims('crop rotated full', checkDims('crop rotated full', cropRotLegacy, cropRotPort, { size: { mode: 'full' } }).dims, [144, 173])
    expectDims('long shorthand', checkDims('long shorthand', neutralLegacy, neutralPort, { long: 100 }).dims, [100, 75])
    expectDims('long cap', checkDims('long cap', neutralLegacy, neutralPort, { size: { mode: 'long', long: 10000 } }).dims, [240, 180])
    expectDims('mp size', checkDims('mp size', neutralLegacy, neutralPort, { size: { mode: 'mp', mp: 0.02 } }).dims, [163, 122])
    expectDims('minimum 8px', checkDims('minimum 8px', neutralLegacy, neutralPort, { size: { mode: 'long', long: 1 } }).dims, [8, 8])

    const framedLegacy = legacy.newP()
    framedLegacy.frame = frame('ticket', { size: 6, aspect: '4:5' })
    const framedPort = newRecipe()
    framedPort.frame = frame('ticket', { size: 6, aspect: '4:5' })
    expectDims('target post', checkDims('target post', framedLegacy, framedPort, { target: 'post', layout: 'pair', frame: true }).out, [1080, 1350])
    expectDims('target story', checkDims('target story', framedLegacy, framedPort, { target: 'story', size: { mode: 'full' } }).out, [1080, 1920])
    expectDims('layout pair', checkDims('layout pair', neutralLegacy, neutralPort, { layout: 'pair', size: { mode: 'long', long: 120 } }).out, [242, 90])
    expectDims('layout split', checkDims('layout split', neutralLegacy, neutralPort, { layout: 'split', size: { mode: 'long', long: 120 } }).out, [120, 90])
    expectDims('frame false', checkDims('frame false', framedLegacy, framedPort, { frame: false, size: { mode: 'long', long: 120 } }).out, [120, 90])
    const framedOut = checkDims('frame ticket 4:5', framedLegacy, framedPort, { size: { mode: 'full' } }).out
    const framedLayout = frameLayout(240, 180, framedPort.frame)!
    expectDims('frame ticket 4:5 layout', framedOut, [Math.round(framedLayout.W), Math.round(framedLayout.H)])
    expectDims('frame none fit', checkDims('frame none fit', neutralLegacy, neutralPort, { size: { mode: 'full' } }).out, [240, 180])

    const savedOrigW = smallPhoto.img.origW
    try {
      smallPhoto.img.origW = 480
      const source480: Source = { ...smallSource, origW: 480 }
      expectDims('origW 480', checkDims('origW 480', neutralLegacy, neutralPort, { size: { mode: 'full' } }, source480).dims, [480, 360])
      smallPhoto.img.origW = 20000
      const sourceCap: Source = { ...smallSource, origW: 20000 }
      expectDims('origW 16384 cap', checkDims('origW 16384 cap', neutralLegacy, neutralPort, { size: { mode: 'full' } }, sourceCap).dims, [16384, 12288])
    } finally {
      if (savedOrigW === undefined) delete smallPhoto.img.origW
      else smallPhoto.img.origW = savedOrigW
    }
  } finally {
    legacy.freePhoto(smallPhoto)
    legacy.freePhoto(widePhoto)
  }

  return {
    frames,
    tiles,
    textLayers: textLayers.length,
    progress,
    cancellations,
    sizing,
    glProbe,
    immutability: true,
    differences,
    pixels: pixelsCompared,
  }
}
