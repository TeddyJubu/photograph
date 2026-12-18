// Interactive on-canvas layer handles: linear gradient pins, radial gradient
// ellipse, brush cursor ring, heal/clone spot markers and the mask status pill.
// Coordinates: masks live in source UV (0..1, y down); the screen maps through
// geoMatrix (output UV -> source UV) and the frame layout sub-rect. The SVG root
// never intercepts pointer events; only draggable knobs do.
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { frameLayout } from '../../engine/frame'
import { geoMatrix, m3ap, m3inv, outSize } from '../../engine/math/geometry'
import type { Mask, Recipe } from '../../engine/model/recipe'
import type { MaskOverlayMode, OpenPhoto } from '../../engine/open'
import type { BrushCursor, Tool } from './contract'

export type CanvasBox = { left: number; top: number; width: number; height: number }

export type CanvasOverlayProps = {
  image: OpenPhoto
  recipe: Recipe
  tool: Tool
  selectedMask: number
  brushCursor: BrushCursor
  overlayMode: MaskOverlayMode
  layersBypassed: boolean
  soloLayer: boolean
  active: boolean
  canvasBox: CanvasBox | null
  pointerUv: { u: number; v: number } | null
  onChangeRecipe: (next: Recipe, label: string, preview?: boolean) => void
}

type DragKind = 'linear-p0' | 'linear-p1' | 'linear-move' | 'radial-center' | 'radial-rx' | 'radial-ry'

type DragSnapshot = {
  p0?: [number, number]
  p1?: [number, number]
  c?: [number, number]
  r?: [number, number]
  rot: number
}

