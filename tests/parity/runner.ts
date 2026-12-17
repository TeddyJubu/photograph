import { EngineSession, type Source } from '../../src/engine/gl/engine'
import { lookIds } from '../../src/engine/model/looks'
import type { Recipe } from '../../src/engine/model/recipe'

type Frames = { before: HTMLCanvasElement, after: HTMLCanvasElement }
declare const legacy: {
  newP(): Recipe
  S: { cur: Source }
  LOOKS: { id: string }[]
  cpuRender(img: Source, p: Recipe, w: number, h: number, full: boolean): Frames
}

function seeded(render: () => Frames) {
  // Grain consumes three samples per pixel. Reset the same stream for each side.
  const random = Math.random
  let seed = 7
  Math.random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 2 ** 32)
  try {
    return render()
  } finally {
    Math.random = random
  }
}

function pixels(canvas: HTMLCanvasElement) {
  return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
}

function colorRamp(w: number, h: number) {
  const bitmap = document.createElement('canvas')
  bitmap.width = w
  bitmap.height = h
  const context = bitmap.getContext('2d')!
  const ramp = context.createImageData(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    ramp.data.set([255 * x / (w - 1), 255 * y / (h - 1), y < h / 2 ? 255 : 0, 255], (y * w + x) * 4)
  }
  context.putImageData(ramp, 0, 0)
  return { bitmap, w, h }
}

export async function compare(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  const bitmap = document.createElement('canvas')
  const w = 96, h = 64
  bitmap.width = w
  bitmap.height = h
  bitmap.getContext('2d')!.drawImage(image, 0, 0, w, h)
  const original = pixels(bitmap)
  const photo = { bitmap, w, h }
  const differences: { name: string, rmse: number, max: number, firstByte: number }[] = []
  let renders = 0, count = 0

  function check(name: string, session: EngineSession, edit: (p: Recipe) => void,
    width: number = w, height: number = h, full = false) {
    const p = legacy.newP()
    edit(p)
    edit(session.recipe)
    legacy.S.cur = session.source
    const expected = seeded(() => legacy.cpuRender(legacy.S.cur, p, width, height, full))
    const actual = seeded(() => session.render2D(width, height, full))
    for (const frame of ['before', 'after'] as const) {
      const canvas = actual[frame]
      if (canvas.width !== width || canvas.height !== height) throw new Error(`${name}: wrong ${frame} dimensions`)
      const a = pixels(expected[frame]), b = pixels(canvas)
      let sum = 0, max = 0, firstByte = -1
      for (let i = 0; i < a.length; i++) {
        const delta = Math.abs(a[i] - b[i])
        if (delta && firstByte < 0) firstByte = i
        max = Math.max(max, delta)
        sum += delta * delta
      }
      if (max) differences.push({ name: `${name}/${frame}`, rmse: Math.sqrt(sum / a.length), max, firstByte })
      count += width * height
    }
    renders++
    return actual
  }

  const referenceLooks = legacy.LOOKS.map(l => l.id)
  for (const look of referenceLooks) {
    check(look, new EngineSession(photo), p => Object.assign(p, { look, lookAmt: 85, lookMood: -30 }))
  }
  check('curves and light', new EngineSession(photo), p => {
    Object.assign(p, {
      exposure: 0.55, contrast: -12, shadows: 38, highlights: -65, blacks: 12, whites: -18,
      temp: 28, tint: -8, saturation: 18, vibrance: 40, vignette: 30, vigMid: 35, vigFeather: 60,
      pcSh: -24, pcDa: 34, pcLi: -27, pcHi: 9, pcS1: 18, pcS2: 55, pcS3: 82,
    })
    p.curve.rgb = [[0, 0.08], [0.4, 0.35], [0.6, 0.75], [1, 1]]
    p.curve.r = [[0, 0], [0.7, 0.8], [1, 0.95]]
    p.curve.g = [[0, 0.02], [1, 0.99]]
    p.curve.b = [[0, 0.1], [0.5, 0.42], [1, 1]]
  })
  check('crop and rotate', new EngineSession(photo), p => {
    p.geo = { crop: [0.125, 0.25, 0.75, 0.5], rot: 1, angle: 7, flipH: true, flipV: false }
  }, 48, 48)
  check('full ignores crop', new EngineSession(photo), p => {
    p.geo = { crop: [0.1, 0.2, 0.4, 0.5], rot: 3, angle: 0, flipH: false, flipV: true }
  }, h, w, true)

  const dark = new EngineSession({ ...photo, stats: { p50: 0.05 } })
  const light = new EngineSession({ ...photo, stats: { p50: 0.4 } })
  const faded = (p: Recipe) => { p.look = 'paper' }
  check('dark', dark, faded)
  check('light', light, faded)
  check('dark cache hit', dark, faded)
  if (!pixels(bitmap).every((value, i) => value === original[i])) throw new Error('Source pixels changed')

  const ramp = new EngineSession(colorRamp(w, h))
  const neutral = check('ramp', ramp, () => {})
  const flipped = check('ramp flip', ramp, p => { p.geo.flipV = true })
  for (const frame of ['before', 'after'] as const) {
    const topBlue = pixels(neutral[frame])[2]
    const flippedBlue = pixels(flipped[frame])[2]
    if (topBlue !== 255 || flippedBlue !== 0) throw new Error(`${frame}: expected row zero at top`)
  }
  return { looks: lookIds, referenceLooks, differences, renders, pixels: count }
}
