import { upsampleMask } from '../../src/engine/analysis/mask-grid'
import { setMaskEdge } from '../../src/engine/analysis/refinement'
import type { Box, GrownRegion as GrowResult, Point } from '../../src/engine/analysis/region'
import { EngineSession } from '../../src/engine/gl/engine'
import type { RenderOptions } from '../../src/engine/gl/uniforms'
import { MASK_RES, MAX_MASKS, newAdj, newMask, newRecipe, type Mask, type MaskType, type Recipe } from '../../src/engine/model/recipe'

type Stats = { p50: number; air?: number[] }
type LegacyPhoto = { img: unknown; stats: Stats }
type MaskResult = { raster: Uint8Array; cover: number; ym?: number }
type MaskOptions = { feather?: number; e?: number; d?: number }
type RefineOptions = { wide?: number; band?: number; eps?: number }
type MaskFactory = (type: MaskType, extra?: Partial<Mask>) => Mask
type Legacy = {
  GL: boolean
  mode: string
  float: boolean
  makePhoto(canvas: HTMLCanvasElement, w: number, h: number, statsOverride?: Stats): LegacyPhoto
  makePipe(): unknown
  freePipe(pipe: unknown): void
  freePhoto(photo: LegacyPhoto): void
  newP(): Recipe
  renderGL(pipe: unknown, img: unknown, p: Recipe, w: number, h: number, o: RenderOptions): Uint8Array
  skyMask(img: unknown, o?: MaskOptions): MaskResult
  subjectMask(img: unknown, o?: MaskOptions): MaskResult
  skinMask(img: unknown): MaskResult
  refineRaster(img: unknown, raster: Uint8Array, o?: RefineOptions): Uint8Array
  newMask(type: MaskType, extra?: Partial<Mask>): Mask
  growRegion(img: unknown, fg: readonly Point[], bg: readonly Point[], boxes: readonly Box[] | null): GrowResult
  upsampleMask(q: Float32Array, w: number, h: number): Uint8Array
  objectRaster(img: unknown, geo: Recipe['geo'], u: number, v: number): Uint8Array | null
  applyEdge(mask: Mask): void
}

declare const legacy: Legacy

type Source = { name: string; bitmap: HTMLCanvasElement; w: number; h: number }
type Pair = { legacy: LegacyPhoto; pipe: unknown; session: EngineSession; canvas: HTMLCanvasElement }
type Rendered = { legacy: Uint8Array; port: Uint8Array }
type Difference = { name: string; rmse: number; max: number; firstByte: number; mismatches: number }
type Rasters = { sky: Uint8Array; subject: Uint8Array; skin: Uint8Array }

const SEED = 23
const SCALE = 1
const MASK_PIXELS = MASK_RES * MASK_RES
const FIXTURE_W = 128
const FIXTURE_H = 96
const FLAT_W = 64
const FLAT_H = 48
const RENDER_W = 96
const RENDER_H = 64

function canvasSource(name: string, w: number, h: number, pixel: (x: number, y: number) => readonly [number, number, number]): Source {
  const bitmap = document.createElement('canvas')
  bitmap.width = w
  bitmap.height = h
  const context = bitmap.getContext('2d')!
  const image = context.createImageData(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = pixel(x, y)
    const i = (y * w + x) * 4
    image.data[i] = r
    image.data[i + 1] = g
    image.data[i + 2] = b
    image.data[i + 3] = 255
  }
  context.putImageData(image, 0, 0)
  return { name, bitmap, w, h }
}

