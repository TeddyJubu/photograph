import { afterEach, beforeEach, expect, test } from 'vitest'
import {
  PAPER, composeFrame, dateString, fontFor, frameLayout, framePaper, loadFonts, lumHex, paintDate, paintFrame, paintText, rrect,
} from './frame'
import type { Rect, TextHit } from './frame'
import type { Frame, TextLayer } from './model/recipe'

const frame = (o: Partial<Frame> = {}): Frame => ({ style: 'white', size: 5, color: '#f3efe6', aspect: 'fit', date: false, dateText: '', ...o })
const text = (o: Partial<TextLayer> = {}): TextLayer => ({ t: 'hi', font: 'sans', size: 5, x: 0.5, y: 0.5, color: '#ffffff', align: 'center', ...o })

// ---- frameLayout ----------------------------------------------------------------

test('frameLayout returns null for a missing frame or none+fit', () => {
  expect(frameLayout(100, 60, null)).toBe(null)
  expect(frameLayout(100, 60, frame({ style: 'none', aspect: 'fit' }))).toBe(null)
})

test('frameLayout lays out an even paper border around the photo', () => {
  expect(frameLayout(100, 60, frame({ size: 10 }))).toEqual({ W: 112, H: 72, x: 6, y: 6, w: 100, h: 60, r: 0, or: 0 })
})

test('frameLayout none+ratio drops the border but keeps the aspect', () => {
  expect(frameLayout(100, 60, frame({ style: 'none', aspect: '1:1' }))).toEqual({ W: 100, H: 100, x: 0, y: 20, w: 100, h: 60, r: 0, or: 0 })
})

const nearLayout = (L: ReturnType<typeof frameLayout>, exp: Partial<NonNullable<ReturnType<typeof frameLayout>>>) => {
  for (const [k, v] of Object.entries(exp)) expect((L as unknown as Record<string, number>)[k]).toBeCloseTo(v as number, 6)
}

test('frameLayout film, instant, scrap and gallery match legacy geometry', () => {
  nearLayout(frameLayout(100, 100, frame({ style: 'film', size: 2 })), { W: 107, H: 122, x: 3.5, y: 11 }) // rebate beats size 2: t=bt=max(11,2), l=r=max(3.5,0.8)
  nearLayout(frameLayout(100, 100, frame({ style: 'film', size: 20 })), { W: 116, H: 140, x: 8, y: 20 }) // b=20 wins vertically, 40% of it horizontally
  nearLayout(frameLayout(100, 100, frame({ style: 'instant', size: 4 })), { W: 110, H: 123, x: 5, y: 5 }) // s=max(5,4), bt=3.6*s=18
  nearLayout(frameLayout(100, 100, frame({ style: 'scrap', size: 3 })), { W: 107, H: 109.1, x: 3.5, y: 3.5 }) // bt=1.6*s=5.6
  nearLayout(frameLayout(100, 100, frame({ style: 'gallery', size: 4 })), { W: 126, H: 130.55, x: 13, y: 13 }) // s=max(13, 8.8), bt=1.35*s=17.55
})

test('frameLayout rounded carries the corner radii, ticket the right stub', () => {
  nearLayout(frameLayout(100, 100, frame({ style: 'rounded', size: 5 })), { r: 3.5, or: 4.5 })
  const roundedZero = frameLayout(100, 100, frame({ style: 'rounded', size: 0 }))!
  expect(roundedZero.or).toBeCloseTo(roundedZero.r, 6) // no border -> outer radius falls back to inner
  nearLayout(frameLayout(100, 100, frame({ style: 'ticket', size: 3 })), { x: 4, y: 4, or: 3, W: 140 }) // s=max(4,3), r=max(36,16)
})

test('frameLayout widens or grows the short side to the chosen aspect', () => {
  const wider = frameLayout(100, 100, frame({ aspect: '3:2' })) // 1 < 1.5 -> width grows
  expect(wider).toMatchObject({ W: 165, H: 110, x: 32.5, y: 5 })
  const taller = frameLayout(100, 100, frame({ aspect: '9:16' })) // 1 > 0.5625 -> height grows
  expect(taller!.W).toBe(110)
  expect(taller!.H).toBeCloseTo(110 / 0.5625, 6)
  expect(taller!.y).toBeCloseTo(5 + (110 / 0.5625 - 110) / 2, 6)
  const portrait = frameLayout(100, 60, frame({ aspect: '4:5' })) // 106/66 > 0.8 -> height grows to 106/0.8
  expect(portrait).toMatchObject({ W: 106, H: 132.5, x: 3, y: 36.25 })
})

