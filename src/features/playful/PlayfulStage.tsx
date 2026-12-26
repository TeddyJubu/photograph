import { useEffect, useRef, type MutableRefObject, type RefObject } from 'react'
import { frameLayout } from '../../engine/frame'
import { outSize } from '../../engine/math/geometry'
import type { Recipe } from '../../engine/model/recipe'
import type { Tool } from '../editor/contract'
import type { PlayfulDirector } from './director'
import type { StageBackend, StageRect, ThemePalette } from './renderer/backend'
import { createStageRenderer, loadThreeModule } from './renderer/stage'
import { lampLayout, lampPose, slipText } from './workshop'
import './stage.css'

const MIN_MAT_WIDTH = 360
const MIN_MAT_HEIGHT = 240
const IDLE_DISPOSE_MS = 30_000

export type PlayfulStageProps = {
  director: PlayfulDirector
  hostRef: RefObject<HTMLDivElement | null>
  matRef: RefObject<HTMLDivElement | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  recipe: Recipe
  source: { w: number; h: number }
  tool: Tool
  cpu: boolean
  suspended: boolean
  warm: boolean
  backendRef: MutableRefObject<StageBackend | null>
  onBenchActiveChange?: (active: boolean) => void
}

function readPalette(mat: HTMLElement | null): ThemePalette {
  const isDarkroom = !!mat?.classList.contains('darkroom')
  const isDark = document.documentElement.dataset.theme === 'dark'
  return { name: isDarkroom ? 'darkroom' : isDark ? 'dark' : 'light' }
}

