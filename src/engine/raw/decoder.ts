import { exifFromRaw } from '../exif'
import { fitRawCurve, type RawFit } from './curve'
import { loadRawModule, type FlashRawModule, type RawHandle, type RawRgba8Frame } from './flashraw'
import { embeddedJpegs, previewFromBytes, tiffOrientation } from './preview'
import type { DevelopedRaw, RawSource } from './source'

const DEFAULT_MAX_TEX = 4096
const DECODER_UNAVAILABLE = 'RAW decoder unavailable.'

type DevelopOptions = { long?: number; maxTex: number; eightBit?: boolean }

type WorkerResult<T> = { available: true; value: T } | { available: false }

// Shared single-worker lifecycle for the viewer and the opt-in developer.
// The pool is always one single-threaded SIMD worker with JPEG XL disabled and is
// terminated after every file so its WASM high-water allocation is reclaimed.
// Opening with `transfer: true` moves `bytes.buffer` to the worker and detaches it.
async function withRawWorker<T>(
  module: Promise<FlashRawModule | null>,
  bytes: Uint8Array<ArrayBuffer>,
  signal: AbortSignal,
  work: (raw: RawHandle) => Promise<T>,
): Promise<WorkerResult<T>> {
  signal.throwIfAborted()
  const decoder = await module
  signal.throwIfAborted()
  if (!decoder) return { available: false }
  const pool = decoder.createWorkerPool({ size: 1, init: { threads: false, jpegxl: 'never' } })
  const stop = () => pool.terminate()
  signal.addEventListener('abort', stop, { once: true })
  try {
    // Transferring a subarray's backing buffer would detach unrelated bytes.
    const input = bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : new Uint8Array(bytes).buffer
    const raw = await pool.open(input, { transfer: true, signal })
    try {
      if (raw.frameInfo.compression === 'jpeg-xl') throw new Error('JPEG XL')
      return { available: true, value: await work(raw) }
    } finally {
      await raw.close().catch(() => {}) // An aborted worker may already be gone.
    }
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}

function frameBitmap(frame: RawRgba8Frame) {
  const data = new Uint8ClampedArray(frame.data.buffer, frame.data.byteOffset, frame.width * frame.height * 4)
  return createImageBitmap(new ImageData(data, frame.width, frame.height))
}

function rawErrorReason(error: unknown) {
  return /jpeg[ -]?xl/i.test(String(error))
    ? 'JPEG XL compressed RAW is not supported.'
    : 'Could not develop this RAW photo.'
}

// The input buffer is transferred to the worker, so keep independent copies of only
// the candidate embedded previews (Blob copies the slices) before that happens.
function capturePreviewBlobs(bytes: Uint8Array<ArrayBuffer>) {
  return embeddedJpegs(bytes).slice(0, 3).map(({ start, end }) =>
    new Blob([bytes.subarray(start, end)], { type: 'image/jpeg' }))
}

// Legacy orientBitmap: rotate or mirror by an EXIF orientation code. Used only for
// the embedded-preview fallback because FlashRaw's rgba8 frames are already oriented.
async function orientBitmap(bitmap: ImageBitmap, orientation: number): Promise<ImageBitmap> {
  if (!orientation || orientation === 1) return bitmap
  const transforms: Record<number, [number, number, number, number, number, number]> = {
    2: [-1, 0, 0, 1, bitmap.width, 0],
    3: [-1, 0, 0, -1, bitmap.width, bitmap.height],
    4: [1, 0, 0, -1, 0, bitmap.height],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, bitmap.height, 0],
    7: [0, -1, -1, 0, bitmap.height, bitmap.width],
    8: [0, -1, 1, 0, 0, bitmap.width],
  }
  const transform = transforms[orientation]
  if (!transform || typeof document === 'undefined') return bitmap
  const swapped = orientation >= 5
  const canvas = document.createElement('canvas')
  canvas.width = swapped ? bitmap.height : bitmap.width
  canvas.height = swapped ? bitmap.width : bitmap.height
  const context = canvas.getContext('2d')
  if (!context) return bitmap
  context.setTransform(...transform)
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return createImageBitmap(canvas)
}

async function embeddedPreview(
  blobs: Blob[],
  orientation: number,
  signal: AbortSignal,
): Promise<DevelopedRaw | null> {
  for (const blob of blobs) {
    signal.throwIfAborted()
    let bitmap: ImageBitmap | null = null
    try {
      bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
      bitmap = await orientBitmap(bitmap, orientation)
      signal.throwIfAborted()
      return {
        bitmap,
        hdr: null,
        origW: bitmap.width,
        origH: bitmap.height,
        preview: true,
        fit: null,
      }
    } catch {
      if (bitmap) {
        try { bitmap.close() } catch {}
      }
      if (signal.aborted) signal.throwIfAborted()
    }
  }
  return null
}

