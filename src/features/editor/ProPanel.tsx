// Pro develop panel: histogram, adjustment layers, brush, heal/clone,
// eyedropper, HSL mixer, 3-way grading and tone curves. Every recipe edit is
// an immutable clone passed to `change`; brush strokes copy the mask raster
// into a fresh Uint8Array; object selection and auto masks run on a separate
// EngineSession so the parent's preview session is never touched.
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Toggle } from '@ui-sdk/react/toggle'
import {
  Bandage, Brush, ChevronDown, Eraser, MousePointer2, Pipette, Stamp, Target,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { setMaskEdge } from '../../engine/analysis/refinement'
import { EngineSession } from '../../engine/gl/engine'
import { clamp, hueCss, oklab, toLin } from '../../engine/math/color'
import { geoMatrix, m3ap, outSize } from '../../engine/math/geometry'
import { insertLayerComponent } from '../../engine/model/layers'
import { MAX_MASKS, MAX_SPOTS, MASK_RES, newMask, type Mask, type MaskOp, type Recipe, type Spot } from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import { cloneRecipe } from '../../engine/replay'
import { Button, Chip, Note, SectionTitle, Slider } from '../../ui'
import type { ProProps, Tool } from './contract'
import { CurveEditor, CURVE_NAMES, type CurveCh } from './CurveEditor'
import { fmtFor, fmtSigned } from './format'
import { GradeWheel } from './GradeWheel'
import { HistoryPanel } from './HistoryPanel'
import { LayersPanel, type AddKind, type PendingComponent } from './LayersPanel'
import { healSource, maskCover, proxyColorAt, stampBrush, type BrushState } from './retouch'
import './pro.css'

// ---------------------------------------------------------------------------
// Constants and pure helpers (ported from legacy index.html where noted)
// ---------------------------------------------------------------------------


const TOOLS: { id: Tool; name: string; icon: LucideIcon }[] = [
  { id: 'view', name: 'View', icon: MousePointer2 },
  { id: 'brush', name: 'Brush', icon: Brush },
  { id: 'heal', name: 'Heal', icon: Bandage },
  { id: 'clone', name: 'Clone', icon: Stamp },
  { id: 'object', name: 'Object', icon: Target },
  { id: 'eyedropper', name: 'Picker', icon: Pipette },
]

// Legacy index.html:2244-2245. OKLab hue centres, same table as the shader.
const BANDS: readonly (readonly [string, number])[] = [
  ['Red', 28], ['Orange', 58], ['Yellow', 100], ['Green', 142],
  ['Aqua', 196], ['Blue', 256], ['Purple', 304], ['Magenta', 340],
]
const HSL_MODES = ['hue', 'saturation', 'luminance'] as const

const ZONES: readonly (readonly ['sh' | 'mid' | 'hi', string])[] = [
  ['sh', 'Shadows'], ['mid', 'Midtones'], ['hi', 'Highlights'],
]


const PARAM_SLIDERS: readonly (readonly ['pcHi' | 'pcLi' | 'pcDa' | 'pcSh', string])[] = [
  ['pcHi', 'Highlights'], ['pcLi', 'Lights'], ['pcDa', 'Darks'], ['pcSh', 'Shadows'],
]
const SPLIT_SLIDERS: readonly (readonly ['pcS1' | 'pcS2' | 'pcS3', string, number, number, number])[] = [
  ['pcS1', 'Split 1', 5, 45, 25], ['pcS2', 'Split 2', 30, 70, 50], ['pcS3', 'Split 3', 55, 95, 75],
]

function errText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const invFilm = (d: number) => { const b = 1 - d; return 0.5 * 25 * (-b + Math.sqrt(b * b + 4 * d / 25)) }
// Legacy index.html:2311-2315. Temp/tint slider units that make an sRGB colour neutral.
function wbFromColor(r8: number, g8: number, b8: number): [number, number] {
  const R = invFilm(toLin(r8 / 255)) + 1e-4
  const G = invFilm(toLin(g8 / 255)) + 1e-4
  const B = invFilm(toLin(b8 / 255)) + 1e-4
  const t = (Math.log2(B) - Math.log2(R)) / 1.2
  const ti = 2 * (Math.log2(G) - Math.log2(R) - 0.5 * t)
  return [clamp(Math.round(t * 100), -100, 100), clamp(Math.round(ti * 100), -100, 100)]
}

function hslGrad(hue: number, mode: number): string {
  if (mode === 0) return `linear-gradient(90deg, ${hueCss(hue - 36)}, ${hueCss(hue)}, ${hueCss(hue + 36)})`
  if (mode === 1) return `linear-gradient(90deg, #8d867c, ${hueCss(hue, 0.7, 0.19)})`
  return `linear-gradient(90deg, ${hueCss(hue, 0.3, 0.1)}, ${hueCss(hue, 0.9, 0.1)})`
}

// ---------------------------------------------------------------------------
// ProPanel
// ---------------------------------------------------------------------------

export function ProPanel({
  image, recipe, change, notify, photoName, tool, setTool, point, tab, setTab,
  layers, onBrushChange, history, snapshots, versions,
}: ProProps) {
  const { selectedMask, setSelectedMask } = layers
  const [hslMode, setHslMode] = useState(0)
  const [curveCh, setCurveCh] = useState<CurveCh>('rgb')
  const [brush, setBrush] = useState<BrushState>({ size: 12, feather: 60, flow: 70, erase: false })
  const [healSize, setHealSize] = useState(2.2)
  const [clip, setClip] = useState({ sh: false, hi: false })
  const [scopeV, setScopeV] = useState(0)
  const [pendingComponent, setPendingComponent] = useState<PendingComponent>(null)

  const sideRef = useRef<{ image: OpenPhoto; session: EngineSession } | null>(null)
  const lastSeq = useRef(-1)
  const stroke = useRef<{
    timer: ReturnType<typeof setTimeout> | undefined
    latest: Recipe | null
    label: string
    epoch: number
  }>({ timer: undefined, latest: null, label: 'Brush stroke', epoch: 0 })
  const changeRef = useRef(change)
  const pointRef = useRef<(u: number, v: number) => void>(() => {})
  const histRef = useRef<HTMLCanvasElement>(null)
  const scope = useRef({
    r: new Uint32Array(256), g: new Uint32Array(256), b: new Uint32Array(256), l: new Uint32Array(256),
    n: 1, cl: 0, ch: 0, ready: false,
  })

  const count = recipe.masks.length
  const cur = count ? Math.min(Math.max(selectedMask, 0), count - 1) : -1
  const selected = cur >= 0 ? recipe.masks[cur] : undefined
  const spots = recipe.spots ?? []
  const aspect = image.source.w / image.source.h

  // ----- side session: selection, detection and the edited-frame histogram -----

  const getSide = useCallback((): EngineSession | null => {
    if (image.cpu) return null
    const current = sideRef.current
    if (current && current.image === image) return current.session
    try { current?.session.dispose() } catch { /* best effort */ }
    sideRef.current = null
    try {
      const session = new EngineSession(image.source)
      sideRef.current = { image, session }
      return session
    } catch {
      return null
    }
  }, [image])

  const getLumHist = useCallback(() => scope.current.l, [])

  const syncSide = (session: EngineSession) => {
    session.recipe.geo = JSON.parse(JSON.stringify(recipe.geo)) as Recipe['geo']
    session.recipe.masks = recipe.masks.slice()
  }

  // ----- brush stroke lifecycle -----

  const cancelStroke = useCallback(() => {
    const s = stroke.current
    if (s.timer) { clearTimeout(s.timer); s.timer = undefined }
    s.latest = null
    s.epoch++
  }, [])

  const flushStroke = useCallback(() => {
    const s = stroke.current
    if (s.timer) { clearTimeout(s.timer); s.timer = undefined }
    if (!s.latest) return
    const latest = s.latest
    s.latest = null
    changeRef.current(latest, s.label)
  }, [])

  // ----- immutable recipe edits -----

  function emit(next: Recipe, label: string, preview = false) {
    cancelStroke()
    change(next, label, preview)
  }

  function patch(fn: (draft: Recipe) => void, label: string, preview = false) {
    const next = cloneRecipe(recipe)
    fn(next)
    emit(next, label, preview)
  }

  function patchMask(fn: (mask: Mask) => void, label: string, preview = false) {
    if (cur < 0) return
    const next = cloneRecipe(recipe)
    const mask = next.masks[cur]
    if (!mask) return
    fn(mask)
    emit(next, label, preview)
  }

  // ----- tools -----

  function ensureBrush() {
    if (selected?.type === 'brush') return
    const existing = recipe.masks.findIndex(m => m.type === 'brush')
    if (existing >= 0) { setSelectedMask(existing); return }
    if (recipe.masks.length >= MAX_MASKS) {
      notify(`A photo can carry ${MAX_MASKS} masks. Delete one to add another.`)
      return
    }
    const next = cloneRecipe(recipe)
    const mask = newMask('brush', { raster: new Uint8Array(MASK_RES * MASK_RES) })
    next.masks.push(mask)
    emit(next, 'Add mask: ' + mask.name)
    setSelectedMask(next.masks.length - 1)
  }

  function toolHint(next: Tool): string {
    if (next === 'brush') return 'Paint on the photo to build the mask. Turn on Erase to remove.'
    if (next === 'heal') return 'Click a blemish to heal it. Click a spot again to remove it.'
    if (next === 'clone') return 'Click to clone from a nearby source. Click a spot again to remove it.'
    if (next === 'object') return 'Click an object in the photo to select it.'
    if (next === 'eyedropper') return selected?.type === 'color'
      ? 'Click the color in the photo to select it.'
      : 'Click something that should be neutral grey.'
    return ''
  }

  function activateTool(next: Tool) {
    if (next === 'brush') ensureBrush()
    if (tool === next) return
    setTool(next)
    const hint = toolHint(next)
    if (hint) notify(hint)
  }

  // Report the brush cursor to the parent so it can render it on the canvas.
  useEffect(() => {
    onBrushChange?.({ size: brush.size, feather: brush.feather, erase: brush.erase })
  }, [brush, onBrushChange])

  // ----- layers: add a top-level layer or mask -----

  function addMaskOf(kind: AddKind) {
    if (kind === 'object') { activateTool('object'); return }
    if (recipe.masks.length >= MAX_MASKS) {
      notify(`A photo can carry ${MAX_MASKS} masks. Delete one to add another.`)
      return
    }
    if (kind === 'brush') {
      if (selected?.type === 'brush') { activateTool('brush'); return }
      const existing = recipe.masks.findIndex(m => m.type === 'brush')
      if (existing >= 0) { setSelectedMask(existing); activateTool('brush'); return }
      const next = cloneRecipe(recipe)
      const mask = newMask('brush', { raster: new Uint8Array(MASK_RES * MASK_RES) })
      next.masks.push(mask)
      emit(next, 'Add mask: ' + mask.name)
      setSelectedMask(next.masks.length - 1)
      if (tool !== 'brush') {
        setTool('brush')
        notify(toolHint('brush'))
      }
      return
    }
    if (kind === 'linear' || kind === 'radial' || kind === 'lum' || kind === 'color' || kind === 'layer') {
      const next = cloneRecipe(recipe)
      const mask = newMask(kind)
      const same = next.masks.filter(x => x.type === kind).length
      if (same) mask.name += ` ${same + 1}`
      next.masks.push(mask)
      emit(next, 'Add layer: ' + mask.name)
      setSelectedMask(next.masks.length - 1)
      notify(kind === 'color'
        ? `${mask.name} added — use the eyedropper to pick its color.`
        : kind === 'layer'
          ? `${mask.name} added — it covers the whole photo; subtract or intersect to restrict it.`
          : `${mask.name} added`)
      return
    }
    // sky / subject / skin / background: detected on the separate session
    const side = getSide()
    if (!side) { notify('This mask needs WebGL2, which is unavailable.'); return }
    try {
      syncSide(side)
      const mask = side.addAutoMask(kind === 'background' ? 'background' : kind)
      if (!mask) {
        notify(kind === 'sky' ? 'No sky found in this photo'
          : kind === 'subject' ? 'No clear subject found in this photo'
            : kind === 'skin' ? 'No skin tones found in this photo'
              : 'No clear subject found to keep sharp')
        return
      }
      const next = cloneRecipe(recipe)
      next.masks.push(mask)
      emit(next, 'Add mask: ' + mask.name)
      setSelectedMask(next.masks.length - 1)
      const pct = Math.round(maskCover(mask.raster) * 100)
      notify(kind === 'background'
        ? 'Background blurred: the subject mask is the depth. Adjust Blur inside the mask.'
        : `${mask.name}: about ${pct}% of the frame${kind === 'skin' ? ', edges refined' : ''}.`)
    } catch (error) {
      notify('The mask could not be computed: ' + errText(error))
    }
  }

  // ----- layers: combine a component into an existing layer group -----

  function insertComponent(headIndex: number, mask: Mask, op: MaskOp) {
    const next = cloneRecipe(recipe)
    const res = insertLayerComponent(next.masks, headIndex, mask, op)
    if (!res) {
      notify(`A photo can carry ${MAX_MASKS} masks. Delete one to add another.`)
      return
    }
    next.masks = res.masks
    emit(next, `Add component: ${mask.name}`)
    setSelectedMask(res.newIndex)
  }

  function addComponent(headIndex: number, kind: AddKind, op: MaskOp) {
    if (kind === 'object') {
      if (recipe.masks.length >= MAX_MASKS) {
        notify(`A photo can carry ${MAX_MASKS} masks. Delete one to add another.`)
        return
      }
      setPendingComponent({ headIndex, op })
      activateTool('object')
      notify('Click an object in the photo to combine it into this layer.')
      return
    }
    if (kind === 'background') return
    if (recipe.masks.length >= MAX_MASKS) {
      notify(`A photo can carry ${MAX_MASKS} masks. Delete one to add another.`)
      return
    }
    if (kind === 'sky' || kind === 'subject' || kind === 'skin') {
      const side = getSide()
      if (!side) { notify('This mask needs WebGL2, which is unavailable.'); return }
      try {
        syncSide(side)
        const mask = side.addAutoMask(kind)
        if (!mask) {
          notify(kind === 'sky' ? 'No sky found in this photo'
            : kind === 'subject' ? 'No clear subject found in this photo'
              : 'No skin tones found in this photo')
          return
        }
        insertComponent(headIndex, mask, op)
        notify(`${mask.name} combined into the layer`)
      } catch (error) {
        notify('The mask could not be computed: ' + errText(error))
      }
      return
    }
    // brush / linear / radial / lum / colour / layer
    const mask = kind === 'brush'
      ? newMask('brush', { raster: new Uint8Array(MASK_RES * MASK_RES) })
      : newMask(kind)
    insertComponent(headIndex, mask, op)
    if (kind === 'brush') {
      if (tool !== 'brush') {
        setTool('brush')
        notify(toolHint('brush'))
      }
    } else {
      notify(`${mask.name} combined into the layer`)
    }
  }

  // ----- selected mask helpers -----

  function recomputeMask() {
    if (!selected || (selected.type !== 'sky' && selected.type !== 'subject')) return
    const kind = selected.type
    const side = getSide()
    if (!side) { notify('This mask needs WebGL2, which is unavailable.'); return }
    try {
      const r = side.detectMask(kind, { feather: selected.feather ?? 15 })
      if (r.cover < 0.01) {
        notify(kind === 'sky' ? 'No sky found in this photo' : 'No clear subject found in this photo')
        return
      }
      const name = selected.name
      patchMask(m => { m.raster = r.raster }, `${name} recomputed`)
      notify(`${name} recomputed`)
    } catch (error) {
      notify('The mask could not be recomputed: ' + errText(error))
    }
  }

  function refineEdge() {
    if (!selected?.raster) return
    const side = getSide()
    if (!side) { notify('Refining the edge needs WebGL2, which is unavailable.'); return }
    const name = selected.name
    try {
      const base = side.refineMask(selected.base ?? selected.raster)
      patchMask(m => {
        m.base = base
        setMaskEdge(m, m.edgeShift ?? 0, m.edgeFeather ?? 0)
        m.refined = true
      }, 'Refine edge: ' + name)
      notify(`${name} edge refined`)
    } catch (error) {
      notify('The edge could not be refined: ' + errText(error))
    }
  }

  // Edge feather / shift, recomputed non-destructively from the mask's base.
  function applyMaskEdge(shift: number, feather: number, preview = false) {
    if (cur < 0) return
    const src = recipe.masks[cur]
    if (!src?.raster) return
    const next = cloneRecipe(recipe)
    const mask = next.masks[cur]
    if (!mask?.raster) return
    if (!mask.base) mask.base = mask.raster.slice()
    try {
      setMaskEdge(mask, shift, feather)
      emit(next, `${src.name} edge`, preview)
    } catch (error) {
      notify('The edge could not be adjusted: ' + errText(error))
    }
  }

  // Sky / subject feather: recompute the detection at the new feather.
  function setDetectedFeather(v: number) {
    if (!selected) return
    const name = selected.name
    if (selected.type !== 'sky' && selected.type !== 'subject') return
    const kind = selected.type
    const side = getSide()
    if (!side) { patchMask(x => { x.feather = v }, `${name} edge feather`); return }
    try {
      const r = side.detectMask(kind, { feather: v })
      if (r.cover < 0.01) {
        notify(kind === 'sky' ? 'No sky found in this photo' : 'No clear subject found in this photo')
        return
      }
      patchMask(x => { x.feather = v; x.raster = r.raster }, `${name} recomputed`)
      notify(`${name} recomputed with feather ${v}`)
    } catch (error) {
      notify('The mask could not be recomputed: ' + errText(error))
    }
  }

  // ----- retouch points -----

  function srcUV(u: number, v: number): [number, number] {
    const [x, y] = m3ap(geoMatrix(image.source, recipe.geo), u, v)
    return [x, y]
  }

  function brushPoint(src: [number, number]) {
    const next = cloneRecipe(recipe)
    const mask = cur >= 0 ? next.masks[cur] : undefined
    if (!mask || mask.type !== 'brush') {
      notify('Select or add a Brush mask to paint.')
      return
    }
    const raster = new Uint8Array(mask.raster ?? new Uint8Array(MASK_RES * MASK_RES))
    if (!stampBrush(raster, image.source, src, brush)) return
    mask.raster = raster
    if (mask.base) {
      mask.base = raster
      mask.edgeShift = 0
      mask.edgeFeather = 0
    }
    const label = brush.erase ? 'Brush erase' : 'Brush stroke'
    const s = stroke.current
    change(next, label, true)
    s.latest = next
    s.label = label
    if (s.timer) clearTimeout(s.timer)
    const epoch = s.epoch
    s.timer = setTimeout(() => {
      s.timer = undefined
      if (s.epoch !== epoch || !s.latest) return
      const latest = s.latest
      s.latest = null
      changeRef.current(latest, s.label)
    }, 380)
  }

  function healPoint(src: [number, number], mode: 'heal' | 'clone') {
    const list = recipe.spots ?? []
    const hit = list.findIndex(o => Math.hypot((o.x - src[0]) * aspect, o.y - src[1]) < o.r)
    if (hit >= 0) {
      const next = cloneRecipe(recipe)
      next.spots = list.filter((_, i) => i !== hit)
      emit(next, 'Heal spot removed')
      notify('Spot removed')
      return
    }
    if (list.some(o => Math.hypot((o.x + o.dx - src[0]) * aspect, o.y + o.dy - src[1]) < o.r)) {
      notify('That is a spot’s source patch — click the blemish circle to remove the spot.')
      return
    }
    if (src[0] < 0 || src[0] > 1 || src[1] < 0 || src[1] > 1) return
    if (list.length >= MAX_SPOTS) {
      notify(`That is ${MAX_SPOTS} spots, the limit. Remove one to add another.`)
      return
    }
    const rr = healSize / 100
    const found = healSource(image.grid, aspect, src[0], src[1], rr)
    const spot: Spot = { x: src[0], y: src[1], r: rr, dx: found.dx, dy: found.dy, g: found.g }
    if (mode === 'clone') { spot.c = 1; spot.g = 1 }
    const next = cloneRecipe(recipe)
    next.spots = [...list, spot]
    emit(next, mode === 'clone' ? 'Clone spot' : 'Heal spot')
    notify(`${mode === 'clone' ? 'Clone' : 'Heal'} spot added (${next.spots.length}/${MAX_SPOTS})`)
  }

  function objectPoint(u: number, v: number) {
    if (recipe.masks.length >= MAX_MASKS) {
      notify(`A photo can carry ${MAX_MASKS} masks. Delete one to add another.`)
      return
    }
    const side = getSide()
    if (!side) { notify('Object selection needs WebGL2, which is unavailable.'); return }
    try {
      syncSide(side)
      const mask = side.selectObject(u, v)
      if (!mask) { notify('Nothing clear to select there — try clicking the object itself.'); return }
      const next = cloneRecipe(recipe)
      if (pendingComponent) {
        const res = insertLayerComponent(next.masks, pendingComponent.headIndex, mask, pendingComponent.op)
        setPendingComponent(null)
        if (!res) {
          notify(`A photo can carry ${MAX_MASKS} masks. Delete one to add another.`)
          return
        }
        next.masks = res.masks
        emit(next, `Add component: ${mask.name}`)
        setSelectedMask(res.newIndex)
        notify(`${mask.name} combined into the layer: ${Math.round(maskCover(mask.raster) * 100)}% of the frame.`)
        return
      }
      next.masks.push(mask)
      emit(next, 'Add mask: ' + mask.name)
      setSelectedMask(next.masks.length - 1)
      notify(`${mask.name} selected: ${Math.round(maskCover(mask.raster) * 100)}% of the frame, edges refined.`)
    } catch (error) {
      notify('Object selection failed: ' + errText(error))
    }
  }

  function pickPoint(src: [number, number]) {
    const c = proxyColorAt(image.grid, src)
    if (!c) return
    if (selected?.type === 'color') {
      const lab = oklab(toLin(c[0] / 255), toLin(c[1] / 255), toLin(c[2] / 255))
      patchMask(m => { m.lab = [lab[0], lab[1], lab[2]] }, 'Color range picked')
      notify(`Color range picked for ${selected.name}`)
    } else {
      const [t, ti] = wbFromColor(c[0], c[1], c[2])
      patch(r => { r.temp = t; r.tint = ti }, 'White balance from picked neutral')
      notify(`White balance: temp ${t > 0 ? '+' : ''}${t}, tint ${ti > 0 ? '+' : ''}${ti}`)
    }
    setTool('view')
  }

  function handlePoint(u: number, v: number) {
    if (tool === 'view') return
    if (tool === 'object') { objectPoint(u, v); return }
    const src = srcUV(u, v)
    if (tool === 'brush') brushPoint(src)
    else if (tool === 'heal' || tool === 'clone') healPoint(src, tool)
    else if (tool === 'eyedropper') pickPoint(src)
  }

  // ----- histogram of the edited frame, rendered on the side session -----

  const paintScope = useCallback(() => {
    const cv = histRef.current
    if (!cv) return
    const rect = cv.getBoundingClientRect()
    if (rect.width < 4 || rect.height < 4) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const W = Math.max(4, Math.round(rect.width * dpr)), H = Math.max(4, Math.round(rect.height * dpr))
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
    const x = cv.getContext('2d')
    if (!x) return
    const s = scope.current
    x.fillStyle = '#161310'
    x.fillRect(0, 0, W, H)
    x.strokeStyle = 'rgba(255,244,224,.08)'
    x.lineWidth = 1
    x.beginPath()
    for (let i = 1; i < 4; i++) {
      const p = Math.round(W * i / 4) + 0.5
      x.moveTo(p, 0); x.lineTo(p, H)
    }
    x.stroke()
    let mx = 1
    for (let i = 2; i < 254; i++) mx = Math.max(mx, s.r[i], s.g[i], s.b[i])
    mx *= 1.08
    const top = 5 * dpr
    const drawH = (h: Uint32Array, col: string) => {
      x.fillStyle = col
      x.beginPath(); x.moveTo(0, H)
      for (let i = 0; i < 256; i++) x.lineTo(i / 255 * W, H - Math.min(1, Math.sqrt(h[i] / mx)) * (H - top))
      x.lineTo(W, H); x.fill()
    }
    x.globalCompositeOperation = 'lighter'
    drawH(s.r, 'rgb(150,58,44)')
    drawH(s.g, 'rgb(52,116,66)')
    drawH(s.b, 'rgb(58,80,146)')
    x.globalCompositeOperation = 'source-over'
    x.strokeStyle = 'rgba(255,246,228,.72)'
    x.lineWidth = Math.max(1, 1.25 * dpr)
    x.beginPath()
    for (let i = 0; i < 256; i++) {
      const y = H - Math.min(1, Math.sqrt(s.l[i] / mx)) * (H - top)
      const px = i / 255 * W
      if (i) x.lineTo(px, y); else x.moveTo(px, y)
    }
    x.stroke()
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      let px: Uint8Array | undefined
      if (!image.cpu) {
        const side = getSide()
        if (side) {
          try {
            Object.assign(side.recipe, cloneRecipe(recipe))
            const [ow, oh] = outSize(image.source, recipe.geo)
            const scale = Math.min(1, 260 / Math.max(ow, oh))
            const w = Math.max(1, Math.round(ow * scale)), h = Math.max(1, Math.round(oh * scale))
            px = side.renderGL(w, h, { scale, sel: -1, seed: 0 })
          } catch {
            px = undefined
          }
        }
      }
      const data = px ?? image.grid.px
      const s = scope.current
      s.r.fill(0); s.g.fill(0); s.b.fill(0); s.l.fill(0)
      s.n = Math.max(1, data.length / 4); s.cl = 0; s.ch = 0; s.ready = true
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2]
        s.r[r]++; s.g[g]++; s.b[b]++
        s.l[(r * 54 + g * 183 + b * 19) >> 8]++
        if (r >= 254 || g >= 254 || b >= 254) s.ch++
        if (r <= 1 && g <= 1 && b <= 1) s.cl++
      }
      paintScope()
      setClip({ sh: s.cl / s.n > 0.002, hi: s.ch / s.n > 0.002 })
      setScopeV(v => v + 1)
    }, 190)
    return () => clearTimeout(timer)
  }, [recipe, image, getSide, paintScope])

  useEffect(() => {
    const cv = histRef.current
    if (!cv || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => paintScope())
    ro.observe(cv)
    return () => ro.disconnect()
  }, [paintScope])

  // ----- effects: refs, point consumption, per-image reset -----

  useEffect(() => { changeRef.current = change })
  useEffect(() => { pointRef.current = handlePoint })

  useEffect(() => {
    if (!point) return
    if (point.seq === lastSeq.current) return
    lastSeq.current = point.seq
    pointRef.current(point.u, point.v)
  }, [point])

  // Per-image reset only: runs when the opened photo changes, never on edits.
  useEffect(() => {
    lastSeq.current = -1
    setSelectedMask(-1)
    setPendingComponent(null)
    cancelStroke()
    return () => {
      cancelStroke()
      try { sideRef.current?.session.dispose() } catch { /* best effort */ }
      sideRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, cancelStroke])

  useEffect(() => {
    if (tool !== 'brush') flushStroke()
  }, [tool, flushStroke])

  // ----- contextual tool card -----

  function renderContext() {
    if (tool === 'brush') {
      return (
        <div className="pro-context">
          <div className="pro-context-head">
            <Brush aria-hidden="true" /><span>Brush</span>
            <span className="pro-spacer" />
            <Chip pressed={brush.erase} onPressedChange={on => setBrush(b => ({ ...b, erase: on }))}>
              <Eraser aria-hidden="true" />{brush.erase ? 'Erasing' : 'Erase'}
            </Chip>
          </div>
          <Slider label="Size" value={brush.size} min={1} max={60} defaultValue={12}
            onPreview={v => setBrush(b => ({ ...b, size: v }))} onCommit={v => setBrush(b => ({ ...b, size: v }))} />
          <Slider label="Feather" value={brush.feather} min={0} max={100} defaultValue={60}
            onPreview={v => setBrush(b => ({ ...b, feather: v }))} onCommit={v => setBrush(b => ({ ...b, feather: v }))} />
          <Slider label="Flow" value={brush.flow} min={5} max={100} defaultValue={70}
            onPreview={v => setBrush(b => ({ ...b, flow: v }))} onCommit={v => setBrush(b => ({ ...b, flow: v }))} />
          <Note>{brush.erase
            ? 'Drag on the photo to erase from the selected brush mask.'
            : 'Drag on the photo to paint the selected brush mask.'}</Note>
        </div>
      )
    }
    if (tool === 'heal' || tool === 'clone') {
      const mode = tool === 'clone' ? 'clone' : 'heal'
      return (
        <div className="pro-context">
          <div className="pro-context-head">
            {mode === 'clone' ? <Stamp aria-hidden="true" /> : <Bandage aria-hidden="true" />}<span>Retouch</span>
            <span className="pro-spacer" />
            <span className="ui-count">{spots.length}/{MAX_SPOTS}</span>
          </div>
          <SegmentedControl value={mode} aria-label="Retouch mode"
            onValueChange={v => { if (v === 'heal' || v === 'clone') setTool(v) }}>
            <SegmentedControlIndicator />
            <SegmentedControlItem value="heal">Heal</SegmentedControlItem>
            <SegmentedControlItem value="clone">Clone</SegmentedControlItem>
          </SegmentedControl>
          <Slider label="Spot size" value={healSize} min={0.6} max={8} step={0.1} format={fmtFor(0.6, 8, 1)} defaultValue={2.2}
            onPreview={v => setHealSize(v)} onCommit={v => setHealSize(v)} />
          {spots.length > 0 && (
            <Button size="sm" onClick={() => { patch(r => { r.spots = [] }, 'Heal spots cleared'); notify('Heal spots cleared') }}>
              Clear all spots
            </Button>
          )}
          <Note>Click a blemish to {mode} it; click a spot again to remove it.</Note>
        </div>
      )
    }
    if (tool === 'object') {
      return (
        <div className="pro-context">
          <div className="pro-context-head"><Target aria-hidden="true" /><span>Select object</span></div>
          <Note>{pendingComponent
            ? 'Click an object in the photo: it will be combined into the selected layer. Press × on the layer card to cancel.'
            : 'Click an object in the photo: the selection grows out to its edges and is refined.'}</Note>
        </div>
      )
    }
    if (tool === 'eyedropper') {
      return (
        <div className="pro-context">
          <div className="pro-context-head"><Pipette aria-hidden="true" /><span>Picker</span></div>
          <Note>{selected?.type === 'color'
            ? `Click the color in the photo to select it for “${selected.name}”.`
            : 'Click something that should be neutral grey to set white balance.'}</Note>
        </div>
      )
    }
    return null
  }

  // ----- color tab: HSL mixer + 3-way grading -----

  function renderColourTab() {
    return (
      <div className="pro-section pro-stack">
        <div className="pro-section">
          <SectionTitle aside={
            <Button size="sm" variant="ghost" onClick={() => {
              patch(r => { r.hsl = Array.from({ length: 8 }, () => [0, 0, 0] as [number, number, number]) }, 'Color mixer reset')
              notify('Color mixer reset')
            }}>Reset</Button>
          }>Color mixer</SectionTitle>
          <SegmentedControl value={String(hslMode)} aria-label="Color mixer channel"
            onValueChange={v => { if (v != null) setHslMode(Number(v)) }}>
            <SegmentedControlIndicator />
            <SegmentedControlItem value="0">Hue</SegmentedControlItem>
            <SegmentedControlItem value="1">Saturation</SegmentedControlItem>
            <SegmentedControlItem value="2">Luminance</SegmentedControlItem>
          </SegmentedControl>
          {BANDS.map(([band, hue], i) => (
            <Slider key={band} label={band} value={recipe.hsl[i]?.[hslMode] ?? 0} min={-100} max={100}
              gradient={hslGrad(hue, hslMode)} format={fmtSigned}
              onPreview={v => patch(r => { r.hsl[i][hslMode] = v }, `${band} ${HSL_MODES[hslMode]}`, true)}
              onCommit={v => patch(r => { r.hsl[i][hslMode] = v }, `${band} ${HSL_MODES[hslMode]}`)} />
          ))}
        </div>

        <div className="pro-section">
          <SectionTitle aside={
            <Button size="sm" variant="ghost" onClick={() => {
              patch(r => { r.grade = { sh: [0, 0, 0], mid: [0, 0, 0], hi: [0, 0, 0], blend: 50, balance: 0 } }, 'Color grading reset')
              notify('Color grading reset')
            }}>Reset</Button>
          }>Color grading</SectionTitle>
          <div className="pro-wheels">
            {ZONES.map(([z, name]) => (
              <div className="pro-wheel-col" key={z}>
                <GradeWheel name={name} hue={recipe.grade[z][0]} sat={recipe.grade[z][1]}
                  onDrag={(h, s, preview) => patch(r => { r.grade[z] = [h, s, r.grade[z][2]] }, `${name} tint`, preview)}
                  onReset={() => {
                    patch(r => { r.grade[z] = [0, 0, r.grade[z][2]] }, `${name} tint reset`)
                    notify(`${name} tint reset`)
                  }} />
                <Slider compact label="Lum" ariaLabel={`${name} luminance`} value={recipe.grade[z][2]} min={-100} max={100} defaultValue={0} format={fmtSigned}
                  onPreview={v => patch(r => { r.grade[z] = [r.grade[z][0], r.grade[z][1], v] }, `${name} luminance`, true)}
                  onCommit={v => patch(r => { r.grade[z] = [r.grade[z][0], r.grade[z][1], v] }, `${name} luminance`)} />
              </div>
            ))}
          </div>
          <Note>Drag a wheel toward a hue to tint that tonal zone; double-click a wheel to reset it.</Note>
          <Slider label="Blending" value={recipe.grade.blend} min={0} max={100} defaultValue={50}
            onPreview={v => patch(r => { r.grade.blend = v }, 'Grading blending', true)}
            onCommit={v => patch(r => { r.grade.blend = v }, 'Grading blending')} />
          <Slider label="Balance" value={recipe.grade.balance} min={-100} max={100} defaultValue={0} format={fmtSigned}
            onPreview={v => patch(r => { r.grade.balance = v }, 'Grading balance', true)}
            onCommit={v => patch(r => { r.grade.balance = v }, 'Grading balance')} />
        </div>
      </div>
    )
  }

  // ----- curve tab -----

  function renderCurveTab() {
    const ch = curveCh
    return (
      <div className="pro-section">
        <SectionTitle aside={
            <Button size="sm" variant="ghost" onClick={() => {
            patch(r => { r.curve[ch] = [[0, 0], [1, 1]] }, `Tone curve ${CURVE_NAMES[ch]} reset`)
            notify(`${CURVE_NAMES[ch]} curve reset`)
          }}>Reset {CURVE_NAMES[ch]}</Button>
          }>Tone curve</SectionTitle>
        <SegmentedControl value={ch} aria-label="Curve channel"
          onValueChange={v => { if (v === 'rgb' || v === 'r' || v === 'g' || v === 'b') setCurveCh(v) }}>
          <SegmentedControlIndicator />
          <SegmentedControlItem value="rgb">RGB</SegmentedControlItem>
          <SegmentedControlItem value="r">Red</SegmentedControlItem>
          <SegmentedControlItem value="g">Green</SegmentedControlItem>
          <SegmentedControlItem value="b">Blue</SegmentedControlItem>
        </SegmentedControl>
        <CurveEditor recipe={recipe} channel={ch} histVersion={scopeV} getHist={getLumHist}
          onPreview={pts => patch(r => { r.curve[ch] = pts }, `Tone curve ${CURVE_NAMES[ch]}`, true)}
          onCommit={pts => patch(r => { r.curve[ch] = pts }, `Tone curve ${CURVE_NAMES[ch]}`)} />
        <Note>Click to add a point, drag to shape, double-click a point to remove it. The curve keeps the edit’s luminance histogram behind it.</Note>
        <Collapsible className="pro-fold">
          <CollapsibleTrigger className="pro-fold-trigger">
            <span>Parametric curve</span>
            <span className="pro-fold-meta">{PARAM_SLIDERS.some(([key]) => recipe[key] !== 0) || SPLIT_SLIDERS.some(([key, , , , def]) => recipe[key] !== def) ? 'custom' : ''}</span>
            <ChevronDown aria-hidden="true" />
          </CollapsibleTrigger>
          <CollapsiblePanel className="pro-fold-panel">
            {PARAM_SLIDERS.map(([key, label]) => (
              <Slider key={key} label={label} value={recipe[key]} min={-100} max={100} defaultValue={0} format={fmtSigned}
                onPreview={v => patch(r => { r[key] = v }, `Curve ${label.toLowerCase()}`, true)}
                onCommit={v => patch(r => { r[key] = v }, `Curve ${label.toLowerCase()}`)} />
            ))}
            {SPLIT_SLIDERS.map(([key, label, min, max, def]) => (
              <Slider key={key} label={label} value={recipe[key]} min={min} max={max} defaultValue={def}
                onPreview={v => patch(r => { r[key] = v }, `Curve ${label.toLowerCase()}`, true)}
                onCommit={v => patch(r => { r[key] = v }, `Curve ${label.toLowerCase()}`)} />
            ))}
          </CollapsiblePanel>
        </Collapsible>
      </div>
    )
  }

  return (
    <div className="pro-panel ui-panel">
      <div className="pro-tools" role="group" aria-label="Pro tools">
        {TOOLS.map(t => (
          <Toggle key={t.id} className="pro-tool" pressed={tool === t.id} aria-label={t.name} title={t.name}
            onPressedChange={pressed => { if (pressed) activateTool(t.id); else setTool('view') }}>
            <t.icon aria-hidden="true" /><span>{t.name}</span>
          </Toggle>
        ))}
      </div>

      {renderContext()}

      <section className="pro-scope" aria-label="Histogram">
        <canvas ref={histRef} className="pro-hist" role="img"
          aria-label={image.cpu ? 'Histogram of the source photo' : 'RGB and luminance histogram of the edit'} />
        <div className="pro-scope-foot">
          <span className="pro-clip" data-hot={clip.sh || undefined} title="More than 0.2% of pixels are clipped black">
            Shadows
            {clip.sh && <><TriangleAlert aria-hidden="true" /><span className="pro-sr"> (clipped)</span></>}
          </span>
          <span className="pro-scope-mid">{image.cpu ? 'Source histogram' : 'Histogram'}</span>
          <span className="pro-clip" data-hot={clip.hi || undefined} title="More than 0.2% of pixels are clipped white">
            Highlights
            {clip.hi && <><TriangleAlert aria-hidden="true" /><span className="pro-sr"> (clipped)</span></>}
          </span>
        </div>
      </section>

      <Tabs className="pro-tabs" value={tab}
        onValueChange={v => { if (v === 'masks' || v === 'colour' || v === 'curve' || v === 'history') setTab(v) }}>
        <TabsList aria-label="Pro panels">
          <TabsTab value="masks">Layers</TabsTab>
          <TabsTab value="colour">Color</TabsTab>
          <TabsTab value="curve">Curve</TabsTab>
          <TabsTab value="history">History</TabsTab>
        </TabsList>
        <TabsPanel value="masks">
          <LayersPanel
            {...layers}
            image={image}
            recipe={recipe}
            tool={tool}
            onPatch={patch}
            onActivateTool={activateTool}
            onAddLayerOrMask={addMaskOf}
            onAddComponent={addComponent}
            onRecomputeMask={recomputeMask}
            onRefineEdge={refineEdge}
            onApplyMaskEdge={applyMaskEdge}
            onSetDetectedFeather={setDetectedFeather}
            pendingComponent={pendingComponent}
            setPendingComponent={setPendingComponent}
          />
        </TabsPanel>
        <TabsPanel value="colour">{renderColourTab()}</TabsPanel>
        <TabsPanel value="curve">{renderCurveTab()}</TabsPanel>
        <TabsPanel value="history">
          <HistoryPanel recipe={recipe} photoName={photoName} emit={emit} notify={notify}
            history={history} snapshots={snapshots} versions={versions} />
        </TabsPanel>
      </Tabs>
    </div>
  )
}
