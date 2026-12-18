// Tone curve editor: interactive point curve over a luminance histogram,
// with the parametric curve applied beneath the RGB point curve.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { clamp, splineEval } from '../../engine/math/color'
import type { Curve, Recipe } from '../../engine/model/recipe'

export type CurveCh = 'rgb' | 'r' | 'g' | 'b'
export const CURVE_NAMES: Record<CurveCh, string> = { rgb: 'RGB', r: 'red', g: 'green', b: 'blue' }
const CURVE_COLORS: Record<CurveCh, string> = { rgb: '#f5efe2', r: '#e2564a', g: '#58b368', b: '#5a8fe0' }

// Legacy index.html:2319-2335. Parametric curve applied under the RGB point curve.
function paramCurve(p: Recipe): (x: number) => number {
  const a = [p.pcSh, p.pcDa, p.pcLi, p.pcHi].map(v => v / 100)
  if (!a.some(v => v)) return x => x
  const ed = [0, p.pcS1 / 100, p.pcS2 / 100, p.pcS3 / 100, 1]
  return x => {
    let y = x
    for (let i = 0; i < 4; i++) {
      const l = i ? ed[i] - (ed[i] - ed[i - 1]) * 0.5 : 0
      const r = i < 3 ? ed[i + 1] + (ed[i + 2] - ed[i + 1]) * 0.5 : 1
      if (x <= l || x >= r) continue
      const t = (x - l) / (r - l)
      y += a[i] * 0.16 * Math.sin(Math.PI * t) ** 1.5
    }
    return clamp(y, 0, 1)
  }
}

function isIdentityCurve(c: Curve): boolean {
  return c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 1 && c[1][1] === 1
}

function drawCurveCanvas(cv: HTMLCanvasElement, recipe: Recipe, channel: CurveCh, pts: Curve, sel: number, lumHist: Uint32Array) {
  const rect = cv.getBoundingClientRect()
  if (rect.width < 8 || rect.height < 8) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const W = Math.max(8, Math.round(rect.width * dpr)), H = Math.max(8, Math.round(rect.height * dpr))
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
  const x = cv.getContext('2d')
  if (!x) return
  const pad = 9 * dpr, w = W - pad * 2, h = H - pad * 2
  x.clearRect(0, 0, W, H)
  x.fillStyle = '#161310'
  x.fillRect(0, 0, W, H)
  // luminance histogram behind
  let mx = 1
  for (let i = 2; i < 254; i++) mx = Math.max(mx, lumHist[i] || 0)
  x.fillStyle = 'rgba(255,244,224,.09)'
  x.beginPath()
  x.moveTo(pad, pad + h)
  for (let i = 0; i < 256; i++) x.lineTo(pad + i / 255 * w, pad + h - Math.min(1, Math.sqrt((lumHist[i] || 0) / mx)) * h * 0.9)
  x.lineTo(pad + w, pad + h)
  x.fill()
  // grid + diagonal
  x.lineWidth = 1
  x.strokeStyle = 'rgba(255,244,224,.08)'
  x.beginPath()
  for (let i = 0; i <= 4; i++) {
    const px = Math.round(pad + w * i / 4) + 0.5, py = Math.round(pad + h * i / 4) + 0.5
    x.moveTo(px, pad); x.lineTo(px, pad + h)
    x.moveTo(pad, py); x.lineTo(pad + w, py)
  }
  x.stroke()
  x.strokeStyle = 'rgba(255,244,224,.16)'
  x.beginPath(); x.moveTo(pad, pad + h); x.lineTo(pad + w, pad); x.stroke()
  // curves
  const pc = paramCurve(recipe)
  const plot = (ch: CurveCh, alpha: number, lw: number) => {
    const f0 = splineEval(recipe.curve[ch])
    const f = ch === 'rgb' ? (t: number) => f0(pc(t)) : f0
    x.strokeStyle = CURVE_COLORS[ch]
    x.globalAlpha = alpha
    x.lineWidth = lw * dpr
    x.beginPath()
    for (let i = 0; i <= 128; i++) {
      const t = i / 128, y = clamp(f(t), 0, 1)
      const px = pad + t * w, py = pad + h - y * h
      if (i) x.lineTo(px, py); else x.moveTo(px, py)
    }
    x.stroke()
    x.globalAlpha = 1
  }
  for (const ch of ['r', 'g', 'b', 'rgb'] as const) {
    if (ch !== channel && !isIdentityCurve(recipe.curve[ch])) plot(ch, 0.36, 1)
  }
  // active channel (with local drag override)
  {
    const f0 = splineEval(pts)
    const f = channel === 'rgb' ? (t: number) => f0(pc(t)) : f0
    x.strokeStyle = CURVE_COLORS[channel]
    x.lineWidth = 1.75 * dpr
    x.beginPath()
    for (let i = 0; i <= 128; i++) {
      const t = i / 128, y = clamp(f(t), 0, 1)
      const px = pad + t * w, py = pad + h - y * h
      if (i) x.lineTo(px, py); else x.moveTo(px, py)
    }
    x.stroke()
  }
  pts.forEach((p, i) => {
    const px = pad + p[0] * w, py = pad + h - p[1] * h
    const s = (i === sel ? 4.6 : 3.5) * dpr
    x.fillStyle = i === sel ? '#fffaf0' : '#161310'
    x.strokeStyle = CURVE_COLORS[channel]
    x.lineWidth = 1.5 * dpr
    x.beginPath(); x.rect(px - s, py - s, s * 2, s * 2); x.fill(); x.stroke()
  })
}

