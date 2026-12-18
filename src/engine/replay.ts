// Local history replay generator, ported from legacy index.html:7936-7975.
// One EngineSession owns every frame; no app UI or global editor state is touched.
import { EngineSession, type Source } from './gl/engine'
import { outSize } from './math/geometry'
import type { HistoryStep } from './model/history'
import { newRecipe, type Geometry, type MaskAdj, type Recipe, type Spot } from './model/recipe'

export type ReplayStep = HistoryStep
export type ReplayOptions = {
  signal?: AbortSignal
  onProgress?: (fraction: number) => void
}

const APP_NAME = 'Photograph'
const REPLAY_MAX_EDGE = 960
const REPLAY_FPS = 30
const REPLAY_BITRATE = 5e6
export const MAX_REPLAY_BYTES = 128 * 1024 * 1024

// Plan §2.5: WKWebView MediaRecorder needs MP4 (H.264); fall back to WebM.
export const REPLAY_MIME_CANDIDATES = [
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm',
] as const

export type ReplayFormat = { mime: string; extension: 'mp4' | 'webm' }

export function selectReplayMime(isTypeSupported: (type: string) => boolean): ReplayFormat | null {
  for (const mime of REPLAY_MIME_CANDIDATES) {
    let ok = false
    try { ok = isTypeSupported(mime) === true } catch { ok = false }
    if (ok) return { mime, extension: mime.startsWith('video/mp4') ? 'mp4' : 'webm' }
  }
  return null
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

// Legacy cloneP: deep-copy the recipe, keeping mask rasters by reference so
// history snapshots do not multiply 768² mask buffers.
export function cloneRecipe(p: Recipe): Recipe {
  const rasters = p.masks.map(m => m.raster)
  const bases = p.masks.map(m => m.base)
  const c = JSON.parse(JSON.stringify(p, (key, value) => key === 'raster' || key === 'base' ? undefined : value)) as Recipe
  c.masks.forEach((m, i) => {
    if (rasters[i]) m.raster = rasters[i]
    if (bases[i]) m.base = bases[i]
  })
  return c
}

// Legacy rawOf: a fresh neutral recipe that keeps only geometry and heal spots.
export function rawOf(p: Recipe): Recipe {
  const r = newRecipe()
  r.geo = cloneJson(p.geo)
  r.spots = cloneJson(p.spots || [])
  return r
}

// Legacy lerpP: interpolate numeric develop sliders, HSL bands, grade
// saturation/luminance and per-mask adjustments; everything else comes from b.
export function lerpP(a: Recipe, b: Recipe, t: number): Recipe {
  const p = cloneRecipe(b)
  for (const k of NUMERIC_KEYS) p[k] = lerp(a[k], b[k], t)
  if (a.look !== b.look) p.lookAmt = b.lookAmt * t
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 3; j++) p.hsl[i][j] = lerp(a.hsl[i][j], b.hsl[i][j], t)
  }
  for (const z of ['sh', 'mid', 'hi'] as const) {
    p.grade[z][1] = lerp(a.grade[z][1], b.grade[z][1], t)
    p.grade[z][2] = lerp(a.grade[z][2], b.grade[z][2], t)
  }
  p.masks.forEach((m, i) => {
    const o = m.id == null ? a.masks[i] : a.masks.find(x => x.id === m.id)
    for (const k in m.adj) {
      const key = k as keyof MaskAdj
      m.adj[key] = lerp(o ? (o.adj[key] || 0) : 0, m.adj[key], t)
    }
  })
  return p
}

type NumericRecipeKey = {
  [K in keyof Recipe]: Recipe[K] extends number ? K : never
}[keyof Recipe]

const TEMPLATE = newRecipe()
const NUMERIC_KEYS = (Object.keys(TEMPLATE) as (keyof Recipe)[])
  .filter((k): k is NumericRecipeKey => typeof TEMPLATE[k] === 'number')

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

