import type { FlashRawModule } from './flashraw'
import { previewFromBytes, tiffOrientation } from './preview'

export async function decodeRaw(
  bytes: Uint8Array<ArrayBuffer>,
  signal: AbortSignal,
  draw: (bitmap: ImageBitmap, orientation?: number) => void,
) {
  const url = new URL('lib/flashraw/worker.browser.js', document.baseURI).href
  const module: Promise<FlashRawModule | null> = import(/* @vite-ignore */ url).catch(() => null)
  const preview = await previewFromBytes(bytes)
  if (preview) draw(preview, tiffOrientation(bytes))
  const decoder = await module
  signal.throwIfAborted()
  if (!decoder) {
    if (preview) return 'Camera preview only. RAW decoder unavailable.'
    throw new Error('RAW decoder unavailable.')
  }
  const pool = decoder.createWorkerPool({ size: 1, init: { threads: false, jpegxl: 'never' } })
  const stop = () => pool.terminate()
  signal.addEventListener('abort', stop, { once: true })
  try {
    const raw = await pool.open(bytes.buffer, { transfer: true, signal })
    try {
      if (raw.frameInfo.compression === 'jpeg-xl') throw new Error('JPEG XL')
      const { width, height } = raw.metadata
      // Use the legacy display path until the linear-light renderer is ported.
      const frame = await raw.decode({
        output: 'rgba8', highlights: 'blend', previewFallback: true, signal,
        demosaic: Math.max(width, height) > 4096 ? 'half-size' : 'auto',
      })
      const data = new Uint8ClampedArray(frame.data.buffer, frame.data.byteOffset, frame.width * frame.height * 4)
      draw(await createImageBitmap(new ImageData(data, frame.width, frame.height)))
      return frame.source === 'preview' ? 'Camera preview only' : 'RAW'
    } finally {
      await raw.close()
    }
  } catch (error) {
    const reason = /jpeg[ -]?xl/i.test(String(error))
      ? 'JPEG XL compressed RAW is not supported.'
      : 'Could not develop this RAW photo.'
    if (preview) return `Camera preview only. ${reason}`
    throw new Error(reason)
  } finally {
    signal.removeEventListener('abort', stop)
    // Discard the worker's WASM high-water allocation between large files.
    stop()
  }
}