// ---- paper, luminance, fonts, dates ---------------------------------------------

test('framePaper maps the legacy palette with colour, none and fallback', () => {
  expect(framePaper(frame({ style: 'film' }))).toBe(PAPER.film)
  expect(framePaper(frame({ style: 'black' }))).toBe('#0b0b0b')
  expect(framePaper(frame({ style: 'color', color: '#123456' }))).toBe('#123456')
  expect(framePaper(frame({ style: 'none' }))).toBe('#ffffff')
  expect(framePaper(frame({ style: 'does-not-exist' as Frame['style'] }))).toBe('#f6f4ef')
})

test('lumHex matches Rec.709 weights', () => {
  expect(lumHex('#ffffff')).toBeCloseTo(1, 5)
  expect(lumHex('#000000')).toBe(0)
  expect(lumHex('#808080')).toBeCloseTo(128 / 255, 5)
})

test('fontFor substitutes the rounded pixel size and falls back to sans', () => {
  expect(fontFor({ font: 'sans' }, 40)).toBe('600 40px "Inter", "Helvetica Neue", Arial, sans-serif')
  expect(fontFor({ font: 'mono' }, 10.6)).toContain('11px "Courier Prime"')
  expect(fontFor({ font: 'hand' }, 7)).toContain('500 7px "Caveat"')
  expect(fontFor({ font: 'zzz' as TextLayer['font'] }, 9)).toBe(fontFor({ font: 'sans' }, 9))
})