// Legacy exportReplay thins long histories: keep first, last and even indices.
export function replaySteps(steps: readonly ReplayStep[]): ReplayStep[] {
  let out = steps.slice()
  while (out.length > 12) {
    const n = out.length
    out = out.filter((_, i) => i === 0 || i === n - 1 || i % 2 === 0)
  }
  return out
}

// Legacy exportReplay dimensions: fit within 960 px, then round each side to even.
export function replayDims(source: Pick<Source, 'w' | 'h'>, geo: Geometry): { w: number; h: number; scale: number } {
  const [ow, oh] = outSize(source, geo)
  const scale = Math.min(1, REPLAY_MAX_EDGE / Math.max(ow, oh))
  return {
    w: Math.max(2, Math.round(ow * scale / 2) * 2),
    h: Math.max(2, Math.round(oh * scale / 2) * 2),
    scale,
  }
}

// Legacy fix(): each history step is shown with the final geometry and spots.
export function fixReplayRecipe(p: Recipe, geo: Geometry, spots: readonly Spot[]): Recipe {
  const q = cloneRecipe(p)
  q.geo = cloneJson(geo)
  q.spots = cloneJson([...spots])
  return q
}

function abortError(): Error {
  const err = new Error('The operation was aborted.')
  err.name = 'AbortError'
  return err
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason !== undefined ? signal.reason : abortError()
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortReason(signal)
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortReason(signal))
  return new Promise((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(abortReason(signal))
    }
    timer = setTimeout(() => {
      if (settled) return
      settled = true
      cleanup()
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) onAbort()
  })
}

function waitForStop(stopped: Promise<void>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortReason(signal))
  return new Promise((resolve, reject) => {
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      reject(abortReason(signal))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    stopped.then(() => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, error => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      reject(error)
    })
    if (signal.aborted) onAbort()
  })
}

function drawLabel(x: CanvasRenderingContext2D, w: number, h: number, label: string): void {
  const fs = Math.max(11, Math.round(Math.min(w, h) * 0.026))
  x.save()
  x.font = '500 ' + fs + 'px Inter, system-ui, sans-serif'
  x.textBaseline = 'alphabetic'
  const tw = typeof x.measureText === 'function' ? x.measureText(label).width : 0
  x.fillStyle = 'rgba(0,0,0,.55)'
  x.fillRect(fs * 0.8, h - fs * 2.7, tw + fs * 1.2, fs * 1.9)
  x.fillStyle = '#fff'
  x.fillText(label, fs * 1.4, h - fs * 1.4)
  x.restore()
}

function isWebGLUnavailable(error: unknown): boolean {
  return /WebGL2 is not available/i.test(error instanceof Error ? error.message : String(error))
}

