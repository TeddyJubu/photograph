import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { decodeRaw, developRaw } from './decoder'
import { loadRawModule, type RawHandle } from './flashraw'

vi.mock('./flashraw', () => ({ loadRawModule: vi.fn() }))

function worker() {
  const decode = vi.fn()
  const close = vi.fn(async () => {})
  const terminate = vi.fn()
  const raw: RawHandle = {
    metadata: { width: 128, height: 96, orientation: 6 },
    frameInfo: {}, decode, close,
  }
  const open = vi.fn(async (input: ArrayBuffer) => {
    structuredClone(input, { transfer: [input] })
    return raw
  })
  const createWorkerPool = vi.fn(() => ({ open, terminate }))
  vi.mocked(loadRawModule).mockResolvedValue({ createWorkerPool })
  return { raw, decode, close, terminate, open, createWorkerPool }
}

function display(width = 48, height = 64, source = 'raw') {
  return { data: new Uint8Array(width * height * 4), width, height, source }
}

const signal = new AbortController().signal
const options = { maxTex: 4096 }
const jpeg = () => Uint8Array.of(
  255, 216, 255, 192, 0, 7, 8, 0, 240, 1, 64, 255, 218, 0, 2, 0, 255, 217,
)

beforeEach(() => {
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  })
  vi.stubGlobal('createImageBitmap', vi.fn(async (input: ImageData | Blob) => ({
    width: input instanceof Blob ? 320 : input.width,
    height: input instanceof Blob ? 240 : input.height,
    close: vi.fn(),
  })))
})

afterEach(() => vi.unstubAllGlobals())

test.each(['unsupported', 'flat'])('re-decodes a full bitmap for %s linear data', async reason => {
  const { decode, close, terminate } = worker()
  decode.mockResolvedValueOnce(display())
  if (reason === 'unsupported') decode.mockRejectedValueOnce(new Error('Unsupported output'))
  else decode.mockResolvedValueOnce({ width: 128, height: 96, data: new Uint16Array(128 * 96 * 3) })
  decode.mockResolvedValueOnce(display(96, 128))
  const result = await developRaw(new Uint8Array(4), signal, options)
  expect(result).toMatchObject({ hdr: null, preview: false, bitmap: { width: 96, height: 128 } })
  expect(decode.mock.calls.map(([o]) => [o.output, o.demosaic])).toEqual([
    ['rgba8', 'half-size'], ['linear-rgb', 'auto'], ['rgba8', 'auto'],
  ])
  expect(close).toHaveBeenCalledOnce()
  expect(terminate).toHaveBeenCalledOnce()
})

test('keeps the original oriented dimensions when the GPU requires binning', async () => {
  const { decode } = worker()
  decode.mockResolvedValueOnce(display()).mockRejectedValueOnce(new Error('No linear data'))
  const result = await developRaw(new Uint8Array(4), signal, { maxTex: 100 })
  expect(result).toMatchObject({ hdr: null, origW: 96, origH: 128, bitmap: { width: 48, height: 64 } })
  expect(decode.mock.calls.map(([o]) => o.demosaic)).toEqual(['half-size', 'half-size'])
})

test('a preview frame skips linear development and transferring a subarray preserves its parent', async () => {
  const { decode, open } = worker()
  decode.mockResolvedValueOnce(display(48, 64, 'preview'))
  const bytes = Uint8Array.of(1, 2, 3, 4)
  const result = await developRaw(bytes.subarray(1, 3), signal, options)
  expect(result).toMatchObject({ hdr: null, preview: true, fit: null })
  expect(decode).toHaveBeenCalledOnce()
  expect(open).toHaveBeenCalledOnce()
  expect([...bytes]).toEqual([1, 2, 3, 4])
})

test('JPEG XL uses an embedded preview captured before transfer or reports the unsupported codec', async () => {
  const { raw, decode } = worker()
  raw.frameInfo.compression = 'jpeg-xl'
  const input = jpeg()
  expect(await developRaw(input, signal, options)).toMatchObject({ preview: true, bitmap: { width: 320 } })
  expect(input.byteLength).toBe(0)
  await expect(developRaw(new Uint8Array(4), signal, options)).rejects.toThrow('JPEG XL')
  expect(decode).not.toHaveBeenCalled()
})

test('a missing worker still allows embedded previews', async () => {
  vi.mocked(loadRawModule).mockResolvedValue(null)
  expect(await developRaw(jpeg(), signal, options)).toMatchObject({ preview: true, hdr: null })
  await expect(developRaw(new Uint8Array(4), signal, options)).rejects.toThrow('decoder unavailable')
})

test('aborting the linear pass does not launch another decode or return a preview', async () => {
  const { decode, terminate, close } = worker()
  const controller = new AbortController()
  decode.mockResolvedValueOnce(display()).mockImplementationOnce(async () => {
    controller.abort()
    throw new Error('worker stopped')
  })
  await expect(developRaw(jpeg(), controller.signal, options)).rejects.toMatchObject({ name: 'AbortError' })
  expect(decode).toHaveBeenCalledTimes(2)
  expect(createImageBitmap).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
  expect(terminate).toHaveBeenCalled()
})

test('the viewer still draws its preview before a single display decode', async () => {
  const { decode, createWorkerPool } = worker()
  decode.mockResolvedValueOnce(display(96, 128))
  const widths: number[] = []
  expect(await decodeRaw(jpeg(), signal, bitmap => widths.push(bitmap.width))).toBe('RAW')
  expect(widths).toEqual([320, 96])
  expect(createWorkerPool).toHaveBeenCalledWith({ size: 1, init: { threads: false, jpegxl: 'never' } })
  expect(decode).toHaveBeenCalledOnce()
  expect(decode).toHaveBeenCalledWith(expect.objectContaining({ output: 'rgba8' }))
})