test('dateString prefers dateText, parses EXIF and falls back to today', () => {
  expect(dateString(frame({ dateText: "'99  12  31" }))).toBe("'99  12  31")
  expect(dateString(frame(), { exif: { taken: '2024:03:05 10:00:00' } })).toBe("'24  3  5")
  expect(dateString(frame(), { exif: { taken: 'garbage' } })).toMatch(/^'\d\d  \d+  \d+$/)
  expect(dateString(frame())).toMatch(/^'\d\d  \d+  \d+$/)
})

// ---- a recording 2-D context ------------------------------------------------------

const recCtx = () => {
  let ctx: Record<string, unknown> | null = null
  const r = {
    texts: [] as string[], fonts: [] as string[], images: [] as [unknown, number, number][],
    rects: [] as number[][], fillRects: [] as number[][], strokeRects: [] as number[][],
    arcs: [] as number[][], fills: [] as (string | undefined)[], fillStyles: [] as unknown[],
    letterSpacing: '', textAlign: '', font: '',
    fillText(s: string, x: number, y: number) { void x; void y; r.texts.push(s) },
    measureText: (s: string) => ({ width: s.length * 10 }),
    drawImage(c: unknown, x: number, y: number) { r.images.push([c, x, y]) },
    fillRect(x: number, y: number, w: number, h: number) { r.fillRects.push([x, y, w, h]) },
    strokeRect(x: number, y: number, w: number, h: number) { r.strokeRects.push([x, y, w, h]) },
    fill(rule?: string) { r.fills.push(rule); r.fillStyles.push(ctx?.fillStyle) },
    clip(_rule?: string) {},
    moveTo(_x: number, _y: number) {},
    arcTo(x1: number, y1: number, x2: number, y2: number, rr: number) { r.arcs.push([x1, y1, x2, y2, rr]) },
    rect(x: number, y: number, w: number, h: number) { r.rects.push([x, y, w, h]) },
    arc(_x: number, _y: number, _rr: number, _s: number, _e: number) {},
    lineTo(_x: number, _y: number) {},
    setLineDash(_d: number[]) {},
    translate(_x: number, _y: number) {},
    rotate(_a: number) {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    closePath() {}, beginPath() {}, save() {}, restore() {}, stroke() {},
  }
  const x: Record<string, unknown> = { ...r }
  ctx = x
  Object.defineProperty(x, 'font', { get: () => r.font, set: (v: string) => { r.font = v; r.fonts.push(v) } })
  Object.defineProperty(x, 'letterSpacing', { get: () => r.letterSpacing, set: (v: string) => { r.letterSpacing = v } })
  return { x: x as unknown as CanvasRenderingContext2D, r }
}

// ---- rrect ----------------------------------------------------------------------

test('rrect takes the rect shortcut for flat corners and clamps the radius', () => {
  const a = recCtx()
  rrect(a.x, 0, 0, 10, 10, 0)
  expect(a.r.rects).toEqual([[0, 0, 10, 10]])
  const b = recCtx()
  rrect(b.x, 0, 0, 10, 10, 99)
  expect(b.r.arcs).toHaveLength(4)
  expect(b.r.arcs.every(p => p[4] === 5)).toBe(true) // clamped to W/2
})

// ---- paintText and hit testing ----------------------------------------------------

test('paintText centres multi-line text and reports hit boxes per layer', () => {
  const { x, r } = recCtx()
  const hits: TextHit[] = []
  paintText(x, [0, 0, 1000, 1000], { text: [text({ t: 'Hi\nThere', size: 10, align: 'center', x: 0.5, y: 0.5 })] }, hits)
  expect(r.texts).toEqual(['Hi', 'There'])
  expect(r.fonts[0]).toContain('100px "Inter"') // size 10% of the 1000px box
  expect(hits).toHaveLength(1)
  expect(hits[0].i).toBe(0)
  expect(hits[0].r[0]).toBe(467) // x0 = 500 - wmax/2 (wmax 50 for 'There') - 8px pad
  expect(hits[0].r[1]).toBe(379) // Y - hh/2 - 6
  expect(hits[0].r[2]).toBe(66)  // wmax + 16
  expect(hits[0].r[3]).toBeCloseTo(242, 6) // px * 1.15 * 2 lines + 12
})

test('paintText hit boxes follow the alignment: left keeps the anchor, right offsets back', () => {
  const left: TextHit[] = [], right: TextHit[] = []
  const a = recCtx(), b = recCtx()
  paintText(a.x, [0, 0, 500, 500], { text: [text({ t: 'hey', align: 'left', x: 0.5, y: 0.5, size: 10 })] }, left)
  paintText(b.x, [0, 0, 500, 500], { text: [text({ t: 'hey', align: 'right', x: 0.5, y: 0.5, size: 10 })] }, right)
  expect(left[0].r[0]).toBe(250 - 8)        // X itself, minus the 8px pad
  expect(right[0].r[0]).toBe(250 - 30 - 8)  // X - wmax(30), minus the pad
  expect(left[0].r[2]).toBe(right[0].r[2])  // same width: 30 + 16
})

test('paintText uppercases with up, tracks letters and shrinks over-wide text', () => {
  const { x, r } = recCtx()
  const long = 'x'.repeat(150) // 1500 units of measured width vs the 920 cap on a 1000px box
  paintText(x, [0, 0, 1000, 1000], { text: [text({ t: long, up: true, ls: 0.1, size: 20 })] }, null)
  expect(r.texts[0]).toBe(long.toUpperCase())
  expect(r.fonts.map(f => f.match(/^600 (\d+)px/)?.[1])).toEqual(['200', '123']) // shrunk to 920/1500 of px
  expect(r.letterSpacing).toBe((0.1 * 200 * (920 / 1500)).toFixed(1) + 'px')      // re-tracked at the shrunk size
})

test('paintText picks the shadow colour from the text luminance', () => {
  const dark = recCtx(), light = recCtx()
  paintText(dark.x, [0, 0, 100, 100], { text: [text({ color: '#101010' })] }, null)
  paintText(light.x, [0, 0, 100, 100], { text: [text({ color: '#efefef' })] }, null)
  expect((dark.x as unknown as { shadowColor: string }).shadowColor).toBe('rgba(255,255,255,.25)')
  expect((light.x as unknown as { shadowColor: string }).shadowColor).toBe('rgba(0,0,0,.45)')
})

// ---- paintFrame -------------------------------------------------------------------

test('paintFrame fills the paper with an even-odd hole and skips the rebate print', () => {
  const { x, r } = recCtx()
  const F = frame({ size: 10 })
  const L = frameLayout(100, 60, F)!
  paintFrame(x, [0, 0, 112, 72], [6, 6, 100, 60], F, L, 1, null, false)
  expect(r.fillStyles[0]).toBe(PAPER.white) // paper fill first
  expect(r.fillStyles[1]).toHaveProperty('addColorStop') // then the paper-tooth gradient over the border
  expect(r.fills).toContain('evenodd')
  expect(r.texts).toEqual([]) // white has no rebate print
})

test('paintFrame draws the film rebate with the legacy edge print and frame number', () => {
  const { x, r } = recCtx()
  const F = frame({ style: 'film', size: 2 })
  const L = frameLayout(100, 100, F)!
  paintFrame(x, [0, 0, L.W, L.H], [L.x, L.y, 100, 100], F, L, 1, { frameNo: 14 }, false)
  expect(r.texts).toContain('VIGNETTE 400')
  expect(r.texts).toContain('14   \u25B8 14A')
  expect(r.texts).toContain('15A')
  expect(r.fillRects).toHaveLength(22) // the barcode strip
  expect(r.fillStyles).toContain('#e9e4da') // sprocket holes painted before the edge print
})

test('paintDate stamps the orange EXIF imprint', () => {
  const { x, r } = recCtx()
  const ph: Rect = [0, 0, 200, 100]
  paintDate(x, ph, frame({ date: true }), { exif: { taken: '2020:01:02' } })
  expect(r.texts).toEqual(["'20  1  2", "'20  1  2"]) // glow pass then core pass
  expect(r.fonts[0]).toContain('px ui-monospace')
})

// ---- composeFrame with a stubbed DOM ---------------------------------------------

const fakeCanvas = () => {
  const { x, r } = recCtx()
  const cv = { width: 0, height: 0, getContext: () => x } as unknown as HTMLCanvasElement & { _rec: typeof r }
  return { cv, r }
}

let canvases: { cv: HTMLCanvasElement; r: ReturnType<typeof recCtx>['r'] }[] = []
const stubDoc = () => {
  ;(globalThis as Record<string, unknown>).document = {
    createElement: () => { const c = fakeCanvas(); canvases.push({ cv: c.cv, r: c.r }); return c.cv },
  }
}

beforeEach(() => { canvases = [] })
afterEach(() => { delete (globalThis as Record<string, unknown>).document })

test('composeFrame passes the photo through untouched without frame, date or text', async () => {
  const photo = fakeCanvas().cv; photo.width = 64; photo.height = 32
  const out = await composeFrame(photo, { frame: frame({ style: 'none', aspect: 'fit' }), text: [] })
  expect(out).toBe(photo)
})

test('composeFrame wraps the photo in its paper at the layout offset', async () => {
  stubDoc()
  const photo = fakeCanvas().cv; photo.width = 100; photo.height = 60
  const out = await composeFrame(photo, { frame: frame({ size: 10 }), text: [] })
  expect(out).not.toBe(photo)
  expect(out.width).toBe(112); expect(out.height).toBe(72)
  const rec = canvases.at(-1)!.r
  expect(rec.fillRects[0]).toEqual([0, 0, 112, 72]) // paper flood fill
  expect(rec.images).toEqual([[photo, 6, 6]])       // photo drawn at the layout offset
})

test('composeFrame composites rounded frames onto a white backdrop', async () => {
  stubDoc()
  const photo = fakeCanvas().cv; photo.width = 100; photo.height = 100
  const out = await composeFrame(photo, { frame: frame({ style: 'rounded', size: 5 }), text: [] })
  expect(canvases).toHaveLength(2) // the composed canvas, then the backdrop
  expect(out.width).toBe(110); expect(out.height).toBe(110)
  const backdrop = canvases[1].r
  expect(backdrop.fillRects[0]).toEqual([0, 0, 110, 110]) // white sheet under the rounded corners
  expect(backdrop.images).toEqual([[canvases[0].cv, 0, 0]])
})

test('composeFrame draws date and text even without a frame', async () => {
  stubDoc()
  const photo = fakeCanvas().cv; photo.width = 100; photo.height = 100
  const out = await composeFrame(photo, {
    frame: frame({ style: 'none', aspect: 'fit', date: true }),
    text: [text({ t: 'hello' })],
  }, { exif: { taken: '1999:12:31' } })
  expect(out.width).toBe(100); expect(out.height).toBe(100)
  const rec = canvases.at(-1)!.r
  expect(rec.texts).toContain("'99  12  31")
  expect(rec.texts).toContain('hello')
})

// ---- font loading is best-effort --------------------------------------------------

test('loadFonts resolves without a DOM and without the font API', async () => {
  delete (globalThis as Record<string, unknown>).document
  await expect(loadFonts({ text: [text()] })).resolves.toBeUndefined()
  stubDoc()
  await expect(loadFonts({ text: [text()] })).resolves.toBeUndefined() // document.fonts missing -> safe return
})
