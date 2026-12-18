import { useCallback, useEffect, useRef } from 'react'
import { clamp, labCss } from '../../engine/math/color'
import { MASK_RES, type Mask } from '../../engine/model/recipe'

function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / Math.max(b - a, 1e-6), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Mask thumbnail or preview, mirroring the shader weights. Adjustment layers cover the whole frame. */
export function MaskPreview({ mask, aspect, square = false }: { mask: Mask; aspect: number; square?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const on = mask.on
  const raster = mask.raster
  const type = mask.type
  const invert = mask.invert
  const feather = mask.feather ?? 55
  const rot = mask.rot ?? 0
  const p0x = mask.p0?.[0] ?? 0.5, p0y = mask.p0?.[1] ?? 0.2
  const p1x = mask.p1?.[0] ?? 0.5, p1y = mask.p1?.[1] ?? 0.55
  const cx = mask.c?.[0] ?? 0.5, cy = mask.c?.[1] ?? 0.5
  const rx = mask.r?.[0] ?? 0.3, ry = mask.r?.[1] ?? 0.3
  const lo = mask.lo ?? 60, hi = mask.hi ?? 100, sm = mask.smooth ?? 30
  const lab0 = mask.lab?.[0] ?? 0.6, labA = mask.lab?.[1] ?? 0, labB = mask.lab?.[2] ?? 0
  const swatch = type === 'color' ? labCss([lab0, labA, labB]) : ''
  const drawAspect = square ? 1 : aspect

  const draw = useCallback(() => {
    const cv = ref.current
    if (!cv) return
    const rect = cv.getBoundingClientRect()
    if (rect.width < 2 || rect.height < 2) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const W = Math.max(2, Math.round(rect.width * dpr)), H = Math.max(2, Math.round(rect.height * dpr))
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
    const x = cv.getContext('2d')
    if (!x) return
    x.fillStyle = '#161310'
    x.fillRect(0, 0, W, H)
    if (type === 'color') {
      const g = x.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.min(W, H) * 0.46)
      g.addColorStop(0, swatch)
      g.addColorStop(0.72, swatch)
      g.addColorStop(1, 'rgba(22,19,16,0)')
      x.globalAlpha = on ? 1 : 0.35
      x.fillStyle = g
      x.beginPath(); x.arc(W / 2, H / 2, Math.min(W, H) * 0.46, 0, Math.PI * 2); x.fill()
      x.globalAlpha = 1
      return
    }
    const S = 84
    const id = x.createImageData(S, S)
    const f = clamp(feather / 100, 0.01, 1)
    const th = rot * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th)
    const dX = (p1x - p0x) * drawAspect, dY = p1y - p0y
    const dd = Math.max(dX * dX + dY * dY, 1e-7)
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / S, v = (py + 0.5) / S
      let w = 0
      if (raster) {
        const gx = Math.min(MASK_RES - 1, Math.floor(u * MASK_RES)), gy = Math.min(MASK_RES - 1, Math.floor(v * MASK_RES))
        w = raster[gy * MASK_RES + gx] / 255
      } else if (type === 'layer') {
        w = 1
      } else if (type === 'linear') {
        const t = ((u * drawAspect - p0x * drawAspect) * dX + (v - p0y) * dY) / dd
        w = 1 - smooth(0, 1, t)
      } else if (type === 'radial') {
        const qx0 = u * drawAspect - cx * drawAspect, qy0 = v - cy
        const qx = (cs * qx0 + sn * qy0) / Math.max(rx, 1e-4)
        const qy = (-sn * qx0 + cs * qy0) / Math.max(ry, 1e-4)
        w = 1 - smooth(1 - f, 1, Math.hypot(qx, qy))
      } else if (type === 'lum') {
        const L = u
        w = smooth(lo / 100 - sm / 100, lo / 100, L) * (1 - smooth(hi / 100, hi / 100 + sm / 100, L))
      }
      if (invert) w = 1 - w
      const i = (py * S + px) * 4
      const k = on ? w : w * 0.35
      id.data[i] = Math.round(246 * k)
      id.data[i + 1] = Math.round(235 * k)
      id.data[i + 2] = Math.round(214 * k)
      id.data[i + 3] = 255
    }
    const tmp = document.createElement('canvas')
    tmp.width = S; tmp.height = S
    tmp.getContext('2d')!.putImageData(id, 0, 0)
    x.imageSmoothingEnabled = true
    x.drawImage(tmp, 0, 0, W, H)
  }, [raster, type, invert, feather, rot, p0x, p0y, p1x, p1y, cx, cy, rx, ry, lo, hi, sm, drawAspect, on, swatch])

  useEffect(() => {
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const cv = ref.current
    if (!cv) return
    const ro = new ResizeObserver(() => draw())
    ro.observe(cv)
    return () => ro.disconnect()
  }, [draw])

  return <canvas ref={ref} className={square ? 'pro-layer-thumb' : 'pro-preview'}
    style={{ aspectRatio: square ? '1' : `${clamp(aspect, 0.4, 3)}` }}
    role="img" aria-label={`${mask.name ?? 'Mask'} preview`} />
}
