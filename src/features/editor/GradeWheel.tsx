// 3-way colour grading wheel: pointer and keyboard tint control.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { clamp, hueCss } from '../../engine/math/color'

function drawWheel(cv: HTMLCanvasElement, hue: number, sat: number) {
  const rect = cv.getBoundingClientRect()
  if (rect.width < 4) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const W = Math.max(4, Math.round(rect.width * dpr))
  if (cv.width !== W || cv.height !== W) { cv.width = W; cv.height = W }
  const x = cv.getContext('2d')
  if (!x) return
  const c = W / 2, R = c - 2 * dpr
  x.clearRect(0, 0, W, W)
  x.lineWidth = 3.2 * dpr
  for (let a = 0; a < 360; a += 3) {
    x.strokeStyle = hueCss(a, 0.68, 0.14)
    x.beginPath(); x.arc(c, c, R - 1.6 * dpr, -(a + 1.8) * Math.PI / 180, -(a - 1.8) * Math.PI / 180); x.stroke()
  }
  x.fillStyle = '#17130f'
  x.beginPath(); x.arc(c, c, R - 4.5 * dpr, 0, Math.PI * 2); x.fill()
  x.strokeStyle = 'rgba(255,244,224,.14)'; x.lineWidth = 1
  x.beginPath()
  x.moveTo(c - R + 6 * dpr, c); x.lineTo(c + R - 6 * dpr, c)
  x.moveTo(c, c - R + 6 * dpr); x.lineTo(c, c + R - 6 * dpr)
  x.stroke()
  x.beginPath(); x.arc(c, c, (R - 6 * dpr) / 2, 0, Math.PI * 2); x.stroke()
  const rr = sat / 100 * (R - 9 * dpr)
  const px = c + Math.cos(hue * Math.PI / 180) * rr, py = c - Math.sin(hue * Math.PI / 180) * rr
  if (sat > 0) {
    x.strokeStyle = hueCss(hue, 0.7, 0.16); x.lineWidth = 1.5 * dpr
    x.beginPath(); x.moveTo(c, c); x.lineTo(px, py); x.stroke()
  }
  x.fillStyle = sat > 0 ? hueCss(hue, 0.72, 0.05 + sat / 100 * 0.14) : '#8b857c'
  x.strokeStyle = '#fffaf0'; x.lineWidth = 1.5 * dpr
  x.beginPath(); x.arc(px, py, 4.5 * dpr, 0, Math.PI * 2); x.fill(); x.stroke()
}

export function GradeWheel({ name, hue, sat, onDrag, onReset }: {
  name: string
  hue: number
  sat: number
  onDrag: (hue: number, sat: number, preview: boolean) => void
  onReset: () => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [drag, setDrag] = useState<[number, number] | null>(null)
  const dragRef = useRef<[number, number] | null>(null)
  const active = useRef(false)
  const lastTap = useRef(0)
  const shownH = drag ? drag[0] : hue
  const shownS = drag ? drag[1] : sat

  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const draw = () => drawWheel(cv, shownH, shownS)
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(draw)
    ro.observe(cv)
    return () => ro.disconnect()
  }, [shownH, shownS])

  const setLocal = (v: [number, number] | null) => { dragRef.current = v; setDrag(v) }
  const values = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect()
    const c = r.width / 2, dx = e.clientX - r.left - c, dy = -(e.clientY - r.top - c), R = Math.max(1, c - 11)
    let h = Math.atan2(dy, dx) * 180 / Math.PI
    if (h < 0) h += 360
    return [Math.round(h) % 360, Math.round(clamp(Math.hypot(dx, dy) / R, 0, 1) * 100)]
  }

  return (
    <div className="pro-wheel">
      <canvas ref={ref} className="pro-wheel-cv" role="slider" tabIndex={0}
        aria-label={`${name} tint wheel`} aria-orientation="horizontal"
        aria-valuemin={0} aria-valuemax={360} aria-valuenow={hue}
        aria-valuetext={sat ? `hue ${hue}°, strength ${sat} of 100` : 'neutral, no tint'}
        title="Drag to tint, double-click to reset. Arrow left and right change hue, up and down change strength, Delete resets."
        onPointerDown={e => {
          if (e.button) return
          e.preventDefault()
          const now = performance.now()
          if (now - lastTap.current < 320) { lastTap.current = 0; onReset(); return }
          lastTap.current = now
          e.currentTarget.setPointerCapture(e.pointerId)
          active.current = true
          const v = values(e)
          setLocal(v); onDrag(v[0], v[1], true)
        }}
        onPointerMove={e => {
          if (!active.current) return
          const v = values(e)
          setLocal(v); onDrag(v[0], v[1], true)
        }}
        onPointerUp={() => {
          if (!active.current) return
          active.current = false
          const v = dragRef.current
          setLocal(null)
          if (v) onDrag(v[0], v[1], false)
        }}
        onPointerCancel={() => { if (!active.current) return; active.current = false; setLocal(null) }}
        onKeyDown={(e: ReactKeyboardEvent<HTMLCanvasElement>) => {
          const step = e.shiftKey ? 15 : 5
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            onDrag((hue + (e.key === 'ArrowLeft' ? -step : step) + 360) % 360, sat || 20, false)
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            onDrag(hue, clamp(sat + (e.key === 'ArrowUp' ? step : -step), 0, 100), false)
          } else if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault()
            onReset()
          }
        }}
      />
      <span className="pro-wheel-name">{name}</span>
    </div>
  )
}