function fixturePixel(x: number, y: number): readonly [number, number, number] {
  const tx = x / (FIXTURE_W - 1)
  let r: number
  let g: number
  let b: number
  if (y < 42) {
    const ty = y / 42
    r = 64 + 44 * tx + 6 * ty
    g = 134 + 38 * tx + 10 * ty
    b = 214 - 10 * tx + 8 * ty
  } else {
    r = 68 + 22 * tx
    g = 94 + 16 * tx
    b = 72 + 10 * tx
  }
  if (y >= 48) {
    const half = 18 + (y - 48) * 0.24
    const cx = 58 + (y - 48) * 0.09
    if (Math.abs(x - cx) <= half) {
      r = 46
      g = 38
      b = 64
    }
  }
  const hx = (x - 58) / 17
  const hy = (y - 34) / 19
  if (hx * hx + hy * hy <= 1) {
    r = 42
    g = 34
    b = 56
  }
  if (x >= 53 && x <= 63 && y >= 45 && y <= 56) {
    r = 219
    g = 153
    b = 122
  }
  const fx = (x - 58) / 10.5
  const fy = (y - 34) / 12.5
  if (fx * fx + fy * fy <= 1) {
    r = 219
    g = 153
    b = 122
  }
  const px = (x - 86) / 6
  const py = (y - 68) / 8
  if (px * px + py * py <= 1) {
    r = 219
    g = 153
    b = 122
  }
  return [Math.round(r), Math.round(g), Math.round(b)]
}

function makeFixture() {
  return canvasSource('masks fixture', FIXTURE_W, FIXTURE_H, fixturePixel)
}

function makeFlat() {
  return canvasSource('masks flat', FLAT_W, FLAT_H, () => [122, 127, 132] as const)
}

