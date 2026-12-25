import { EngineSession } from '../../engine/gl/engine'
import { outSize } from '../../engine/math/geometry'
import type { OpenPhoto } from '../../engine/open'
import type { Recipe } from '../../engine/model/recipe'
import { cloneRecipe } from '../../engine/replay'

export type ThumbJob = { id: string; recipe: Recipe }

/**
 * Renders each job's recipe in its own EngineSession (never the editor's) and
 * yields a data URL per job as it finishes. The session is disposed when the
 * batch completes or is cancelled via the returned cancel function.
 */
export function renderThumbs(
  image: OpenPhoto,
  jobs: ThumbJob[],
  longEdge: number,
  onEach: (id: string, url: string) => void,
): { done: Promise<void>; cancel: () => void } {
  let cancelled = false
  const session = new EngineSession(image.source)
  let glOk = !image.cpu

  const done = (async () => {
    try {
      let first = true
      for (const job of jobs) {
        if (cancelled) return
        if (!first) await new Promise<void>(resolve => setTimeout(resolve, 0))
        first = false
        if (cancelled) return
        try {
          Object.assign(session.recipe, cloneRecipe(job.recipe))
          const [ow, oh] = outSize(image.source, session.recipe.geo)
          const scale = Math.min(1, longEdge / Math.max(ow, oh))
          const w = Math.max(8, Math.round(ow * scale))
          const h = Math.max(8, Math.round(oh * scale))
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          if (!ctx) continue
          let pixels: Uint8Array | undefined
          if (glOk) {
            try {
              pixels = session.renderGL(w, h, { scale, sel: -1, seed: 0 })
            } catch {
              glOk = false
            }
          }
          if (pixels) {
            for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
            const data = new Uint8ClampedArray(pixels.buffer as ArrayBuffer, pixels.byteOffset, pixels.byteLength)
            ctx.putImageData(new ImageData(data, w, h), 0, 0)
          } else {
            ctx.drawImage(session.render2D(w, h, false).after, 0, 0)
          }
          if (cancelled) return
          onEach(job.id, canvas.toDataURL('image/jpeg', 0.84))
        } catch {
          // A single failed thumbnail must not stall the rest of the queue.
        }
      }
    } finally {
      session.dispose()
    }
  })()

  return { done, cancel: () => { cancelled = true } }
}