export function PlayfulStage({
  director,
  hostRef,
  matRef,
  canvasRef,
  recipe,
  source,
  tool,
  cpu,
  suspended,
  warm,
  backendRef,
  onBenchActiveChange,
}: PlayfulStageProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const slipRef = useRef<HTMLDivElement>(null)
  const rectRef = useRef<StageRect>({ width: 0, height: 0, photo: { left: 0, top: 0, width: 0, height: 0 } })
  const loadingRef = useRef<Promise<StageBackend | null> | null>(null)
  const contextLostRef = useRef(false)
  const idleTimerRef = useRef<number | null>(null)
  const benchReportedRef = useRef(false)
  const latestRef = useRef({ recipe, source, tool, cpu, suspended, warm, onBenchActiveChange })
  latestRef.current = { recipe, source, tool, cpu, suspended, warm, onBenchActiveChange }

  const reportBench = (active: boolean) => {
    if (benchReportedRef.current === active) return
    benchReportedRef.current = active
    latestRef.current.onBenchActiveChange?.(active)
  }

  const clearIdleTimer = () => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current)
      idleTimerRef.current = null
    }
  }

  const scheduleIdleDispose = () => {
    clearIdleTimer()
    if (!backendRef.current) return
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = null
      const snap = director.getSnapshot()
      if (snap.phase === 'idle' && !snap.run && !snap.selectionRing && !snap.errorBeat) {
        const backend = backendRef.current
        if (backend) {
          backend.canvas?.remove()
          backend.dispose(true)
          backendRef.current = null
          reportBench(false)
        }
      }
    }, IDLE_DISPOSE_MS)
  }

  const attachCanvas = (backend: StageBackend) => {
    const host = stageRef.current
    const cv = backend.canvas
    if (!host || !cv) return
    cv.className = 'playful-canvas'
    cv.setAttribute('aria-hidden', 'true')
    if (cv.parentElement !== host) {
      host.replaceChildren(cv)
      const rect = rectRef.current
      if (rect.width > 0 && rect.height > 0) {
        backend.resize(rect, Math.min(2, window.devicePixelRatio || 1))
      }
    }
  }

  const measureRect = () => {
    const host = hostRef.current
    const cv = canvasRef.current
    if (!host) return rectRef.current
    const h = host.getBoundingClientRect()
    const tooSmall = h.width < MIN_MAT_WIDTH || h.height < MIN_MAT_HEIGHT
    const { recipe: rec, source: src, tool: t, cpu: isCpu, suspended: isSusp } = latestRef.current
    director.setSuspended(isSusp || isCpu || tooSmall || contextLostRef.current)

    let photo = { left: 0, top: 0, width: h.width, height: h.height }
    if (cv) {
      const c = cv.getBoundingClientRect()
      if (c.width > 0 && c.height > 0) {
        const [ow, oh] = outSize(src, rec.geo)
        const layout = t === 'view' && rec.frame.style !== 'none' ? frameLayout(ow, oh, rec.frame) : null
        const px = layout ? layout.x / layout.W : 0
        const py = layout ? layout.y / layout.H : 0
        const pw = layout ? ow / layout.W : 1
        const ph = layout ? oh / layout.H : 1
        photo = {
          left: (c.left - h.left) + px * c.width,
          top: (c.top - h.top) + py * c.height,
          width: pw * c.width,
          height: ph * c.height,
        }
      }
    }
    const next: StageRect = { width: h.width, height: h.height, photo }
    rectRef.current = next
    const layout = lampLayout(next)
    host.toggleAttribute('data-compact', layout.compact)
    host.style.setProperty('--slip-x', `${layout.textX}px`)
    host.style.setProperty('--slip-y', `${layout.textY}px`)
    const backend = backendRef.current
    if (backend && next.width > 0 && next.height > 0) {
      backend.resize(next, Math.min(2, window.devicePixelRatio || 1))
      if (director.getSnapshot().phase === 'cue') backend.render(director.getSnapshot(), next)
    }
    return next
  }

  const ensureBackend = (): Promise<StageBackend | null> => {
    if (backendRef.current) {
      attachCanvas(backendRef.current)
      return Promise.resolve(backendRef.current)
    }
    if (loadingRef.current) return loadingRef.current
    const palette = readPalette(matRef.current)
    const promise = createStageRenderer({ palette }).then(backend => {
      loadingRef.current = null
      if (!stageRef.current || !director.getSnapshot().active) {
        backend.dispose(true)
        return null
      }
      backendRef.current = backend
      attachCanvas(backend)
      if (director.getSnapshot().phase === 'idle') scheduleIdleDispose()
      return backend
    }).catch(() => {
      loadingRef.current = null
      if (!stageRef.current) return null
      contextLostRef.current = true
      director.setSuspended(true)
      reportBench(false)
      return null
    })
    loadingRef.current = promise
    return promise
  }

  // Sync suspension whenever inputs change
  useEffect(() => {
    measureRect()
  }, [cpu, suspended, recipe.frame, recipe.geo, tool, source.w, source.h])

  // Pre-warm the dynamic three module (without creating a WebGL context yet)
  // when the Assistant panel opens on a capable device with playful enabled.
  useEffect(() => {
    const snap = director.getSnapshot()
    if (!warm || cpu || !snap.enabled || snap.reducedMotion) return
    void loadThreeModule().catch(() => { /* fallback handled lazily */ })
  }, [warm, cpu, director])

  // Main imperative lifecycle: resize, scroll, theme, reduced-motion, visibility, director subscription
  useEffect(() => {
    const host = hostRef.current
    const mat = matRef.current
    const cv = canvasRef.current
    const stage = stageRef.current
    const slip = slipRef.current
    if (!host || !stage || !slip) return

    const syncCaption = (snap: ReturnType<PlayfulDirector['getSnapshot']>) => {
      reportBench(snap.active && !!snap.run)
      if (!snap.active || !snap.domToken) {
        delete host.dataset.playful
        slip.hidden = true
        host.style.setProperty('--playful-k', snap.active && snap.selectionRing ? '1' : '0')
        return
      }
      if (host.dataset.playful !== snap.domToken) host.dataset.playful = snap.domToken
      const text = slipText(snap)
      slip.hidden = !text
      if (text) {
        const lines = [text.stamp, text.detail, text.extra]
        lines.forEach((value, index) => {
          const line = slip.children[index]
          if (line.textContent !== value) line.textContent = value
        })
      }
      host.style.setProperty('--playful-k', lampPose(snap).opacity.toFixed(3))
    }

    const syncPalette = () => {
      backendRef.current?.setPalette(readPalette(mat))
      const snap = director.getSnapshot()
      if (snap.active && backendRef.current?.ready && (snap.phase !== 'idle' || snap.run || snap.selectionRing || snap.errorBeat !== null)) {
        backendRef.current.render(snap, rectRef.current)
      }
    }

    const onReducedMotion = (e: MediaQueryListEvent) => director.setReducedMotion(e.matches)
    const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
    if (mq) {
      director.setReducedMotion(mq.matches)
      mq.addEventListener('change', onReducedMotion)
    }

    const onVisibility = () => director.setHidden(document.hidden)
    onVisibility()
    document.addEventListener('visibilitychange', onVisibility)

    // The renderer can outlive this photo. Bind to the current host, not
    // the closure of the editor that happened to create the shared context.
    const lost = () => {
      contextLostRef.current = true
      director.setSuspended(true)
      reportBench(false)
    }
    const restored = () => {
      contextLostRef.current = false
      measureRect()
      syncPalette()
    }
    stage.addEventListener('webglcontextlost', lost, true)
    stage.addEventListener('webglcontextrestored', restored, true)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measureRect()) : null
    ro?.observe(host)
    if (mat) ro?.observe(mat)
    if (cv) ro?.observe(cv)
    const onScroll = () => { measureRect() }
    mat?.addEventListener('scroll', onScroll, { passive: true })

    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(syncPalette) : null
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    if (mat) mo?.observe(mat, { attributes: true, attributeFilter: ['class'] })

    contextLostRef.current = backendRef.current?.ready === false
    measureRect()
    if (backendRef.current && director.getSnapshot().active) {
      attachCanvas(backendRef.current)
      syncPalette()
      scheduleIdleDispose()
    }

    const unsubscribe = director.subscribe(snap => {
      syncCaption(snap)

      const wantsRender =
        snap.active &&
        (snap.phase !== 'idle' || snap.run !== null || snap.selectionRing !== null || snap.errorBeat !== null)

      if (!snap.enabled || snap.reducedMotion) {
        clearIdleTimer()
        reportBench(false)
        if (backendRef.current) {
          backendRef.current.canvas?.remove()
          backendRef.current.dispose(true)
          backendRef.current = null
        }
        return
      }

      if (!wantsRender) {
        reportBench(false)
        if (backendRef.current?.ready) {
          backendRef.current.render(snap, rectRef.current)
        }
        scheduleIdleDispose()
        return
      }

      clearIdleTimer()
      const existing = backendRef.current
      if (existing?.ready) {
        attachCanvas(existing)
        existing.render(snap, rectRef.current)
      } else if (!contextLostRef.current && !loadingRef.current) {
        void ensureBackend().then(backend => {
          if (!backend?.ready) return
          const latest = director.getSnapshot()
          if (!latest.active) return
          backend.setPalette(readPalette(mat))
          backend.render(latest, measureRect())
        })
      }
    })

    // Sync initial state (e.g. if Assistant is already busy when re-attaching)
    syncCaption(director.getSnapshot())

    return () => {
      unsubscribe()
      stage.removeEventListener('webglcontextlost', lost, true)
      stage.removeEventListener('webglcontextrestored', restored, true)
      clearIdleTimer()
      ro?.disconnect()
      mo?.disconnect()
      mat?.removeEventListener('scroll', onScroll)
      mq?.removeEventListener('change', onReducedMotion)
      document.removeEventListener('visibilitychange', onVisibility)
      delete host.dataset.playful
      host.style.setProperty('--playful-k', '0')
      reportBench(false)
      // Do NOT dispose backendRef here: Editor remounts on photo switches.
      // Viewer owns final disposal on unmount (and idle timeout cleans up idle VRAM).
    }
  }, [director, hostRef, matRef, canvasRef, backendRef])

  return <>
    <div ref={stageRef} className="playful-stage" aria-hidden="true" />
    <div className="playful-slip" ref={slipRef} hidden aria-hidden="true">
      <b /><strong /><span />
    </div>
  </>
}