type DragState = {
  kind: DragKind
  label: string
  pointerId: number
  maskIndex: number
  startSrc: [number, number]
  snap: DragSnapshot
  latest: Recipe | null
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const clamp01 = (v: number) => clamp(v, 0, 1)
const fmt = (v: number) => v.toFixed(1)

function copyVec(v: [number, number] | undefined): [number, number] | undefined {
  return v ? [v[0], v[1]] : undefined
}

export function CanvasOverlay({
  image, recipe, tool, selectedMask, brushCursor, overlayMode, layersBypassed, soloLayer,
  active, canvasBox, pointerUv, onChangeRecipe,
}: CanvasOverlayProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<DragState | null>(null)
  const changeRef = useRef(onChangeRecipe)
  const { source } = image
  const aspect = source.w / source.h
  const mask: Mask | null =
    selectedMask >= 0 && selectedMask < recipe.masks.length ? recipe.masks[selectedMask] : null

  useEffect(() => { changeRef.current = onChangeRecipe }, [onChangeRecipe])

  // Photo sub-rect inside the framed canvas (output UV fractions of the canvas).
  const [ow, oh] = outSize(source, recipe.geo)
  const layout = tool === 'view' && recipe.frame.style !== 'none' ? frameLayout(ow, oh, recipe.frame) : null
  const px = layout ? layout.x / layout.W : 0
  const py = layout ? layout.y / layout.H : 0
  const pw = layout ? ow / layout.W : 1
  const ph = layout ? oh / layout.H : 1

  const M = geoMatrix(source, recipe.geo) // output UV -> source UV
  const invM = m3inv(M) // source UV -> output UV

  const srcToScreen = (sx: number, sy: number): [number, number] => {
    const box = canvasBox
    if (!box) return [0, 0]
    const [ou, ov] = m3ap(invM, sx, sy)
    return [(px + ou * pw) * box.width, (py + ov * ph) * box.height]
  }

  const screenToSrc = (clientX: number, clientY: number, svgRect: DOMRect): [number, number] => {
    const u = (clientX - svgRect.left) / Math.max(1, svgRect.width)
    const v = (clientY - svgRect.top) / Math.max(1, svgRect.height)
    const ou = (u - px) / pw
    const ov = (v - py) / ph
    return m3ap(M, ou, ov)
  }

  // ----- dragging (preview on move, one undoable commit on release) -----

  const applyDrag = (d: DragState, src: readonly [number, number]): Recipe | null => {
    const current = recipe.masks[d.maskIndex]
    if (!current) return null
    const masks = recipe.masks.slice()
    const base: Mask = { ...current }
    switch (d.kind) {
      case 'linear-p0':
        base.p0 = [clamp01(src[0]), clamp01(src[1])]
        base.p1 = copyVec(d.snap.p1) ?? base.p1
        break
      case 'linear-p1':
        base.p1 = [clamp01(src[0]), clamp01(src[1])]
        base.p0 = copyVec(d.snap.p0) ?? base.p0
        break
      case 'linear-move': {
        if (!d.snap.p0 || !d.snap.p1) return null
        const dx = src[0] - d.startSrc[0], dy = src[1] - d.startSrc[1]
        base.p0 = [clamp01(d.snap.p0[0] + dx), clamp01(d.snap.p0[1] + dy)]
        base.p1 = [clamp01(d.snap.p1[0] + dx), clamp01(d.snap.p1[1] + dy)]
        break
      }
      case 'radial-center':
        if (!d.snap.c) return null
        base.c = [clamp01(src[0]), clamp01(src[1])]
        base.r = copyVec(d.snap.r) ?? base.r
        break
      case 'radial-rx': {
        if (!d.snap.c || !d.snap.r) return null
        const th = d.snap.rot * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th)
        const dX = (src[0] - d.snap.c[0]) * aspect, dY = src[1] - d.snap.c[1]
        base.c = [d.snap.c[0], d.snap.c[1]]
        base.r = [clamp(Math.abs(dX * cs + dY * sn), 0.02, 1.5), d.snap.r[1]]
        break
      }
      case 'radial-ry': {
        if (!d.snap.c || !d.snap.r) return null
        const th = d.snap.rot * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th)
        const dX = (src[0] - d.snap.c[0]) * aspect, dY = src[1] - d.snap.c[1]
        base.c = [d.snap.c[0], d.snap.c[1]]
        base.r = [d.snap.r[0], clamp(Math.abs(-dX * sn + dY * cs), 0.02, 1.5)]
        break
      }
    }
    masks[d.maskIndex] = base
    return { ...recipe, masks }
  }

  const startDrag = (e: ReactPointerEvent<SVGElement>, kind: DragKind, label: string, index: number) => {
    if (e.button !== 0 || !mask) return
    const svg = svgRef.current
    if (!svg) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      kind, label, pointerId: e.pointerId, maskIndex: index,
      startSrc: screenToSrc(e.clientX, e.clientY, svg.getBoundingClientRect()),
      snap: { p0: copyVec(mask.p0), p1: copyVec(mask.p1), c: copyVec(mask.c), r: copyVec(mask.r), rot: mask.rot ?? 0 },
      latest: null,
    }
  }

  const moveDrag = (e: ReactPointerEvent<SVGElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    const svg = svgRef.current
    if (!svg) return
    const next = applyDrag(d, screenToSrc(e.clientX, e.clientY, svg.getBoundingClientRect()))
    if (!next) return
    d.latest = next
    changeRef.current(next, d.label, true)
  }

  const endDrag = (e: ReactPointerEvent<SVGElement>, commit: boolean) => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    drag.current = null
    if (commit && d.latest) changeRef.current(d.latest, d.label, false)
  }

  const handleProps = (kind: DragKind, label: string) => ({
    onPointerDown: (e: ReactPointerEvent<SVGElement>) => startDrag(e, kind, label, selectedMask),
    onPointerMove: moveDrag,
    onPointerUp: (e: ReactPointerEvent<SVGElement>) => endDrag(e, true),
    onPointerCancel: (e: ReactPointerEvent<SVGElement>) => endDrag(e, true),
    onLostPointerCapture: (e: ReactPointerEvent<SVGElement>) => endDrag(e, true),
  })

  // ----- decorative geometry -----

  const closedCurve = (segments: number, point: (angle: number) => [number, number]): string => {
    const parts: string[] = []
    for (let k = 0; k <= segments; k++) {
      const [x, y] = point(k / segments * Math.PI * 2)
      parts.push(`${fmt(x)},${fmt(y)}`)
    }
    return parts.join(' ')
  }

  // Boundary of a rotated ellipse in aspect space (matches the shader's maskW ty==3).
  const ellipsePoints = (c: readonly [number, number], r: readonly [number, number], rot: number, scale: number): string => {
    const th = rot * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th)
    const cX = c[0] * aspect, cY = c[1]
    return closedCurve(48, a => {
      const lx = r[0] * scale * Math.cos(a), ly = r[1] * scale * Math.sin(a)
      return srcToScreen((cX + cs * lx - sn * ly) / aspect, cY + sn * lx + cs * ly)
    })
  }

  // A brush-size ring in source pixels, sampled so rotation and perspective stay true.
  const ringPoints = (su: number, sv: number, rp: number): string =>
    closedCurve(48, a => srcToScreen(su + rp / source.w * Math.cos(a), sv + rp / source.h * Math.sin(a)))

  // A heal/clone spot: r is measured in v units with u scaled by the aspect.
  const spotPoints = (sx: number, sy: number, r: number): string =>
    closedCurve(32, a => srcToScreen(sx + r / aspect * Math.cos(a), sy + r * Math.sin(a)))

  // ----- status pill -----

  const overlayShown = active && overlayMode !== 'off' && !!mask
  const pillShown = overlayShown || (active && layersBypassed) || (active && soloLayer)
  const overlayName = overlayMode === 'ruby' ? 'Ruby' : overlayMode === 'bw' ? 'B&W' : 'Outline'

  return (
    <>
      {pillShown && (
        <div className="overlay-pill" role="status">
          {overlayShown && mask && <span>Mask: {mask.name ?? 'Mask'} · {overlayName}</span>}
          {active && layersBypassed && <span>Layers hidden</span>}
          {active && soloLayer && <span>Solo layer</span>}
        </div>
      )}
      {canvasBox && canvasBox.width >= 8 && canvasBox.height >= 8 && (
        <svg ref={svgRef} className="canvas-overlay" aria-hidden="true"
          viewBox={`0 0 ${canvasBox.width} ${canvasBox.height}`}
          style={{ left: canvasBox.left, top: canvasBox.top, width: canvasBox.width, height: canvasBox.height }}>

          {/* Linear gradient: dashed axis, perpendicular fade lines, pins and translate knob */}
          {active && tool === 'view' && mask?.type === 'linear' && mask.p0 && mask.p1 && (() => {
            const [p0x, p0y] = srcToScreen(mask.p0[0], mask.p0[1])
            const [p1x, p1y] = srcToScreen(mask.p1[0], mask.p1[1])
            const [mx, my] = [(p0x + p1x) / 2, (p0y + p1y) / 2]
            const dX = (mask.p1[0] - mask.p0[0]) * aspect, dY = mask.p1[1] - mask.p0[1]
            const dl = Math.max(Math.hypot(dX, dY), 1e-6)
            const half = dl * 0.75
            const nx = -dY / dl * half, ny = dX / dl * half
            const fade = (p: readonly [number, number]) => {
              const X = p[0] * aspect, Y = p[1]
              const a = srcToScreen((X + nx) / aspect, Y + ny)
              const b = srcToScreen((X - nx) / aspect, Y - ny)
              return { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }
            }
            const f0 = fade(mask.p0), f1 = fade(mask.p1)
            return (
              <g className="ov-set">
                <line className="ov-line" x1={p0x} y1={p0y} x2={p1x} y2={p1y} />
                <line className="ov-fade" {...f0} />
                <line className="ov-fade" {...f1} />
                <circle className="ov-pin ov-handle" r={6.5} cx={p0x} cy={p0y}
                  {...handleProps('linear-p0', 'Move linear gradient')} />
                <circle className="ov-pin ov-handle" r={6.5} cx={p1x} cy={p1y}
                  {...handleProps('linear-p1', 'Move linear gradient')} />
                <rect className="ov-knob ov-handle" width={11} height={11} x={mx - 5.5} y={my - 5.5} rx={2.5}
                  {...handleProps('linear-move', 'Move linear gradient')} />
              </g>
            )
          })()}

          {/* Radial gradient: outer ellipse, dashed feather ellipse, center pin, axis handles */}
          {active && tool === 'view' && mask?.type === 'radial' && mask.c && mask.r && (() => {
            const c = mask.c, r = mask.r, rot = mask.rot ?? 0
            const feather = clamp((mask.feather ?? 55) / 100, 0.01, 1)
            const th = rot * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th)
            const cX = c[0] * aspect, cY = c[1]
            const [cx, cy] = srcToScreen(c[0], c[1])
            const [hxp, hyp] = srcToScreen((cX + r[0] * cs) / aspect, cY + r[0] * sn)
            const [vxp, vyp] = srcToScreen((cX - r[1] * sn) / aspect, cY + r[1] * cs)
            return (
              <g className="ov-set">
                <polygon className="ov-line" points={ellipsePoints(c, r, rot, 1)} />
                <polygon className="ov-dash" points={ellipsePoints(c, r, rot, 1 - feather)} />
                <circle className="ov-pin ov-handle" r={6.5} cx={cx} cy={cy}
                  {...handleProps('radial-center', 'Move radial gradient')} />
                <rect className="ov-pin ov-handle" width={11} height={11} x={hxp - 5.5} y={hyp - 5.5} rx={2.5}
                  {...handleProps('radial-rx', 'Resize radial gradient')} />
                <rect className="ov-pin ov-handle" width={11} height={11} x={vxp - 5.5} y={vyp - 5.5} rx={2.5}
                  {...handleProps('radial-ry', 'Resize radial gradient')} />
              </g>
            )
          })()}

          {/* Brush cursor ring: outer radius plus the dashed hard-edge ring */}
          {active && tool === 'brush' && pointerUv && (() => {
            const [su, sv] = m3ap(M, pointerUv.u, pointerUv.v)
            const rp = brushCursor.size / 100 * Math.max(source.w, source.h) * 0.25
            const inner = Math.max(rp * (1 - brushCursor.feather / 100), rp * 0.02)
            return (
              <g className="ov-set" data-erase={brushCursor.erase || undefined}>
                <polygon className={brushCursor.erase ? 'ov-erase' : 'ov-ring'} points={ringPoints(su, sv, rp)} />
                <polygon className={brushCursor.erase ? 'ov-ring-dash ov-erase' : 'ov-ring-dash'} points={ringPoints(su, sv, inner)} />
              </g>
            )
          })()}

          {/* Heal and clone spots: dashed target circles and connectors to source patches */}
          {active && (tool === 'heal' || tool === 'clone') && recipe.spots.map((spot, i) => {
            const [tx, ty] = srcToScreen(spot.x, spot.y)
            const [sx, sy] = srcToScreen(spot.x + spot.dx, spot.y + spot.dy)
            return (
              <g className="ov-set" key={i}>
                <polygon className="ov-spot" points={spotPoints(spot.x, spot.y, spot.r)} />
                <line className="ov-spot-line" x1={tx} y1={ty} x2={sx} y2={sy} />
                <polygon className="ov-spot-src" points={spotPoints(spot.x + spot.dx, spot.y + spot.dy, spot.r)} />
              </g>
            )
          })}
        </svg>
      )}
    </>
  )
}