async function developWithHandle(
  raw: RawHandle,
  signal: AbortSignal,
  options: DevelopOptions,
): Promise<DevelopedRaw> {
  const { width, height } = raw.metadata
  const big = Math.max(width || 0, height || 0)
  // Legacy sizing: bin 2x2 when the sensor is about twice the requested long side
  // (with the legacy 0.7 tolerance) or larger than the GPU texture limit.
  const half = (!!options.long && big / 2 >= options.long * 0.7) || big > (options.maxTex || DEFAULT_MAX_TEX)
  let hdr: RawSource | null = null
  let fit: RawFit | null = null
  const display = (demosaic: 'half-size' | 'auto') => raw.decode({
    output: 'rgba8', demosaic, highlights: 'blend', previewFallback: true, signal,
  })
  // Always fit against a half-size display reference. A rejected full-size
  // sensor frame needs a fresh full-size display decode, not an upscaled proxy.
  let frame = await display(half || !options.eightBit ? 'half-size' : 'auto')
  if (!options.eightBit && frame.source !== 'preview') {
    const linear = await raw.decode({
      output: 'linear-rgb', sampleType: 'f16', demosaic: half ? 'half-size' : 'auto',
      highlights: 'reconstruct', signal,
    }).catch(() => null)
    signal.throwIfAborted()
    if (linear && linear.source !== 'preview' && linear.data instanceof Uint16Array &&
        linear.data.length === linear.width * linear.height * 3 && (linear.channels ?? 3) === 3) {
      const orient = linear.orientation || 1
      fit = fitRawCurve(frame, linear, orient)
      if (fit?.ok) hdr = {
        data: linear.data, w: linear.width, h: linear.height, orient, curve: fit.curve, range: fit.range,
      }
    }
    if (!hdr && !half) frame = await display('auto')
  }
  const bitmap = await frameBitmap(frame)
  // Sharpening scales with the original sensor size, not the binned frame.
  const swap = (raw.metadata.orientation || hdr?.orient || 1) >= 5
  const origW = (swap ? height : width) || bitmap.width
  const origH = (swap ? width : height) || bitmap.height
  return { bitmap, hdr, origW, origH, preview: frame.source === 'preview', fit,
    exif: exifFromRaw(raw.metadata) ?? undefined }
}

/**
 * Opt-in dual-pass RAW developer. Ports legacy `decodeRaw` (index.html:4110-4138):
 * decodes the oriented 8-bit reference plus the scene-linear f16 frame, fits the
 * per-file base curve, and returns the float source only when the fit passes the
 * quality gate. Otherwise (or if the float decode errors, or `eightBit` is set)
 * it falls back to the RGBA8 path. If the decoder or RAW decode fails, it falls
 * back to the camera's embedded JPEG preview when one exists.
 *
 * Ownership: `bytes` is consumed. When the worker runs, its ArrayBuffer is
 * transferred to the worker and detached, so callers must pass a copy if they
 * still need the original bytes. The returned bitmap and `hdr.data` belong to
 * the caller (close the bitmap with `bitmap.close()` when done).
 */
export async function developRaw(
  bytes: Uint8Array<ArrayBuffer>,
  signal: AbortSignal,
  options: DevelopOptions,
): Promise<DevelopedRaw> {
  signal.throwIfAborted()
  const module = loadRawModule()
  // Capture fallback preview bytes and TIFF orientation before the buffer is transferred.
  const previews = capturePreviewBlobs(bytes)
  const orientation = tiffOrientation(bytes)
  let result: WorkerResult<DevelopedRaw>
  try {
    result = await withRawWorker(module, bytes, signal, raw => developWithHandle(raw, signal, options))
  } catch (error) {
    signal.throwIfAborted()
    const fallback = await embeddedPreview(previews, orientation, signal)
    if (fallback) return fallback
    throw new Error(rawErrorReason(error))
  }
  if (!result.available) {
    const fallback = await embeddedPreview(previews, orientation, signal)
    if (fallback) return fallback
    throw new Error(DECODER_UNAVAILABLE)
  }
  if (signal.aborted) {
    result.value.bitmap.close()
    signal.throwIfAborted()
  }
  return result.value
}

/**
 * Viewer fast path: draws the embedded camera preview while the single-worker
 * RGBA8 decode runs, then draws the developed 8-bit frame. `bytes` is consumed
 * (its buffer is transferred to the worker once decoding starts).
 */
export async function decodeRaw(
  bytes: Uint8Array<ArrayBuffer>,
  signal: AbortSignal,
  draw: (bitmap: ImageBitmap, orientation?: number) => void,
) {
  const module = loadRawModule()
  const preview = await previewFromBytes(bytes)
  if (preview) draw(preview, tiffOrientation(bytes))
  let result: WorkerResult<string>
  try {
    result = await withRawWorker(module, bytes, signal, async raw => {
      const { width, height } = raw.metadata
      // The viewer remains on its single-pass RGBA8 path.
      const frame = await raw.decode({
        output: 'rgba8', highlights: 'blend', previewFallback: true, signal,
        demosaic: Math.max(width, height) > 4096 ? 'half-size' : 'auto',
      })
      draw(await frameBitmap(frame))
      return frame.source === 'preview' ? 'Camera preview only' : 'RAW'
    })
  } catch (error) {
    signal.throwIfAborted()
    const reason = rawErrorReason(error)
    if (preview) return `Camera preview only. ${reason}`
    throw new Error(reason)
  }
  if (!result.available) {
    if (preview) return 'Camera preview only. RAW decoder unavailable.'
    throw new Error(DECODER_UNAVAILABLE)
  }
  return result.value
}
