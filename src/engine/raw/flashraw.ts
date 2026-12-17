import type { RawExifMeta } from '../exif'

export interface RawRgba8Frame {
  width: number
  height: number
  data: Uint8Array<ArrayBuffer>
  source: string
}

export interface RawLinearFrame {
  width: number
  height: number
  data: Uint16Array<ArrayBuffer>
  channels?: number
  orientation?: number
  source: string
}

interface DecodeOptions {
  demosaic: 'half-size' | 'auto'
  signal: AbortSignal
}

export interface RawHandle {
  metadata: RawExifMeta & { width: number; height: number; orientation?: number }
  frameInfo: { compression?: string }
  decode(options: DecodeOptions & { output: 'rgba8'; highlights: 'blend'; previewFallback: true }): Promise<RawRgba8Frame>
  decode(options: DecodeOptions & { output: 'linear-rgb'; sampleType: 'f16'; highlights: 'reconstruct' }): Promise<RawLinearFrame>
  close(): Promise<void>
}

// Load the bundled worker at runtime so Vite never resolves optional FlashRaw codecs.
export function loadRawModule(): Promise<FlashRawModule | null> {
  const url = new URL('lib/flashraw/worker.browser.js', document.baseURI).href
  return import(/* @vite-ignore */ url).catch(() => null)
}

export interface FlashRawModule {
  createWorkerPool(options: {
    size: number
    init: { threads: boolean; jpegxl: 'never' }
  }): {
    open(bytes: ArrayBuffer, options: { transfer: boolean; signal: AbortSignal }): Promise<RawHandle>
    terminate(): void
  }
}
