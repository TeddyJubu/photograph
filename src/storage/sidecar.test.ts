import { describe, expect, test } from 'vitest'
import { MAX_MASKS, MAX_SPOTS, MASK_RES, newMask, newRecipe } from '../engine/model/recipe'
import { parseSidecar, sanitizeRecipe, serializeSidecar, type Edits } from './sidecar'

const MASK_BYTES = MASK_RES * MASK_RES
const MASK_B64_MAX = Math.ceil(MASK_BYTES / 3) * 4
const raster = (seed = 1) => {
  const out = new Uint8Array(MASK_BYTES)
  for (let i = 0; i < out.length; i += 997) out[i] = (i + seed) & 0xff
  return out
}

describe('sanitizeRecipe', () => {
  test('returns defaults for malformed input', () => {
    const base = newRecipe()
    for (const bad of [undefined, null, 1, 'x', true, [], [1, 2]]) {
      expect(sanitizeRecipe(bad)).toEqual(base)
    }
  })

  test('clamps finite slider values and rejects non-finite values', () => {
    const r = sanitizeRecipe({
      exposure: 99,
      contrast: -999,
      sharpen: 500,
      sharpRadius: 0.01,
      leakType: 9,
      grain: Number.NaN,
      clarity: Number.POSITIVE_INFINITY,
      temp: '15',
      lookAmt: Number.NEGATIVE_INFINITY,
      notASlider: 123,
    })
    expect(r.exposure).toBe(5)
    expect(r.contrast).toBe(-100)
    expect(r.sharpen).toBe(150)
    expect(r.sharpRadius).toBe(0.5)
    expect(r.leakType).toBe(5)
    expect(r.grain).toBe(0)
    expect(r.clarity).toBe(0)
    expect(r.temp).toBe(15)
    expect(r.lookAmt).toBe(70)
    expect('notASlider' in r).toBe(false)
  })

  test('sanitizes curves, hsl, grade and looks', () => {
    const r = sanitizeRecipe({
      curve: {
        rgb: [[0.9, 0.8], [0.1, 0.2], [0.1005, 2]],
        r: [[0, 0]],
        g: [[0, 0], [1, 1], [0.5, 0.5], [0.2, 0.2], [0.8, 0.8], [0.3, 0.3], [0.7, 0.7], [0.4, 0.4], [0.6, 0.6], [0.25, 0.25], [0.75, 0.75], [0.35, 0.35], [0.65, 0.65]],
        b: [[0, 0], [0.5, 0.5]],
      },
      hsl: [[120, -999, 50], 'bad'],
      grade: { sh: [-400, 150, -150], mid: [400, 20, 10], hi: [370, 0, 0], blend: 200, balance: -200 },
      look: 'marigold',
    })
    expect(r.curve.rgb[0]).toEqual([0.1, 0.2])
    expect(r.curve.rgb[1][0]).toBeCloseTo(0.104, 12)
    expect(r.curve.rgb[1][1]).toBe(1)
    expect(r.curve.rgb[2]).toEqual([0.9, 0.8])
    expect(r.curve.r).toEqual([[0, 0], [1, 1]])
    expect(r.curve.g).toEqual([[0, 0], [1, 1]])
    expect(r.curve.b).toEqual([[0, 0], [0.5, 0.5]])
    expect(r.hsl[0]).toEqual([100, -100, 50])
    expect(r.hsl[1]).toEqual([0, 0, 0])
    expect(r.grade.sh).toEqual([320, 100, -100])
    expect(r.grade.mid).toEqual([40, 20, 10])
    expect(r.grade.hi).toEqual([10, 0, 0])
    expect(r.grade.blend).toBe(100)
    expect(r.grade.balance).toBe(-100)
    expect(r.look).toBe('marigold')

    expect(sanitizeRecipe({ look: 'my-saved_1' }).look).toBe('my-saved_1')
    expect(sanitizeRecipe({ look: 'cl-abc-2' }).look).toBe('cl-abc-2')
    expect(sanitizeRecipe({ look: 'not-a-look' }).look).toBe('none')
    expect(sanitizeRecipe({ look: 'my-' + 'a'.repeat(61) }).look).toBe('none')
  })

  test('sanitizes geometry, crop bounds, rotation and aspect', () => {
    const r = sanitizeRecipe({
      geo: {
        crop: [0.5, 0.5, 0.9, -1],
        angle: 90,
        rot: -7,
        flipH: 1,
        flipV: 0,
        perspV: 300,
        perspH: -300,
        aspect: '16:9',
      },
    })
    expect(r.geo.crop).toEqual([0.5, 0.5, 0.5, 0.02])
    expect(r.geo.angle).toBe(45)
    expect(r.geo.rot).toBe(1)
    expect(r.geo.flipH).toBe(true)
    expect(r.geo.flipV).toBe(false)
    expect(r.geo.perspV).toBe(100)
    expect(r.geo.perspH).toBe(-100)
    expect(r.geo.aspect).toBe('16:9')

    expect(sanitizeRecipe({ geo: { crop: [-1, 2, 0, 0], rot: -5, aspect: 'bogus' } }).geo).toMatchObject({
      crop: [0, 0.98, 0.02, 0.02],
      rot: 3,
      aspect: 'orig',
    })
    expect(sanitizeRecipe({ geo: { rot: -9 } }).geo.rot).toBe(0)
    expect(sanitizeRecipe({ geo: { aspect: '5:4' } }).geo.aspect).toBe('5:4')
  })

  test('caps and clamps heal spots', () => {
    const many = Array.from({ length: MAX_SPOTS + 10 }, (_, i) => ({
      x: i / 100, y: 0.4, r: 0.5, dx: -2, dy: 2, g: 9, c: i % 2 ? 1 : 0,
    }))
    const r = sanitizeRecipe({ spots: [null, ...many] })
    expect(r.spots).toHaveLength(MAX_SPOTS - 1)
    expect(r.spots[0]).toEqual({ x: 0, y: 0.4, r: 0.2, dx: -0.5, dy: 0.5, g: 2 })
    expect(r.spots[1]).toEqual({ x: 0.01, y: 0.4, r: 0.2, dx: -0.5, dy: 0.5, g: 2, c: 1 })
    expect(sanitizeRecipe({ spots: many }).spots).toHaveLength(MAX_SPOTS)
    expect(sanitizeRecipe({ spots: [{ x: 5, y: -5, r: 0, dx: 9, dy: -9, g: 0 }] }).spots[0]).toEqual({
      x: 1, y: 0, r: 0.003, dx: 0.5, dy: -0.5, g: 0.5,
    })
  })

  test('sanitizes frame and text layers with caps', () => {
    const r = sanitizeRecipe({
      frame: { style: 'film', size: 99, color: '#ABCDEF', aspect: '4:5', date: 1, dateText: "12/18 '26 <b>!!" },
      text: [
        { t: 'A'.repeat(200), font: 'hand', size: 100, x: -1, y: 2, color: '#FF00AA', align: 'right', ls: 9, up: 1, extra: 'x' },
        { t: 'bad font', font: 'comic', color: 'red', align: 'justify' },
        { nope: 1 },
        ...Array.from({ length: 4 }, () => ({ t: 'overflow' })),
      ],
    })
    expect(r.frame).toEqual({
      style: 'film', size: 30, color: '#abcdef', aspect: '4:5', date: true, dateText: "12/18 '26 ",
    })
    expect(r.text).toHaveLength(3)
    expect(r.text[0]).toEqual({
      t: 'A'.repeat(80), font: 'hand', size: 30, x: 0, y: 1, color: '#ff00aa', align: 'right', ls: 0.6, up: true,
    })
    expect(r.text[1]).toEqual({
      t: 'bad font', font: 'sans', size: 7, x: 0.5, y: 0.85, color: '#ffffff', align: 'center', ls: 0, up: false,
    })
    expect(r.text[2].t).toBe('overflow')
    expect(sanitizeRecipe({ text: Array.from({ length: 6 }, (_, i) => ({ t: `t${i}` })) }).text).toHaveLength(4)
    expect(sanitizeRecipe({ frame: { style: 'bogus', color: 'red', aspect: 'bogus' } }).frame).toMatchObject({
      style: 'none', color: '#f3efe6', aspect: 'fit',
    })
  })

  test('sanitizes masks per type, preserves brush, caps at MAX_MASKS, and rejects invalid', () => {
    const brushRaster = raster(2)
    const r = sanitizeRecipe({
      masks: [
        null,
        { type: 'brush', raster: brushRaster, base: raster(3), refined: true, edgeShift: 80, edgeFeather: -4, extra: true },
        { type: 'linear', p0: [9, -9], p1: [0.2, 0.4], opacity: 200, op: 'sub', touch: 1, name: 'N'.repeat(60), extra: true },
        { type: 'radial', c: [0.1, 0.2], r: [0, 9], rot: 400, feather: -5 },
        { type: 'sky', feather: 200 },
        { type: 'subject', invert: 1, on: false, adj: { exposure: 9, noise: -5, blur: 200, clarity: 500, bogus: 1 } },
        { type: 'lum', lo: 80, hi: 20, smooth: 500 },
        { type: 'color', lab: [2, -2, 2], tol: 0 },
        ...Array.from({ length: MAX_MASKS }, (_, i) => ({ type: 'linear', name: `m${i}` })),
      ],
    })
    expect(r.masks).toHaveLength(MAX_MASKS - 1)
    expect(r.masks.some(m => m.type === 'brush')).toBe(true)
    const capped = sanitizeRecipe({
      masks: Array.from({ length: MAX_MASKS + 3 }, () => ({ type: 'linear' })),
    })
    expect(capped.masks).toHaveLength(MAX_MASKS)

    expect(r.masks[0]).toMatchObject({
      type: 'brush', raster: brushRaster, refined: true, edgeShift: 50, edgeFeather: 0,
    })
    expect('extra' in r.masks[0]).toBe(false)
    expect(r.masks[1]).toMatchObject({
      type: 'linear', p0: [2, -1], p1: [0.2, 0.4], opacity: 100, op: 'sub', touch: true, name: 'N'.repeat(40),
    })
    expect('extra' in r.masks[1]).toBe(false)
    expect(r.masks[2]).toMatchObject({ type: 'radial', c: [0.1, 0.2], r: [0.01, 3], rot: 180, feather: 0 })
    expect(r.masks[3]).toMatchObject({ type: 'sky', feather: 100 })
    expect(r.masks[4]).toMatchObject({ type: 'subject', invert: true, on: false })
    expect(r.masks[4].adj).toMatchObject({ exposure: 4, noise: 0, blur: 100, clarity: 100 })
    expect('bogus' in r.masks[4].adj).toBe(false)
    expect(r.masks[5]).toMatchObject({ type: 'lum', lo: 80, hi: 80, smooth: 100 })
    expect(r.masks[6]).toMatchObject({ type: 'color', lab: [1, -0.5, 0.5], tol: 1 })
  })

  test('sanitizes adjustment layer masks and optional groupInvert', () => {
    const r = sanitizeRecipe({
      masks: [
        { type: 'layer', groupInvert: true, name: 'Layer', adj: { exposure: 0.5 } },
        { type: 'layer', groupInvert: false },
        { type: 'linear', op: 'add', groupInvert: 1 },
        { type: 'radial', op: 'sub' },
      ],
    })
    expect(r.masks[0]).toMatchObject({
      type: 'layer', name: 'Layer', groupInvert: true, on: true, invert: false, opacity: 100,
    })
    expect(r.masks[0].adj.exposure).toBe(0.5)
    expect(r.masks[1]).toMatchObject({ type: 'layer', name: 'Adjustment layer' })
    expect('groupInvert' in r.masks[1]).toBe(false)
    expect(r.masks[2]).toMatchObject({ type: 'linear', op: 'add', groupInvert: true })
    expect('groupInvert' in r.masks[3]).toBe(false)
    expect(r.masks[3].op).toBe('sub')
  })

  test('preserves typed-array rasters/base and edge settings, drops wrong-sized arrays', () => {
    const ras = raster(3)
    const base = raster(7)
    const short = new Uint8Array(12)
    const r = sanitizeRecipe({
      masks: [
        { type: 'sky', raster: ras, base, refined: true, edgeShift: 80, edgeFeather: -4 },
        { type: 'subject', raster: short, base: short, edgeShift: Number.NaN, edgeFeather: 20, refined: false },
      ],
    })
    expect(r.masks[0].raster).toBe(ras)
    expect(r.masks[0].base).toBe(base)
    expect(r.masks[0]).toMatchObject({ refined: true, edgeShift: 50, edgeFeather: 0 })
    expect(r.masks[1].raster).toBeUndefined()
    expect(r.masks[1].base).toBeUndefined()
    expect(r.masks[1]).toMatchObject({ refined: false, edgeShift: 0, edgeFeather: 20 })

    const plain = sanitizeRecipe({ masks: [{ type: 'linear' }] }).masks[0]
    expect('refined' in plain).toBe(false)
    expect('edgeShift' in plain).toBe(false)
    expect('raster' in plain).toBe(false)
  })

  test('does not assign arbitrary or prototype-polluting fields', () => {
    const evil = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"exposure":1,"masks":[{"type":"linear","__proto__":{"polluted":true},"adj":{"__proto__":{"polluted":true},"contrast":5}}]}',
    )
    const r = sanitizeRecipe(evil)
    expect(r.exposure).toBe(1)
    expect(r.masks[0].adj.contrast).toBe(5)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect('polluted' in r).toBe(false)
    expect('polluted' in r.masks[0]).toBe(false)
    expect('polluted' in r.masks[0].adj).toBe(false)
  })
})

