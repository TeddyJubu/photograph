interface RawHandle {
  metadata: { width: number; height: number }
  frameInfo: { compression?: string }
  decode(options: {
    output: 'rgba8'
    demosaic: 'half-size' | 'auto'
    highlights: 'blend'
    previewFallback: boolean
    signal: AbortSignal
  }): Promise<{ width: number; height: number; data: Uint8Array<ArrayBuffer>; source: string }>
  close(): Promise<void>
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
