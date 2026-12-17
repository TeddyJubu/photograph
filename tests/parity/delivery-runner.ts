import { readExif } from '../../src/engine/exif'
import { composePair, coverInto, renderExport } from '../../src/engine/export'
import { newRecipe } from '../../src/engine/model/recipe'
import { exportReplay } from '../../src/engine/replay'

type Canvas = HTMLCanvasElement
declare const legacy: {
  composePair(after: Canvas, before: Canvas, layout: string, mark: boolean): Canvas
  coverInto(canvas: Canvas, width: number, height: number, fill?: string): Canvas
}

function source() {
  const bitmap = document.createElement('canvas')
  bitmap.width = 192
  bitmap.height = 128
  const x = bitmap.getContext('2d')!
  const gradient = x.createLinearGradient(0, 0, 192, 80)
  gradient.addColorStop(0, '#123')
  gradient.addColorStop(1, '#fb6')
  x.fillStyle = gradient
  x.fillRect(0, 0, 192, 128)
  return { bitmap, w: 192, h: 128, exif: { make: 'Fixture', taken: '2020:02:03 12:00:00' } }
}

function compare(a: Canvas, b: Canvas) {
  const pixels = (c: Canvas) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
  const expected = pixels(a), actual = pixels(b)
  const first = actual.findIndex((v, i) => v !== expected[i])
  if (a.width !== b.width || a.height !== b.height || first >= 0) throw new Error(`Layout mismatch at ${first}`)
}

export async function checkDelivery() {
  const img = source(), p = newRecipe()
  const before = source().bitmap
  before.getContext('2d')!.clearRect(10, 10, 60, 80)
  for (const layout of ['pair', 'split'] as const) {
    compare(legacy.composePair(img.bitmap, before, layout, false), composePair(img.bitmap, before, layout))
  }
  for (const fill of ['blur', '#ac6040', undefined] as const) {
    compare(legacy.coverInto(img.bitmap, 130, 190, fill), coverInto(img.bitmap, 130, 190, fill))
  }
  p.exposure = 0.5
  p.frame.style = 'instant'
  const pending = renderExport(img, p, { fmt: 'jpg' })
  p.frame.style = 'none'
  const jpeg = await pending
  const metadata = readExif(await jpeg.blob.arrayBuffer())
  if (metadata.make !== 'Fixture' || jpeg.w !== 205 || jpeg.h !== 157) throw new Error('Lost metadata or frame snapshot')
  const clean = await renderExport(img, p, { fmt: 'jpg', exif: false })
  if (readExif(await clean.blob.arrayBuffer()).make) throw new Error('Metadata persisted after stripping')
  for (const maxBytes of [1_000_000, 128]) {
    const limited = await renderExport(img, p, { fmt: 'jpg', maxBytes })
    const check = await createImageBitmap(limited.blob)
    if (check.width !== limited.w || check.height !== limited.h || (maxBytes === 128) !== (limited.w < img.w)) {
      throw new Error('Incorrect dimensions for a byte-limited JPEG')
    }
    check.close()
  }
  const png = await renderExport(img, p, { fmt: 'png', target: 'post' })
  const decoded = await createImageBitmap(png.blob)
  if (decoded.width !== 1080 || decoded.height !== 1350 || png.blob.type !== 'image/png') throw new Error('Bad post')
  decoded.close()
  return true
}

export async function checkReplay() {
  const p = newRecipe()
  p.exposure = 1
  const blob = await exportReplay(source(), [{ label: 'Open', P: newRecipe() }, { label: 'Light', P: p }])
  const video = document.createElement('video')
  video.src = URL.createObjectURL(blob)
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve()
      video.onerror = () => reject(new Error('Unreadable replay'))
    })
    return { type: blob.type, width: video.videoWidth, height: video.videoHeight }
  } finally {
    URL.revokeObjectURL(video.src)
  }
}