describe('serializeSidecar / parseSidecar', () => {
  test('roundtrips v2 edits losslessly including rasters, geometry, heal, frame, text, look and edge settings', () => {
    const recipe = newRecipe()
    recipe.exposure = 1.234567
    recipe.contrast = -17
    recipe.look = 'pacific'
    recipe.lookAmt = 42.5
    recipe.lookMood = 2
    recipe.curve.rgb = [[0, 0], [0.25, 0.2], [1, 1]]
    recipe.hsl[2] = [15, -20, 30]
    recipe.grade.sh = [12.5, 30, -10]
    recipe.grade.blend = 61
    recipe.grade.balance = -12
    recipe.geo = {
      crop: [0.123456, 0.2, 0.5, 0.75], angle: -12.345, rot: 3, flipH: true, flipV: true,
      perspV: 22, perspH: -11, aspect: '4:5',
    }
    recipe.spots = [
      { x: 0.1, y: 0.2, r: 0.03, dx: 0.04, dy: -0.02, g: 1.2, c: 1 },
      { x: 0.9, y: 0.8, r: 0.05, dx: -0.1, dy: 0.1, g: 0.8 },
    ]
    recipe.frame = {
      style: 'instant', size: 8.5, color: '#a1b2c3', aspect: '3:2', date: true, dateText: "12/18 '26",
    }
    recipe.text = [
      { t: 'Hello', font: 'serif', size: 12.5, x: 0.25, y: 0.75, color: '#123456', align: 'left', ls: 0.15, up: true },
    ]
    const ras = raster(11)
    const base = raster(29)
    const sky = newMask('sky', {
      name: 'Sky', opacity: 73, raster: ras, base, refined: true, edgeShift: -17.5, edgeFeather: 33.25,
    })
    const linear = newMask('linear', { p0: [0.1, 0.2], p1: [0.8, 0.9], op: 'add', touch: true })
    const radial = newMask('radial', { c: [0.4, 0.6], r: [0.2, 0.3], rot: -45, feather: 22 })
    const lum = newMask('lum', { lo: 25, hi: 70, smooth: 12 })
    const color = newMask('color', { lab: [0.3, 0.1, -0.2], tol: 44 })
    recipe.masks = [sky, linear, radial, lum, color]

    const edits: Edits = { recipe, rating: 4, flag: -1, label: 'green' }
    const text = serializeSidecar(edits)
    const raw = JSON.parse(text)
    expect(raw.app).toBe('Photograph')
    expect(raw.v).toBe(2)
    expect(typeof raw.recipe.masks[0].raster).toBe('string')
    expect(typeof raw.recipe.masks[0].base).toBe('string')
    expect(raw.recipe.masks[0].raster.length).toBe(Math.ceil(MASK_BYTES / 3) * 4)
    expect(raw.recipe.masks[1].raster).toBeUndefined()

    const parsed = parseSidecar(text)
    expect(parsed.rating).toBe(4)
    expect(parsed.flag).toBe(-1)
    expect(parsed.label).toBe('green')
    expect(parsed.recipe.masks[0].raster).toBeInstanceOf(Uint8Array)
    expect(parsed.recipe.masks[0].base).toBeInstanceOf(Uint8Array)
    expect(Buffer.compare(parsed.recipe.masks[0].raster!, ras)).toBe(0)
    expect(Buffer.compare(parsed.recipe.masks[0].base!, base)).toBe(0)
    expect(parsed.recipe).toEqual(recipe)

    // A second pass is stable after typed arrays become base64 on the wire.
    expect(parseSidecar(serializeSidecar(parsed))).toEqual(parsed)
  })

  test('roundtrips Pro brush, object and skin masks with rasters and bases', () => {
    const recipe = newRecipe()
    recipe.exposure = 1.25
    recipe.look = 'pacific'
    const brushRaster = raster(5)
    const objectRaster = raster(9)
    const objectBase = raster(13)
    const skinRaster = raster(17)
    const skinBase = raster(21)
    const brush = newMask('brush', { raster: brushRaster })
    const object = newMask('brush', {
      name: 'Object', raster: objectRaster, base: objectBase, refined: true, edgeShift: 0, edgeFeather: 0,
    })
    const skin = newMask('brush', {
      name: 'Skin', raster: skinRaster, base: skinBase, refined: true, edgeShift: 12, edgeFeather: 7,
    })
    const linear = newMask('linear', { p0: [0.1, 0.2], p1: [0.8, 0.9], op: 'sub' })
    linear.adj.exposure = -0.5
    const sky = newMask('sky')
    recipe.masks = [brush, object, skin, linear, sky]

    const edits: Edits = { recipe, rating: 2, flag: 1, label: 'blue' }
    const text = serializeSidecar(edits)
    const raw = JSON.parse(text)
    expect(raw.recipe.masks).toHaveLength(5)
    expect(raw.recipe.masks.map((m: { type: string }) => m.type)).toEqual(['brush', 'brush', 'brush', 'linear', 'sky'])
    expect(typeof raw.recipe.masks[0].raster).toBe('string')
    expect(raw.recipe.masks[0].raster.length).toBe(MASK_B64_MAX)
    expect(raw.recipe.masks[0].base).toBeUndefined()
    expect(typeof raw.recipe.masks[1].raster).toBe('string')
    expect(typeof raw.recipe.masks[1].base).toBe('string')
    expect(typeof raw.recipe.masks[2].raster).toBe('string')
    expect(typeof raw.recipe.masks[2].base).toBe('string')

    const parsed = parseSidecar(text)
    expect(parsed.rating).toBe(2)
    expect(parsed.flag).toBe(1)
    expect(parsed.label).toBe('blue')
    expect(parsed.recipe.exposure).toBe(1.25)
    expect(parsed.recipe.look).toBe('pacific')
    expect(parsed.recipe.masks).toHaveLength(5)
    expect(parsed.recipe.masks[0]).toMatchObject({ type: 'brush', name: 'Brush', on: true, opacity: 100 })
    expect(parsed.recipe.masks[0].raster).toBeInstanceOf(Uint8Array)
    expect(Buffer.compare(parsed.recipe.masks[0].raster!, brushRaster)).toBe(0)
    expect(parsed.recipe.masks[0].base).toBeUndefined()
    expect(parsed.recipe.masks[1]).toMatchObject({
      type: 'brush', name: 'Object', refined: true, edgeShift: 0, edgeFeather: 0,
    })
    expect(Buffer.compare(parsed.recipe.masks[1].raster!, objectRaster)).toBe(0)
    expect(Buffer.compare(parsed.recipe.masks[1].base!, objectBase)).toBe(0)
    expect(parsed.recipe.masks[2]).toMatchObject({
      type: 'brush', name: 'Skin', refined: true, edgeShift: 12, edgeFeather: 7,
    })
    expect(Buffer.compare(parsed.recipe.masks[2].raster!, skinRaster)).toBe(0)
    expect(Buffer.compare(parsed.recipe.masks[2].base!, skinBase)).toBe(0)
    expect(parsed.recipe.masks[3]).toMatchObject({ type: 'linear', op: 'sub', p0: [0.1, 0.2], p1: [0.8, 0.9] })
    expect(parsed.recipe.masks[3].adj.exposure).toBe(-0.5)
    expect(parsed.recipe.masks[4].type).toBe('sky')
    expect(parsed.recipe).toEqual(recipe)

    // Serialized base64 masks are validated and accepted on write as well as read.
    expect(sanitizeRecipe(raw.recipe)).toEqual(parsed.recipe)
    const rewired = { recipe: raw.recipe, rating: 2, flag: 1, label: 'blue' } as unknown as Edits
    expect(parseSidecar(serializeSidecar(rewired))).toEqual(parsed)
    expect(parseSidecar(serializeSidecar(parsed))).toEqual(parsed)
  })

  test('roundtrips adjustment layers, components and groupInvert without adding default keys', () => {
    const recipe = newRecipe()
    const layer = newMask('layer', { groupInvert: true, opacity: 75 })
    layer.adj.exposure = 0.35
    const add = newMask('radial', { op: 'add', name: 'Sky add' })
    add.adj.temp = 12
    const sub = newMask('brush', { op: 'sub', raster: raster(31) })
    const plain = newMask('layer')
    const linear = newMask('linear', { op: 'add' })
    recipe.masks = [layer, add, sub, plain, linear]

    const text = serializeSidecar({ recipe, rating: 0, flag: 0, label: '' })
    const raw = JSON.parse(text)
    expect(raw.v).toBe(2)
    expect(raw.recipe.masks[0].type).toBe('layer')
    expect(raw.recipe.masks[0].groupInvert).toBe(true)
    expect(raw.recipe.masks[3].groupInvert).toBeUndefined()
    expect('groupInvert' in raw.recipe.masks[3]).toBe(false)
    expect('groupInvert' in raw.recipe.masks[4]).toBe(false)

    const parsed = parseSidecar(text)
    expect(parsed.recipe.masks[0]).toMatchObject({ type: 'layer', groupInvert: true, opacity: 75 })
    expect(parsed.recipe.masks[0].adj.exposure).toBe(0.35)
    expect(parsed.recipe.masks[1]).toMatchObject({ type: 'radial', op: 'add', name: 'Sky add' })
    expect(parsed.recipe.masks[2]).toMatchObject({ type: 'brush', op: 'sub' })
    expect(Buffer.compare(parsed.recipe.masks[2].raster!, raster(31))).toBe(0)
    expect('groupInvert' in parsed.recipe.masks[3]).toBe(false)
    expect('groupInvert' in parsed.recipe.masks[4]).toBe(false)
    expect(parsed.recipe).toEqual(recipe)
    expect(parseSidecar(serializeSidecar(parsed))).toEqual(parsed)
  })

  test('imports v1 and legacy .vignette.json sidecars', () => {
    const v1 = JSON.stringify({
      app: 'Vignette',
      v: 1,
      recipe: {
        exposure: 1.5,
        contrast: 12,
        look: 'marigold',
        lookAmt: 60,
        geo: { crop: [0.1, 0.2, 0.7, 0.6], angle: 3, rot: 1, flipH: true, flipV: false, perspV: 5, perspH: -5, aspect: '16:9' },
        spots: [{ x: 0.25, y: 0.3, r: 0.04, dx: 0.05, dy: 0.01, g: 1.1 }],
        frame: { style: 'white', size: 6, color: '#ffffff', aspect: 'fit', date: false, dateText: '' },
        text: [{ t: 'Legacy', font: 'mono', size: 8, x: 0.5, y: 0.9, color: '#ffffff', align: 'center' }],
        masks: [{ type: 'linear', name: 'Grad', on: true, invert: false, opacity: 80, p0: [0.2, 0.1], p1: [0.2, 0.9], adj: { exposure: 0.5 } }],
      },
      rating: 3,
      flag: 1,
      label: 'amber',
      saved: '2026-01-01T00:00:00.000Z',
    })
    const e = parseSidecar(v1)
    expect(e.rating).toBe(3)
    expect(e.flag).toBe(1)
    expect(e.label).toBe('amber')
    expect(e.recipe.exposure).toBe(1.5)
    expect(e.recipe.contrast).toBe(12)
    expect(e.recipe.look).toBe('marigold')
    expect(e.recipe.lookAmt).toBe(60)
    expect(e.recipe.geo.crop).toEqual([0.1, 0.2, 0.7, 0.6])
    expect(e.recipe.geo.aspect).toBe('16:9')
    expect(e.recipe.spots).toHaveLength(1)
    expect(e.recipe.frame.style).toBe('white')
    expect(e.recipe.text[0].t).toBe('Legacy')
    expect(e.recipe.masks[0]).toMatchObject({ type: 'linear', name: 'Grad', opacity: 80, p0: [0.2, 0.1], p1: [0.2, 0.9] })
    expect(e.recipe.masks[0].adj.exposure).toBe(0.5)

    const minimal = parseSidecar(JSON.stringify({ recipe: { exposure: -2, vibrance: 15 } }))
    expect(minimal.recipe.exposure).toBe(-2)
    expect(minimal.recipe.vibrance).toBe(15)
    expect(minimal.rating).toBe(0)
    expect(minimal.flag).toBe(0)
    expect(minimal.label).toBe('')

    // Older app ids are accepted case-insensitively.
    expect(parseSidecar(JSON.stringify({ app: 'com.photograph.app', v: 2, recipe: { exposure: 1 } })).recipe.exposure).toBe(1)
  })

  test('sanitizes metadata and rejects malformed, foreign, unknown-version and oversized sidecars', () => {
    expect(parseSidecar('not json').recipe).toEqual(newRecipe())
    expect(parseSidecar('null')).toEqual({ recipe: newRecipe(), rating: 0, flag: 0, label: '' })
    expect(parseSidecar('[]')).toEqual({ recipe: newRecipe(), rating: 0, flag: 0, label: '' })
    expect(parseSidecar('{"app":"Other","v":1,"recipe":{"exposure":2}}').recipe.exposure).toBe(0)
    expect(parseSidecar('{"app":"Photograph","v":3,"recipe":{"exposure":2}}').recipe.exposure).toBe(0)
    expect(parseSidecar('{"app":"Photograph","v":"1","recipe":{"exposure":2}}').recipe.exposure).toBe(0)
    expect(parseSidecar('x'.repeat(24 * 1024 * 1024 + 1)).recipe).toEqual(newRecipe())

    expect(parseSidecar('{"app":"Photograph","v":2,"recipe":{"exposure":1},"rating":9,"flag":2,"label":"teal"}')).toMatchObject({
      rating: 5, flag: 0, label: '',
    })
    expect(parseSidecar('{"recipe":{"exposure":1},"rating":-3,"flag":1,"label":"purple"}')).toMatchObject({
      rating: 0, flag: 1, label: 'purple',
    })
    expect(parseSidecar('{"recipe":{"exposure":1},"rating":3.6}').rating).toBe(4)
    expect(parseSidecar('{"recipe":{"exposure":1},"rating":"5"}').rating).toBe(0)
    expect(parseSidecar('{"recipe":{"exposure":1},"flag":-1}').flag).toBe(-1)
  })

  test('rejects bad base64 rasters and bounds malformed serialization input', () => {
    const recipe = newRecipe()
    const wire = (v: string) => v as unknown as Uint8Array
    const goodRaster = raster(41)
    const goodBase = raster(43)
    recipe.masks = [
      newMask('sky', { raster: wire('not base64') }),
      newMask('subject', { raster: wire('!'.repeat(Math.ceil(MASK_BYTES / 3) * 4)) }),
      newMask('linear', { raster: wire('AAAA') }),
      newMask('brush', { raster: goodRaster, base: wire('AAAA') }),
      newMask('brush', { name: 'Object', raster: wire('not base64'), base: goodBase }),
      newMask('brush', { name: 'Skin', raster: new Uint8Array(12), base: new Uint8Array(12) }),
      newMask('brush', { name: 'Oversized', raster: wire('A'.repeat(MASK_B64_MAX + 4)), base: wire('A'.repeat(MASK_B64_MAX + 4)) }),
    ]
    const parsed = parseSidecar(serializeSidecar({ recipe, rating: 0, flag: 0, label: '' }))
    expect(parsed.recipe.masks).toHaveLength(7)
    expect(parsed.recipe.masks[0].raster).toBeUndefined()
    expect(parsed.recipe.masks[1].raster).toBeUndefined()
    expect(parsed.recipe.masks[2].raster).toBeUndefined()
    expect(parsed.recipe.masks[3].type).toBe('brush')
    expect(Buffer.compare(parsed.recipe.masks[3].raster!, goodRaster)).toBe(0)
    expect(parsed.recipe.masks[3].base).toBeUndefined()
    expect(parsed.recipe.masks[4].type).toBe('brush')
    expect(parsed.recipe.masks[4].raster).toBeUndefined()
    expect(Buffer.compare(parsed.recipe.masks[4].base!, goodBase)).toBe(0)
    expect(parsed.recipe.masks[5].raster).toBeUndefined()
    expect(parsed.recipe.masks[5].base).toBeUndefined()
    expect(parsed.recipe.masks[6].raster).toBeUndefined()
    expect(parsed.recipe.masks[6].base).toBeUndefined()

    const hostile = {
      recipe: { exposure: Number.POSITIVE_INFINITY, masks: [{ type: 'sky', raster: 'x'.repeat(10_000_000) }] },
      rating: Number.NaN,
      flag: 99,
      label: 'bogus',
    } as unknown as Edits
    const safe = parseSidecar(serializeSidecar(hostile))
    expect(safe.recipe.exposure).toBe(0)
    expect(safe.recipe.masks[0].raster).toBeUndefined()
    expect(safe).toMatchObject({ rating: 0, flag: 0, label: '' })
  })
})