export async function exportReplay(
  source: Source,
  steps: readonly ReplayStep[],
  options: ReplayOptions = {},
): Promise<Blob> {
  const external = options.signal
  throwIfAborted(external)
  if (steps.length < 2) throw new Error('Make an edit first: the replay plays your History.')

  const prepared = replaySteps(steps).map(step => ({ label: step.label, P: cloneRecipe(step.P) }))
  const finalP = prepared[prepared.length - 1].P
  const geo = cloneJson(finalP.geo)
  const spots = cloneJson(finalP.spots || [])
  const raw = rawOf(finalP)

  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    throw new Error('This browser cannot record the replay: MediaRecorder is unavailable.')
  }
  const format = selectReplayMime(type => MediaRecorder.isTypeSupported(type))
  if (!format) throw new Error('This browser cannot record the replay: no supported video format (MP4 or WebM).')
  if (typeof document === 'undefined') throw new Error('This browser cannot record the replay: canvas is unavailable.')

  const { w, h, scale } = replayDims(source, finalP.geo)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const x = canvas.getContext('2d', { alpha: false })
  if (!x) throw new Error('2D canvas context unavailable')
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('This browser cannot record the replay: canvas capture is unavailable.')
  }

  const controller = new AbortController()
  const signal = controller.signal
  const abortWith = (reason: unknown) => {
    if (!signal.aborted) controller.abort(reason)
  }
  const onExternalAbort = () => {
    abortWith(external?.reason !== undefined ? external.reason : abortError())
  }
  if (external) {
    external.addEventListener('abort', onExternalAbort, { once: true })
    if (external.aborted) onExternalAbort()
  }

  let session: EngineSession | undefined
  let stream: MediaStream | undefined
  let recorder: MediaRecorder | undefined
  const chunks: Blob[] = []
  let totalBytes = 0

  try {
    throwIfAborted(signal)
    session = new EngineSession(source)
    throwIfAborted(signal)

    stream = canvas.captureStream(REPLAY_FPS)
    throwIfAborted(signal)

    let stopSignal: () => void = () => {}
    const stopped = new Promise<void>(resolve => { stopSignal = resolve })
    recorder = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: REPLAY_BITRATE })
    recorder.ondataavailable = event => {
      const data = event.data
      if (!data || !data.size) return
      totalBytes += data.size
      if (totalBytes > MAX_REPLAY_BYTES) {
        abortWith(new Error('The replay recording exceeded the maximum size.'))
        return
      }
      chunks.push(data)
    }
    recorder.onerror = event => {
      const error = (event as Event & { error?: unknown }).error
      abortWith(error instanceof Error ? error : new Error('The replay recorder failed.'))
    }
    recorder.onstop = () => { stopSignal() }

    let useGL = true
    const paint = (recipe: Recipe, label: string) => {
      throwIfAborted(signal)
      Object.assign(session!.recipe, recipe)
      let pixels: Uint8Array | undefined
      if (useGL) {
        try {
          pixels = session!.renderGL(w, h, { scale, sel: -1, outSharp: 0, seed: 0 })
        } catch (error) {
          if (!isWebGLUnavailable(error)) throw error
          useGL = false
        }
      }
      if (pixels) {
        for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
        const data = new Uint8ClampedArray(pixels.buffer as ArrayBuffer, pixels.byteOffset, pixels.byteLength)
        x.putImageData(new ImageData(data, w, h), 0, 0)
      } else {
        const after = session!.render2D(w, h, false).after
        x.drawImage(after, 0, 0)
      }
      drawLabel(x, w, h, label)
    }

    const hold = async (recipe: Recipe, label: string, ms: number) => {
      const t0 = performance.now()
      do {
        throwIfAborted(signal)
        paint(recipe, label)
        await wait(80, signal)
        throwIfAborted(signal)
      } while (performance.now() - t0 < ms)
    }

    paint(raw, 'As shot')
    throwIfAborted(signal)
    recorder.start(1000)
    throwIfAborted(signal)
    await hold(raw, 'As shot', 800)

    let prev = raw
    for (let i = 0; i < prepared.length; i++) {
      throwIfAborted(signal)
      const step = prepared[i]
      const cur = fixReplayRecipe(step.P, geo, spots)
      const label = step.label.replace(/^(Claude|Develop|Fix it): /, '')
      for (let k = 1; k <= 5; k++) {
        throwIfAborted(signal)
        paint(lerpP(prev, cur, k / 5), label)
        await wait(70, signal)
        throwIfAborted(signal)
      }
      await hold(cur, label, 380)
      prev = cur
      options.onProgress?.((i + 1) / prepared.length)
      throwIfAborted(signal)
    }
    await hold(prev, 'Edited in ' + APP_NAME, 1100)
    throwIfAborted(signal)

    recorder.stop()
    await waitForStop(stopped, signal)
    throwIfAborted(signal)
    const blob = new Blob(chunks, { type: recorder.mimeType || format.mime })
    chunks.length = 0
    return blob
  } finally {
    if (external) external.removeEventListener('abort', onExternalAbort)
    if (recorder) {
      recorder.ondataavailable = null
      recorder.onerror = null
      recorder.onstop = null
      try {
        if (recorder.state !== 'inactive') recorder.stop()
      } catch { /* cleanup is best effort */ }
    }
    try {
      stream?.getTracks().forEach(track => track.stop())
    } catch { /* cleanup is best effort */ }
    try {
      session?.dispose()
    } catch { /* cleanup is best effort */ }
  }
}