function createPair(source: Source, force: '8bit' | undefined): Pair {
  const photo = legacy.makePhoto(source.bitmap, source.w, source.h)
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

function resetSessionRecipe(session: EngineSession) {
  Object.assign(session.recipe, newRecipe())
}

function applyGlobalEdit(p: Recipe) {
  Object.assign(p, {
    exposure: 0.2, contrast: 8, shadows: 10, highlights: -12, temp: -5, tint: 3,
    saturation: 8, vibrance: 14, grain: 24, grainSize: 28, grainRough: 45,
  })
}

function editedMasks(rasters: Rasters, mk: MaskFactory): Mask[] {
  return [
    mk('sky', { raster: rasters.sky, adj: { ...newAdj(), exposure: -0.45, temp: 22, saturation: 18 } }),
    mk('subject', { raster: rasters.subject, adj: { ...newAdj(), exposure: 0.4, shadows: 18, clarity: 12, sharpen: 25 } }),
    mk('brush', { raster: rasters.skin, opacity: 85, adj: { ...newAdj(), exposure: 0.2, saturation: -12, temp: 5, noise: 10 } }),
  ]
}

export async function compare(expectedMode: 'gl16' | 'gl8', portrait: string) {
  if (!legacy.GL) throw new Error('Legacy WebGL2 is unavailable; refusing to compare against the Canvas 2D fallback')
  if (legacy.mode !== expectedMode) throw new Error(`Legacy mode is ${legacy.mode}, expected ${expectedMode}`)
  if (legacy.float !== (expectedMode === 'gl16')) {
    throw new Error(`Legacy float support is ${legacy.float}, expected ${expectedMode}`)
  }

  const force = expectedMode === 'gl8' ? '8bit' : undefined
  const fixture = makeFixture()
  const flat = makeFlat()
  const fixturePair = createPair(fixture, force)
  const flatPair = createPair(flat, force)
  const differences: Difference[] = []
  const baseline = new Map<string, Uint8Array>()
  let masks = 0
  let renders = 0
  let pixelsCompared = 0

  function record(name: string, rmse: number, max: number, firstByte: number, mismatches: number) {
    if (mismatches) differences.push({ name, rmse, max, firstByte, mismatches })
  }

  function compareNumber(name: string, expected: number, actual: number) {
    if (!Number.isFinite(actual) || expected !== actual) throw new Error(`${name}: legacy ${expected}, port ${actual}`)
  }

  function compareOptionalYm(name: string, expected: MaskResult, actual: MaskResult) {
    if (expected.ym === undefined) return
    if (actual.ym === undefined) throw new Error(`${name}: port is missing ym`)
    compareNumber(`${name} ym`, expected.ym, actual.ym)
  }

  function compareRaster(name: string, expected: Uint8Array, actual: Uint8Array) {
    if (!(expected instanceof Uint8Array)) throw new Error(`${name}: legacy raster is not a Uint8Array`)
    if (!(actual instanceof Uint8Array)) throw new Error(`${name}: port raster is not a Uint8Array`)
    if (expected.length !== MASK_PIXELS) throw new Error(`${name}: legacy raster has ${expected.length} bytes`)
    if (actual.length !== MASK_PIXELS) throw new Error(`${name}: port raster has ${actual.length} bytes`)
    let firstByte = -1
    let mismatches = 0
    let max = 0
    let sum = 0
    for (let i = 0; i < MASK_PIXELS; i++) {
      const delta = Math.abs(expected[i] - actual[i])
      if (delta) {
        if (firstByte < 0) firstByte = i
        mismatches++
        if (delta > max) max = delta
        sum += delta * delta
      }
    }
    if (mismatches) record(name, Math.sqrt(sum / MASK_PIXELS), max, firstByte, mismatches)
    masks++
  }

  function assertRasterNonEmpty(name: string, raster: Uint8Array) {
    let nonzero = 0
    for (let i = 0; i < raster.length; i++) if (raster[i]) nonzero++
    if (!nonzero) throw new Error(`${name}: raster is all zero`)
  }

  function assertRasterEmpty(name: string, raster: Uint8Array) {
    for (let i = 0; i < raster.length; i++) {
      if (raster[i] !== 0) throw new Error(`${name}: expected an empty raster, found ${raster[i]} at byte ${i}`)
    }
  }

  function compareMaskResult(name: string, expected: MaskResult, actual: MaskResult, minCover = 0) {
    compareRaster(name, expected.raster, actual.raster)
    compareNumber(`${name} cover`, expected.cover, actual.cover)
    compareOptionalYm(name, expected, actual)
    if (!Number.isFinite(actual.cover) || actual.cover <= 0) throw new Error(`${name}: empty coverage ${actual.cover}`)
    if (actual.cover < minCover) throw new Error(`${name}: coverage ${actual.cover} below ${minCover}`)
    assertRasterNonEmpty(name, actual.raster)
  }

  function compareFlatResult(name: string, expected: MaskResult, actual: MaskResult) {
    compareRaster(name, expected.raster, actual.raster)
    compareOptionalYm(name, expected, actual)
    if (expected.cover !== 0 || actual.cover !== 0) {
      throw new Error(`${name}: flat image should be rejected (legacy ${expected.cover}, port ${actual.cover})`)
    }
    assertRasterEmpty(`${name}/legacy`, expected.raster)
    assertRasterEmpty(`${name}/port`, actual.raster)
  }

  function compareRefine(name: string, expected: Uint8Array, actual: Uint8Array, minCover: number) {
    compareRaster(name, expected, actual)
    assertRasterNonEmpty(name, actual)
    let sum = 0
    for (let i = 0; i < actual.length; i++) sum += actual[i]
    const cover = sum / (actual.length * 255)
    if (cover < minCover) throw new Error(`${name}: refined coverage ${cover} below ${minCover}`)
  }

  function compareGrow(name: string, expected: GrowResult, actual: GrowResult) {
    if (actual.w !== expected.w || actual.h !== expected.h) {
      throw new Error(`${name}: grid size ${actual.w}x${actual.h} does not match ${expected.w}x${expected.h}`)
    }
    const n = expected.w * expected.h
    if (expected.q.length !== n || expected.Df.length !== n || actual.q.length !== n || actual.Df.length !== n) {
      throw new Error(`${name}: grid arrays do not match ${expected.w}x${expected.h}`)
    }
    for (const key of ['q', 'Df'] as const) {
      const i = actual[key].findIndex((v, i) => v !== expected[key][i])
      if (i !== -1) throw new Error(`${name} ${key}[${i}]: legacy ${expected[key][i]}, port ${actual[key][i]}`)
    }
    compareNumber(`${name} cover`, expected.cover, actual.cover)
    compareNumber(`${name} maxD`, expected.maxD, actual.maxD)
    const legacyRaster = legacy.upsampleMask(expected.q, expected.w, expected.h)
    const portRaster = upsampleMask(actual.q, actual.w, actual.h)
    compareRaster(`${name} raster`, legacyRaster, portRaster)
    assertRasterNonEmpty(`${name} raster`, portRaster)
    if (!Number.isFinite(actual.cover) || actual.cover < 0.01) {
      throw new Error(`${name}: region is empty (cover ${actual.cover})`)
    }
  }

  function validateBytes(label: string, bytes: Uint8Array, width: number, height: number) {
    if (!(bytes instanceof Uint8Array)) throw new Error(`${label}: expected Uint8Array`)
    if (bytes.length !== width * height * 4) throw new Error(`${label}: got ${bytes.length} bytes for ${width}x${height}`)
    let min = 255
    let max = 0
    for (let i = 0; i < bytes.length; i += 4) {
      const r = bytes[i]
      const g = bytes[i + 1]
      const b = bytes[i + 2]
      min = Math.min(min, r, g, b)
      max = Math.max(max, r, g, b)
    }
    if (max - min < 12) throw new Error(`${label}: blank or flat output (range ${min}..${max})`)
  }

  function compareBytes(name: string, expected: Uint8Array, actual: Uint8Array, width: number, height: number,
    baselineKey?: string): Rendered {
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
    record(name, Math.sqrt(sum / expected.length), max, firstByte, mismatches)

    if (baselineKey) {
      const base = baseline.get(baselineKey)
      if (!base) throw new Error(`${name}: missing baseline ${baselineKey}`)
      if (base.length !== expected.length) throw new Error(`${name}: baseline dimensions do not match`)
      let changeMax = 0
      let changed = 0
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

  function compareRender(name: string, pair: Pair, legacyRecipe: Recipe, width: number, height: number,
    options: RenderOptions, baselineKey?: string): Rendered {
    const expected = legacy.renderGL(pair.pipe, pair.legacy.img, legacyRecipe, width, height, options)
    const actual = pair.session.renderGL(width, height, options)
    if (pair.session.glMode !== expectedMode) {
      throw new Error(`${name}: port glMode is ${String(pair.session.glMode)}, expected ${expectedMode}`)
    }
    return compareBytes(name, expected, actual, width, height, baselineKey)
  }

  try {
    const fixtureKey = 'fixture:128x96'
    const baseOpts: RenderOptions = { scale: SCALE, seed: SEED }
    const img = fixturePair.legacy.img

    // Detectors: default and varied feather, byte-for-byte rasters and coverage.
    const legacySky = legacy.skyMask(img)
    const portSky = fixturePair.session.detectMask('sky')
    compareMaskResult('sky default', legacySky, portSky, 0.01)

    const skyFeatherOpts: MaskOptions = { feather: 55 }
    compareMaskResult('sky feather', legacy.skyMask(img, skyFeatherOpts),
      fixturePair.session.detectMask('sky', skyFeatherOpts), 0.01)

    const legacySubject = legacy.subjectMask(img)
    const portSubject = fixturePair.session.detectMask('subject')
    compareMaskResult('subject default', legacySubject, portSubject, 0.03)

    const subjectFeatherOpts: MaskOptions = { feather: 70 }
    compareMaskResult('subject feather', legacy.subjectMask(img, subjectFeatherOpts),
      fixturePair.session.detectMask('subject', subjectFeatherOpts), 0.03)

    const legacySkin = legacy.skinMask(img)
    const portSkin = fixturePair.session.detectMask('skin')
    compareMaskResult('skin default', legacySkin, portSkin, 0.003)

    // Refinement: wide subject band and skin refinement.
    const legacyRefinedSubject = legacy.refineRaster(img, legacySubject.raster, { wide: 0.01 })
    const portRefinedSubject = fixturePair.session.refineMask(portSubject.raster, { wide: 0.01 })
    compareRefine('refine subject wide', legacyRefinedSubject, portRefinedSubject, 0.03)

    const legacyRefinedSkin = legacy.refineRaster(img, legacySkin.raster, { wide: 0 })
    const portRefinedSkin = fixturePair.session.refineMask(portSkin.raster, { wide: 0 })
    compareRefine('refine skin', legacyRefinedSkin, portRefinedSkin, 0.003)

    // Region growth: a foreground point and a bounding box with automatic seeds.
    const pointFg: readonly Point[] = [[0.45, 0.72]]
    compareGrow('grow point', legacy.growRegion(img, pointFg, [], []),
      fixturePair.session.growRegion(pointFg, [], []))
    const bg: Point[] = [[0.08, 0.12], [0.95, 0.8]]
    compareGrow('negative seeds', legacy.growRegion(img, pointFg, bg, []),
      fixturePair.session.growRegion(pointFg, bg))

    const box: Box = [0.25, 0.16, 0.8, 0.98]
    compareGrow('grow box', legacy.growRegion(img, [], [], [box]),
      fixturePair.session.growRegion([], [], [box]))

    // Final edited RGBA renders using independent legacy masks; skin is a brush mask.
    resetSessionRecipe(fixturePair.session)
    const neutral = compareRender('neutral', fixturePair, legacy.newP(), RENDER_W, RENDER_H, baseOpts)
    baseline.set(fixtureKey, neutral.legacy)

    const legacyEdited = legacy.newP()
    applyGlobalEdit(legacyEdited)
    legacyEdited.masks = editedMasks({
      sky: legacySky.raster, subject: legacySubject.raster, skin: legacySkin.raster,
    }, (type, extra) => legacy.newMask(type, extra))

    resetSessionRecipe(fixturePair.session)
    applyGlobalEdit(fixturePair.session.recipe)
    fixturePair.session.recipe.masks = editedMasks({
      sky: portSky.raster, subject: portSubject.raster, skin: portSkin.raster,
    }, newMask)
    const edited = compareRender('edited auto masks selected alpha', fixturePair, legacyEdited,
      RENDER_W, RENDER_H, { ...baseOpts, sel: 2 }, fixtureKey)
    if (!edited.legacy.some((byte, i) => i % 4 === 3 && byte > 0 && byte < 255)) {
      throw new Error('Expected a soft selected mask in the edited render alpha channel')
    }

    // Background blur: session.addAutoMask mirrors legacy blurBackground (inverted subject, blur 55).
    resetSessionRecipe(fixturePair.session)
    const auto = fixturePair.session.addAutoMask('background')
    if (!auto) throw new Error('Background blur was rejected on the fixture')
    if (auto.type !== 'subject' || auto.invert !== true || auto.adj.blur !== 55) {
      throw new Error(`Unexpected background blur mask: ${auto.type}, invert ${String(auto.invert)}, blur ${auto.adj.blur}`)
    }
    const autoRaster = auto.raster
    if (!autoRaster) throw new Error('Background blur mask has no raster')
    compareRaster('background blur raster', legacySubject.raster, autoRaster)
    if (fixturePair.session.recipe.masks.length !== 1 || fixturePair.session.recipe.masks[0] !== auto) {
      throw new Error('Background blur was not added exactly once')
    }
    const legacyBlur = legacy.newMask('subject', {
      raster: legacySubject.raster, name: 'Background blur', invert: true,
    })
    legacyBlur.adj.blur = 55
    const legacyBlurRecipe = legacy.newP()
    legacyBlurRecipe.masks = [legacyBlur]
    compareRender('background blur', fixturePair, legacyBlurRecipe,
      RENDER_W, RENDER_H, { ...baseOpts, sel: -1 }, fixtureKey)

    const { session } = fixturePair
    resetSessionRecipe(session)
    const objectRecipe = legacy.newP()
    for (const p of [session.recipe, objectRecipe]) {
      p.geo.rot = 1
      p.geo.crop = [0.08, 0.12, 0.84, 0.76]
    }
    const raster = legacy.objectRaster(img, objectRecipe.geo, 0.3, 0.43)
    const object = session.selectObject(0.3, 0.43)
    if (!raster || !object?.raster || !object.refined) throw new Error('Missing rotated object selection')
    compareRaster('rotated object', raster, object.raster)
    const ref = legacy.newMask('brush', { raster })
    objectRecipe.masks.push(ref)
    ref.adj.exposure = object.adj.exposure = 1
    for (const [shift, feather] of [[-20, 25], [15, 0], [0, 0]]) {
      ref.edgeShift = shift
      ref.edgeFeather = feather
      legacy.applyEdge(ref)
      setMaskEdge(object, shift, feather)
      compareRaster(`object edges ${shift}/${feather}`, ref.raster!, object.raster)
    }
    compareRender('cropped object edit', fixturePair, objectRecipe, RENDER_W, RENDER_H, { ...baseOpts, sel: 0 })
    compareRaster('skin placement', legacyRefinedSkin, session.addAutoMask('skin')!.raster!)
    compareRaster('subject placement', legacyRefinedSubject, session.addAutoMask('subject', { refine: true })!.raster!)
    compareRaster('sky after crop', legacySky.raster, session.addAutoMask('sky')!.raster!)
    while (session.recipe.masks.length < MAX_MASKS) session.recipe.masks.push(newMask('linear'))
    if (session.addAutoMask('sky') || session.selectObject(0.3, 0.43) || session.recipe.masks.length !== MAX_MASKS) {
      throw new Error('Mask limit not enforced')
    }

    // Negative flat frame: every detector and background blur must reject it.
    const flatImg = flatPair.legacy.img
    const flatSky = legacy.skyMask(flatImg)
    compareFlatResult('flat sky', flatSky, flatPair.session.detectMask('sky'))
    const flatSubject = legacy.subjectMask(flatImg)
    compareFlatResult('flat subject', flatSubject, flatPair.session.detectMask('subject'))
    const flatSkin = legacy.skinMask(flatImg)
    compareFlatResult('flat skin', flatSkin, flatPair.session.detectMask('skin'))
    resetSessionRecipe(flatPair.session)
    for (const kind of ['background', 'sky', 'skin', 'subject'] as const) {
      if (flatPair.session.addAutoMask(kind) || flatPair.session.recipe.masks.length) {
        throw new Error(`${kind} should be rejected on a flat frame`)
      }
    }

    // The portrait forces the 1280px guide cap and area averaging back to 768.
    const image = new Image()
    image.src = `data:image/webp;base64,${portrait}`
    await image.decode()
    const bitmap = document.createElement('canvas')
    const w = bitmap.width = image.naturalWidth, h = bitmap.height = image.naturalHeight
    if (h <= 1280 || w >= h) throw new Error('Expected a full-size portrait fixture')
    bitmap.getContext('2d')!.drawImage(image, 0, 0)
    const portraitPair = createPair({ name: 'portrait', bitmap, w, h }, force)
    try {
      const portraitImg = portraitPair.legacy.img
      const skin = legacy.skinMask(portraitImg)
      const subject = legacy.subjectMask(portraitImg)
      compareMaskResult('portrait skin', skin, portraitPair.session.detectMask('skin'), 0.003)
      compareMaskResult('portrait subject', subject, portraitPair.session.detectMask('subject'), 0.01)
      const refined = legacy.refineRaster(portraitImg, skin.raster)
      const layer = portraitPair.session.addAutoMask('skin')
      if (!layer?.raster) throw new Error('Missing portrait skin layer')
      compareRaster('portrait refined skin', refined, layer.raster)
      const p = legacy.newP()
      const reference = legacy.newMask('brush', { raster: refined })
      reference.adj.exposure = layer.adj.exposure = 0.7
      p.masks.push(reference)
      compareRender('portrait skin edit', portraitPair, p, RENDER_H, RENDER_W, { ...baseOpts, sel: 0 })
      layer.raster.fill(0)
      compareRaster('interleaved session revisit', legacySkin.raster, session.detectMask('skin').raster)
    } finally {
      disposePair(portraitPair)
    }
    return { masks, renders, pixels: pixelsCompared, differences }
  } finally {
    disposePair(fixturePair)
    disposePair(flatPair)
  }
}
