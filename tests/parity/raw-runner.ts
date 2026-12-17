import { EngineSession } from '../../src/engine/gl/engine'
import type { Recipe } from '../../src/engine/model/recipe'
import type { RawFit } from '../../src/engine/raw/curve'
import { developRaw } from '../../src/engine/raw/decoder'
import { sourceOfDecoded, type RawSource } from '../../src/engine/raw/source'

type Photo = { img: unknown; stats: { p50: number; air: number[] } }
declare const legacy: {
  maxTex: number
  decodeRaw(bytes: ArrayBuffer, long: number, opts: { eightBit: boolean }): Promise<{
    bmp: ImageBitmap; hdr: (RawSource & { fit: RawFit }) | null; preview: boolean; size: number[]
  }>
  makeRawPhoto(raw: RawSource, w: number, h: number, origW: number): Photo
  makePhoto(bitmap: ImageBitmap, w: number, h: number): Photo
  subjectMask(img: unknown): { raster: Uint8Array }
  newP(): Recipe
  makePipe(): unknown
  renderGL(pipe: unknown, img: unknown, p: Recipe, w: number, h: number, options: { scale: number }): Uint8Array
  freePipe(pipe: unknown): void
  freePhoto(photo: Photo): void
}

function equal(label: string, a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a.length !== b.length) throw new Error(`${label}: ${a.length} vs ${b.length} elements`)
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) throw new Error(`${label}: at ${i}, expected ${a[i]}, got ${b[i]}`)
  }
}

async function restore(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2')!
  const ext = gl.getExtension('WEBGL_lose_context')
  if (!ext) throw new Error('Missing WEBGL_lose_context')
  const once = (type: string) => new Promise<Event>(resolve => canvas.addEventListener(type, resolve, { once: true }))
  const lost = once('webglcontextlost')
  ext.loseContext()
  await lost
  await new Promise<void>(resolve => setTimeout(resolve, 0))
  const restored = once('webglcontextrestored')
  ext.restoreContext()
  await restored
}

export async function compare(data: string, force?: '8bit') {
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
  const sizes: number[][] = []
  let renders = 0, pixels = 0, fallback: number[] = []
  const cases: [number, boolean][] = force ? [[0, true]] : [[0, false], [64, false], [0, true]]
  for (const [long, eightBit] of cases) {
    // Give each worker a separate input buffer; WebKit's routed worker cannot read File blobs.
    const ref = await legacy.decodeRaw(bytes.slice().buffer, long, { eightBit })
    const dec = await developRaw(bytes.slice(), new AbortController().signal, {
      long, eightBit, maxTex: legacy.maxTex,
    })
    try {
      if (ref.preview || dec.preview) throw new Error('Expected sensor development, not a camera preview')
      const source = sourceOfDecoded(dec, legacy.maxTex)
      const { w, h } = source
      if (eightBit) {
        if (dec.hdr || ref.hdr || dec.fit) throw new Error('Unexpected float decode in 8-bit mode')
        fallback = [w, h]
      } else {
        if (!ref.hdr || !dec.hdr || !dec.fit?.ok) throw new Error('DNG did not pass the RAW fit gate')
        const expected = ref.hdr.fit
        equal('sensor', ref.hdr.data, dec.hdr.data)
        equal('curve', expected.curve, dec.hdr.curve)
        equal('range', expected.range, dec.hdr.range)
        for (const k of ['slope', 'bias', 'mad', 'clipOk', 'samples', 'clipAt', 'ok'] as const) {
          if (expected[k] !== dec.fit[k]) throw new Error(`RAW fit mismatch: ${k}`)
        }
        sizes.push([w, h])
      }
      const photo = ref.hdr
        ? legacy.makeRawPhoto(ref.hdr, w, h, ref.size[0])
        : legacy.makePhoto(ref.bmp, w, h)
      const pipe = legacy.makePipe()
      const canvas = document.createElement('canvas')
      const session = new EngineSession({ ...source, stats: photo.stats }, force, canvas)
      try {
        const p = legacy.newP()
        for (const edits of [{}, {
          exposure: -1.5, highlights: -80, whites: -35, look: 'paper', dehaze: 20, sharpen: 90, sharpRadius: 2,
        }]) {
          Object.assign(p, edits)
          Object.assign(session.recipe, edits)
          const expected = legacy.renderGL(pipe, photo.img, p, w, h, { scale: 1 })
          const actual = session.renderGL(w, h)
          if (session.glMode !== (force ? 'gl8' : 'gl16') || session.rawActive !== !eightBit) {
            throw new Error('Unexpected GPU source')
          }
          equal(`DNG ${w}x${h} ${eightBit ? 'display' : 'linear'}`, expected, actual)
          if (actual[0] >= actual[(w - 1) * 4]) throw new Error('Expected an increasing brightness ramp')
          renders++
          pixels += w * h
        }
        equal('oriented sensor size', ref.size, [dec.origW, dec.origH])
        if (!long && !eightBit) {
          const subject = legacy.subjectMask(photo.img).raster
          equal('RAW subject', subject, session.detectMask('subject').raster)
          const expected = legacy.renderGL(pipe, photo.img, p, w, h, { scale: 1 })
          await restore(canvas)
          equal('restored RAW subject', subject, session.detectMask('subject').raster)
          if (!session.rawActive) throw new Error('Mask analysis did not restore the sensor source')
          equal('restored sensor upload', expected, session.renderGL(w, h))
          if (!session.rawActive) throw new Error('Restoration substituted the bitmap')
          renders++
          pixels += w * h
        }
      } finally {
        session.dispose()
        legacy.freePipe(pipe)
        legacy.freePhoto(photo)
      }
    } finally {
      ref.bmp.close()
      dec.bitmap.close()
    }
  }
  return { sizes, fallback, renders, pixels }
}