export function CurveEditor({ recipe, channel, histVersion, getHist, onPreview, onCommit }: {
  recipe: Recipe
  channel: CurveCh
  histVersion: number
  getHist: () => Uint32Array
  onPreview: (pts: Curve) => void
  onCommit: (pts: Curve) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [local, setLocalState] = useState<Curve | null>(null)
  const localRef = useRef<Curve | null>(null)
  const [sel, setSel] = useState(-1)
  const drag = useRef<{ index: number; moved: boolean } | null>(null)
  const lastTap = useRef({ t: 0, i: -1 })
  const setLocal = (v: Curve | null) => { localRef.current = v; setLocalState(v) }
  const pts = local ?? recipe.curve[channel]

  useEffect(() => {
    localRef.current = null
    setLocalState(null)
    setSel(-1)
    drag.current = null
  }, [channel])

  const draw = useCallback(() => {
    const cv = ref.current
    if (!cv) return
    drawCurveCanvas(cv, recipe, channel, local ?? recipe.curve[channel], sel, getHist())
  }, [recipe, channel, local, sel, getHist, histVersion])

  useEffect(() => {
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const cv = ref.current
    if (!cv) return
    const ro = new ResizeObserver(() => draw())
    ro.observe(cv)
    return () => ro.disconnect()
  }, [draw])

  const pos = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect()
    const pad = 9
    return [
      clamp((e.clientX - r.left - pad) / Math.max(1, r.width - pad * 2), 0, 1),
      clamp(1 - (e.clientY - r.top - pad) / Math.max(1, r.height - pad * 2), 0, 1),
    ]
  }
  const near = (x: number, y: number, w: number, h: number) => {
    let bi = -1, bd = Infinity
    pts.forEach((p, i) => {
      const d = Math.hypot((p[0] - x) * w, (p[1] - y) * h)
      if (d < bd) { bd = d; bi = i }
    })
    return bd < 14 ? bi : -1
  }

  const onKey = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const n = pts.length
    const fine = e.shiftKey ? 0.05 : 0.01
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      const dir = e.key === 'ArrowRight' ? 1 : -1
      setSel(sel < 0 ? (dir > 0 ? 0 : n - 1) : clamp(sel + dir, 0, n - 1))
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      if (sel < 0 || !pts[sel]) { setSel(0); return }
      const dy = e.key === 'ArrowUp' ? fine : -fine
      const y = clamp(pts[sel][1] + dy, 0, 1)
      onCommit(pts.map((q, k) => k === sel ? [q[0], Math.round(y * 1e4) / 1e4] as [number, number] : q) as Curve)
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (sel <= 0 || sel >= n - 1) return
      e.preventDefault()
      onCommit(pts.filter((_, k) => k !== sel) as Curve)
      setSel(sel - 1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (n >= 12) return
      let gi = 0, gap = -1
      for (let k = 0; k < n - 1; k++) {
        const g = pts[k + 1][0] - pts[k][0]
        if (g > gap) { gap = g; gi = k }
      }
      const x = (pts[gi][0] + pts[gi + 1][0]) / 2
      const y = clamp(splineEval(pts)(x), 0, 1)
      const next = pts.slice() as Curve
      next.splice(gi + 1, 0, [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4])
      setSel(gi + 1)
      onCommit(next)
    }
  }
  const instructions = 'Arrow left and right select a point, up and down move it (Shift for larger steps), Enter adds a point, Delete removes the selected point. Pointer: click to add, drag to shape, double-click a point to remove it.'
  const status = sel >= 0 && pts[sel]
    ? `Point ${sel + 1} of ${pts.length}: input ${Math.round(pts[sel][0] * 100)}%, output ${Math.round(pts[sel][1] * 100)}%`
    : ''

  return (
    <>
    <canvas ref={ref} className="pro-curve" role="application" tabIndex={0}
      aria-label={`Tone curve, ${CURVE_NAMES[channel]} channel. ${instructions}`} title={instructions}
      onKeyDown={onKey}
      onPointerDown={e => {
        if (e.button) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        const r = e.currentTarget.getBoundingClientRect()
        const [x, y] = pos(e)
        let i = near(x, y, r.width, r.height)
        const now = performance.now()
        if (i >= 0 && now - lastTap.current.t < 360 && i === lastTap.current.i && i > 0 && i < pts.length - 1) {
          const next = pts.filter((_, k) => k !== i) as Curve
          lastTap.current = { t: 0, i: -1 }
          setLocal(null)
          setSel(-1)
          onCommit(next)
          return
        }
        lastTap.current = { t: now, i }
        if (i < 0) {
          if (pts.length >= 12) return
          let k = pts.findIndex(p => p[0] > x)
          if (k < 0) k = pts.length
          if (k === 0) k = 1
          const next = pts.slice() as Curve
          next.splice(k, 0, [x, y])
          i = k
          setLocal(next)
          setSel(k)
          drag.current = { index: k, moved: true }
          return
        }
        setSel(i)
        drag.current = { index: i, moved: false }
      }}
      onPointerMove={e => {
        const d = drag.current
        if (!d) return
        const base = localRef.current ?? recipe.curve[channel]
        const i = d.index
        if (!base[i]) return
        const [x, y] = pos(e)
        const lo = i === 0 ? 0 : base[i - 1][0] + 0.012
        const hi = i === base.length - 1 ? 1 : base[i + 1][0] - 0.012
        let nx: number
        if (i === 0) nx = Math.min(clamp(x, 0, 0.5), hi)
        else if (i === base.length - 1) nx = Math.max(clamp(x, 0.5, 1), lo)
        else nx = clamp(x, lo, hi)
        const next = base.map((q, k) => k === i ? [nx, y] as [number, number] : q) as Curve
        d.moved = true
        setLocal(next)
        onPreview(next)
      }}
      onPointerUp={() => {
        const d = drag.current
        drag.current = null
        if (!d || !d.moved) return
        const final = localRef.current ?? recipe.curve[channel]
        setLocal(null)
        onCommit(final)
      }}
      onPointerCancel={() => { drag.current = null; setLocal(null) }}
    />
    <span className="pro-sr" role="status" aria-live="polite">{status}</span>
    </>
  )
}
