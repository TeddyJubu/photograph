import { invoke, isTauri } from '@tauri-apps/api/core'
import { useShortcutHint } from '@ui-sdk/react/shortcuts'
import {
  Blend, CircleHelp, Columns2, Contrast, Crop, Download, Flag, FolderOpen, Hand,
  History as HistoryIcon, Layers, Maximize, Minus, MousePointer2, PanelBottom, Plus, Redo2,
  RotateCcw, SlidersHorizontal, Sparkles, Star, Undo2, WandSparkles,
} from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent } from 'react'
import { fixRecipe } from '../../engine/analysis/enhance'
import { frameLayout } from '../../engine/frame'
import { outSize } from '../../engine/math/geometry'
import { effectiveMasksForView, parseLayerGroups } from '../../engine/model/layers'
import { newRecipe, type Recipe } from '../../engine/model/recipe'
import { openPhoto, preview, type MaskOverlayMode, type OpenPhoto } from '../../engine/open'
import { lerpP, rawOf } from '../../engine/replay'
import type { Photo } from '../../photos'
import {
  createVirtualCopy, deleteVirtualCopy, loadEdits, photoKey, remember, reopen,
  sidecarRecipe, versionsFor, writeSidecar,
} from '../../storage/edits'
import type { Entry } from '../../storage/library'
import type { AgentActivity } from '../assistant/activity'
import { playfulDirector } from '../playful/director'
import { PlayfulStage } from '../playful/PlayfulStage'
import type { StageBackend } from '../playful/renderer/backend'
import { describeChange } from '../playful/tokens'
import { Button, IconButton, Note, StudioBrand } from '../../ui'
import { Appearance } from '../../ui/Appearance'
import type { AdjustTab, ProProps, ProTab, Tool } from './contract'
import { CanvasOverlay, type CanvasBox } from './CanvasOverlay'
import { AgentScan } from './AgentScan'
import { SplitCompare } from './SplitCompare'
import { ExportSheet } from './ExportSheet'
import { Filmstrip } from './Filmstrip'
import { commit, historyOf, jump, move, toLocalEdits, type History } from './history'
import { Inspector } from './Inspector'
import { ProPanel } from './ProPanel'
import './viewer.css'

type Batch = { photos: Photo[]; index: number; select: (index: number) => void }
type PanelState = { pro: boolean; tab: ProTab }
type Loaded = { photo: Photo; image: OpenPhoto; state: History; panel?: PanelState }
const Assistant = lazy(async () => ({ default: (await import('../assistant/Assistant')).Assistant }))
function fileKind(photo: Photo) {
  const dot = photo.name.lastIndexOf('.')
  return dot > 0 ? photo.name.slice(dot + 1).toUpperCase().slice(0, 5) : 'FILE'
}

const TOOL_TITLES: Record<Tool, string> = {
  view: '',
  pan: 'Pan: drag the photo to move the view',
  brush: 'Brush: drag on the photo to paint the mask',
  heal: 'Heal: click a blemish to remove it',
  clone: 'Clone: click to copy a nearby patch',
  object: 'Object: click an object to select it',
  eyedropper: 'Picker: click the photo to sample a color',
}
function errText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export type StudioActions = { onBack: () => void; onOpen: () => void; onImport: () => void }

export function Viewer({ photos, onBack, onOpen, onImport }: { photos: Photo[] } & StudioActions) {
  const [index, select] = useState(0)
  const [items, setItems] = useState(photos)
  // Appending photos keeps the batch mounted: only the new suffix lands, so
  // live virtual copies created this session are not replaced.
  useEffect(() => {
    setItems(previous => photos.length > previous.length
      ? [...previous, ...photos.slice(previous.length)]
      : previous)
  }, [photos])
  const [loaded, setLoaded] = useState<Loaded>()
  const [error, setError] = useState('')
  // Histories are keyed by photo id (not Photo identity) so every version of a
  // photo — master and virtual copies — keeps its own undo stack.
  const histories = useRef(new Map<string, History>())
  const versionPanel = useRef<(PanelState & { photoId: string }) | null>(null)
  // Keep one playful WebGL2 backend across photo switches in the filmstrip.
  const playfulBackendRef = useRef<StageBackend | null>(null)
  useEffect(() => () => {
    playfulBackendRef.current?.dispose(true)
    playfulBackendRef.current = null
    playfulDirector.cancel()
  }, [])
  const photo = items[index]
  const replaceActive = useCallback((next: Photo, panel?: PanelState) => {
    versionPanel.current = panel ? { photoId: photoKey(next), ...panel } : null
    setItems(prev => {
      if (index >= prev.length) return prev
      const out = prev.slice()
      out[index] = next
      return out
    })
  }, [index])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let image: OpenPhoto | undefined
    setError('')
    setLoaded(undefined)
    void Promise.resolve().then(async () => {
      signal.throwIfAborted()
      image = await openPhoto(photo, signal)
      if (signal.aborted) return image.close()
      const state = histories.current.get(photoKey(photo)) ?? historyOf(await loadEdits(photo))
      const pending = versionPanel.current
      versionPanel.current = null
      const panel = pending?.photoId === photoKey(photo) ? pending : undefined
      if (!signal.aborted) setLoaded({ photo, image, state, panel })
    }).catch(reason => {
      if (signal.aborted) return
      image?.close()
      image = undefined
      setError(reason instanceof Error && reason.name === 'Error' ? reason.message :
        'Cannot open this photo. Check the file or reopen the original with Open photos.')
    })
    return () => { controller.abort(); image?.close() }
  }, [photo])
  if (!loaded || loaded.photo !== photo) return (
    <main className="opening">
      <p role={error ? 'alert' : 'status'}>{error || `Opening ${photo.name}…`}</p>
      {index > 0 && <Button onClick={() => select(index - 1)}>Previous photo</Button>}
      {index + 1 < items.length && <Button onClick={() => select(index + 1)}>Next photo</Button>}
    </main>
  )
  return <Editor key={photoKey(photo)} photo={loaded.photo} image={loaded.image} state={loaded.state}
    photos={items} index={index} select={select}
    initialPro={loaded.panel?.pro} initialProTab={loaded.panel?.tab}
    playfulBackendRef={playfulBackendRef} actions={{ onBack, onOpen, onImport }}
    cache={state => histories.current.set(photoKey(photo), state)} onOpenVersion={replaceActive} />
}

function thumbnail(canvas: HTMLCanvasElement) {
  if (!canvas.width || !canvas.height) return
  const x = document.createElement('canvas').getContext('2d')!
  const k = Math.min(1, 300 / Math.max(canvas.width, canvas.height))
  x.canvas.width = Math.max(1, Math.round(k * canvas.width))
  x.canvas.height = Math.max(1, Math.round(k * canvas.height))
  x.drawImage(canvas, 0, 0, x.canvas.width, x.canvas.height)
  return new Promise<Blob | undefined>(resolve => x.canvas.toBlob(blob => resolve(blob ?? undefined), 'image/jpeg', 0.8))
}

function Editor({
  photo, image, state, cache, photos, index, select, onOpenVersion, initialPro = false, initialProTab = 'masks', playfulBackendRef, actions,
}: Loaded & Batch & {
  cache: (s: History) => void
  onOpenVersion: (photo: Photo, panel?: { pro: boolean; tab: ProTab }) => void
  initialPro?: boolean
  initialProTab?: ProTab
  playfulBackendRef: MutableRefObject<StageBackend | null>
  actions: StudioActions
}) {
  const { onBack, onOpen, onImport } = actions
  const [history, setHistory] = useState(state)
  const currentHistory = useRef(history)
  currentHistory.current = history
  const [draft, setDraft] = useState<Recipe>()
  const [message, notify] = useState('')
  const [pro, setPro] = useState(initialPro)
  const [proTab, setProTab] = useState<ProTab>(initialProTab)
  const [selectedMask, setSelectedMask] = useState(-1)
  const [overlayMode, setOverlayMode] = useState<MaskOverlayMode>('off')
  const [layersBypassed, setLayersBypassed] = useState(false)
  const [soloLayer, setSoloLayer] = useState(false)
  const [assist, setAssist] = useState(!initialPro)
  const [adjustTab, setAdjustTab] = useState<AdjustTab>('light')
  const [tool, setTool] = useState<Tool>('view')
  const [agent, setAgent] = useState<AgentActivity>()
  const [point, setPoint] = useState<ProProps['point']>(null)
  const [brushCursor, setBrushCursor] = useState({ size: 12, feather: 60, erase: false })
  const [dark, setDark] = useState(false)
  // null fits the window; a number is display scale relative to the rendered bitmap.
  const [scale, setScale] = useState<number | null>(null)
  const zoom = scale !== null
  const [compare, setCompare] = useState(false)
  const [split, setSplit] = useState(false)
  const divider = useRef(50)
  const [exporting, setExporting] = useState(false)
  const [boost, setBoost] = useState<{ base: Recipe; result: Recipe; value: number }>()
  const [ready, setReady] = useState(false)
  const [renderTick, setRenderTick] = useState(0)
  const [focus, setFocus] = useState(false)
  const [filmOpen, setFilmOpen] = useState(() => typeof innerWidth === 'undefined' || innerWidth > 720)
  const helpRef = useRef<HTMLDialogElement>(null)
  const [failed, setFailed] = useState('')
  const [saveError, setSaveError] = useState(false)
  const [restored, redraw] = useState(0)
  const [versionInfo, setVersionInfo] = useState<{ masterId: string; versions: Entry[] }>(
    () => ({ masterId: photoKey(photo), versions: [] }),
  )
  const { masterId, versions } = versionInfo
  const currentEntryId = photoKey(photo)
  const [canvasBox, setCanvasBox] = useState<CanvasBox | null>(null)
  const [pointerUv, setPointerUv] = useState<{ u: number; v: number } | null>(null)
  const [playfulBench, setPlayfulBench] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const mat = useRef<HTMLDivElement>(null)
  const matHost = useRef<HTMLDivElement>(null)
  const beforeCanvas = useRef<HTMLCanvasElement>(null)
  const lastEdit = useRef<HTMLCanvasElement | null>(null)
  const steering = useRef<{
    x: number; y: number; start: Recipe; latest?: Recipe
    pan?: boolean; left?: number; top?: number
  } | null>(null)
  const lastAgentTarget = useRef<{ u: number; v: number } | undefined>(undefined)
  const recipe = draft ?? history.recipe
  const { source } = image
  const steps = history.steps.slice(0, history.cursor + 1)
  const edited = history.cursor > 0 && steps.at(-1)?.label !== 'Reset'
  const undoHint = useShortcutHint('mod+z')
  const redoHint = useShortcutHint('mod+shift+z')
  const exportHint = useShortcutHint('mod+e')
  const layerCount = parseLayerGroups(recipe.masks).length

  useEffect(() => {
    if (!ready || !isTauri()) return
    const frame = requestAnimationFrame(() => void invoke('first_paint', { stage: 'photo' }))
    return () => cancelAnimationFrame(frame)
  }, [ready])

  function save(next: History) {
    cache(next)
    setHistory(next)
    setDraft(undefined)
  }
  function change(next: Recipe, label: string, temporary = false) {
    setBoost(undefined)
    if (temporary) setDraft(next)
    else {
      save(commit(history, next, label))
      if (label === 'Reset' || label === 'Load sidecar') return playfulDirector.cancel()
      if (!playfulDirector.getSnapshot().active) return
      const edits = describeChange(history.recipe, next)
      const lead = edits[0]
      // Ignore fine nudges, brush strokes and look steering. Never animate a draft.
      if (lead && (next.look !== history.recipe.look || next.masks.length > history.recipe.masks.length ||
        next.spots.length > history.recipe.spots.length || lead.kind === 'geo' ||
        (lead.kind !== 'look' && Math.abs(lead.rawDelta) >= (lead.kind === 'exposure' ? 0.3 : 12)))) {
        playfulDirector.playEdit(edits)
      } else if (playfulDirector.getSnapshot().lead) playfulDirector.cancel()
    }
  }
  useEffect(() => () => playfulDirector.cancel(), [])
  const handleActivity = useCallback((next?: AgentActivity) => {
    setAgent(next)
    playfulDirector.setRun(next ?? null)
  }, [])
  const handleCue = useCallback((next?: Recipe) => {
    if (!playfulDirector.getSnapshot().active) return
    const edits = next ? describeChange(currentHistory.current.recipe, next, { target: lastAgentTarget.current }) : []
    if (edits.length) playfulDirector.cue(edits)
    else playfulDirector.cancelCue()
  }, [])
  const handleSelect = useCallback((info: { u: number; v: number; kind?: string } | null) => {
    if (!info) {
      lastAgentTarget.current = undefined
      return
    }
    lastAgentTarget.current = { u: info.u, v: info.v }
    playfulDirector.playSelect(info)
  }, [])
  const handleOutcome = useCallback((outcome: 'done' | 'error' | 'stopped') => {
    if (outcome === 'error') playfulDirector.triggerErrorBeat()
  }, [])
  function applyAssistant(next: Recipe, label: string) {
    const prev = currentHistory.current.recipe
    const target = lastAgentTarget.current
    setBoost(undefined)
    save(commit(history, next, label))
    const edits = describeChange(prev, next, { target })
    if (edits.length) playfulDirector.playEdit(edits)
    else playfulDirector.cancelCue()
    lastAgentTarget.current = undefined
  }
  function undo(delta: number) {
    const next = move(history, delta)
    if (next === history) return
    playfulDirector.cancel()
    setBoost(undefined)
    const step = delta < 0 ? history.steps[history.cursor] : next.steps[next.cursor]
    notify(`${delta < 0 ? 'Undo' : 'Redo'}: ${step.label}`)
    save(next)
  }
  function jumpHistoryTo(stepIndex: number) {
    const step = history.steps[stepIndex]
    if (!step || stepIndex === history.cursor) return
    const next = jump(history, stepIndex)
    if (next === history) return
    playfulDirector.cancel()
    setBoost(undefined)
    save(next)
    notify(`History: ${step.label}`)
  }
  function enhance() {
    const base = history.recipe
    const { p, caption } = fixRecipe(image.grid, base)
    const result = { ...p, frame: base.frame, text: base.text,
      masks: base.masks.length ? base.masks : p.masks }
    setBoost({ base, result, value: 100 })
    save(commit(history, result, 'Enhance'))
    notify(caption)
    playfulDirector.playEdit(describeChange(base, result))
  }
  function setIntensity(value: number, temporary = false) {
    if (!boost) return
    setBoost({ ...boost, value })
    const next = value === 0 ? boost.base : lerpP(boost.base, boost.result, value / 100)
    if (temporary) setDraft(next)
    else save(commit(history, next, 'Enhance intensity'))
  }
  function rate(rating: number, flag: number) { save({ ...history, rating, flag }) }
  function resetCanvasInteraction() {
    setTool('view')
    setPoint(null)
    setDraft(undefined)
  }
  function showAdjust(tab = adjustTab) {
    resetCanvasInteraction()
    setPro(false)
    setAssist(false)
    setAdjustTab(tab)
  }
  function showAssistant() {
    if (assist) return
    resetCanvasInteraction()
    setPro(false)
    setAssist(true)
  }
  function showPro(tab: ProTab = 'masks') {
    resetCanvasInteraction()
    setAssist(false)
    setPro(true)
    setProTab(tab)
  }
  function openLayers() {
    showPro('masks')
  }
  // Scale the rendered bitmap; fit scale comes from the measured canvas box.
  function fitScale() {
    const cv = canvas.current
    return cv && canvasBox ? canvasBox.width / cv.width : 1
  }
  function zoomBy(factor: number) {
    setScale(current => Math.min(4, Math.max(0.05, (current ?? fitScale()) * factor)))
  }

  useEffect(() => {
    if (!message) return
    const timeout = setTimeout(() => notify(''), 3500)
    return () => clearTimeout(timeout)
  }, [message])

  // Keep the selected mask index inside the current mask list.
  useEffect(() => {
    setSelectedMask(current => current >= recipe.masks.length ? -1 : current)
  }, [recipe.masks.length])

  useEffect(() => {
    if (tool !== 'brush') setPointerUv(null)
  }, [tool])

  // ----- virtual copies: version list, creation, switching, deletion -----

  const refreshVersions = useCallback(async () => {
    try {
      const v = await versionsFor(photo)
      setVersionInfo({ masterId: v.masterId, versions: v.versions })
    } catch {
      /* keep the last known version list */
    }
  }, [photo])

  useEffect(() => {
    void refreshVersions()
    const onStored = () => { void refreshVersions() }
    window.addEventListener('photograph:stored', onStored)
    return () => window.removeEventListener('photograph:stored', onStored)
  }, [refreshVersions])

  async function handleCreateVirtualCopy() {
    let thumb: Blob | undefined
    const target = lastEdit.current ?? canvas.current
    if (target && target.width && target.height) {
      try { thumb = await thumbnail(target) } catch { thumb = undefined }
    }
    try {
      const { photo: copyPhoto, entry } = await createVirtualCopy(photo, toLocalEdits(history), thumb)
      notify(`Created virtual copy: ${entry.name}`)
      await refreshVersions()
      onOpenVersion(copyPhoto, { pro, tab: proTab })
    } catch (error) {
      notify(error instanceof Error && error.message ? error.message : 'Could not create the virtual copy.')
    }
  }

  async function handleSwitchVersion(entry: Entry) {
    try {
      onOpenVersion(await reopen(entry), { pro, tab: proTab })
    } catch (error) {
      notify(error instanceof Error && error.message ? error.message
        : 'Open the original photo to reconnect these edits.')
    }
  }

  async function handleDeleteVirtualCopy(id: string) {
    try {
      // Resolve the master before deleting: once the current copy's entry is
      // gone, versionsFor(photo) can no longer follow its vcOf link back.
      const master = versions.find(v => v.id === masterId) ?? versions.find(v => !v.vcOf)
      await deleteVirtualCopy(id)
      notify('Virtual copy deleted')
      if (id !== currentEntryId) {
        await refreshVersions()
        return
      }
      if (master) {
        try { onOpenVersion(await reopen(master), { pro, tab: proTab }) } catch { /* stay on the current view */ }
      }
    } catch (error) {
      notify(error instanceof Error && error.message ? error.message : 'Could not delete the virtual copy.')
    }
  }

  // ----- canvas geometry for the on-canvas overlay -----

  const updateCanvasBox = useCallback(() => {
    const cv = canvas.current
    const frame = mat.current
    if (!cv || !frame) return
    const c = cv.getBoundingClientRect()
    const m = frame.getBoundingClientRect()
    if (!c.width || !c.height) return
    const next: CanvasBox = {
      left: Math.round((c.left - m.left + frame.scrollLeft) * 10) / 10,
      top: Math.round((c.top - m.top + frame.scrollTop) * 10) / 10,
      width: Math.round(c.width * 10) / 10,
      height: Math.round(c.height * 10) / 10,
    }
    setCanvasBox(prev =>
      prev && prev.left === next.left && prev.top === next.top
        && prev.width === next.width && prev.height === next.height ? prev : next)
  }, [])

  useEffect(() => {
    const cv = canvas.current
    const frame = mat.current
    if (!cv || !frame || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => updateCanvasBox())
    ro.observe(cv)
    ro.observe(frame)
    return () => ro.disconnect()
  }, [updateCanvasBox, ready, restored, image])

  // Layers bypass / solo change what the preview shows, never the saved recipe.
  const soloHeadIndex = soloLayer && selectedMask >= 0 ? selectedMask : null
  const viewRecipe = useMemo(() => (
    layersBypassed || soloHeadIndex !== null
      ? { ...recipe, masks: effectiveMasksForView(recipe.masks, {
          bypassAll: layersBypassed,
          soloHeadIndex,
        }) }
      : recipe
  ), [recipe, layersBypassed, soloHeadIndex])

  // Readback is async now, so renders can overlap. The last queued preview job.
  const inflight = useRef<Promise<void>>(Promise.resolve())
  useEffect(() => {
    let stale = false
    const id = requestAnimationFrame(() => {
      const prev = inflight.current
      const job = (async () => {
        // Latest wins: one render on the GPU at a time; superseded ones never start.
        await prev
        if (stale) return
        const p = tool === 'view' ? viewRecipe : { ...viewRecipe, frame: newRecipe().frame, text: [] }
        const edge = zoom ? Math.max(source.w, source.h) : 1440
        const before = compare || split
          ? await preview(image, { ...rawOf(p), frame: p.frame, text: p.text }, edge) : null
        if (stale) return
        // Copy the unedited render out now: the next preview may reuse its buffer.
        const slot = split && !compare ? beforeCanvas.current : null
        if (slot && before) {
          slot.width = before.width; slot.height = before.height
          slot.getContext('2d')!.drawImage(before, 0, 0)
        }
        const after = compare && before ? before : await preview(image, p, edge, {
          selectedMask: pro ? selectedMask : -1,
          overlay: pro && !compare ? overlayMode : 'off',
        })
        if (stale) return
        // Never bake the rubylith overlay, a bypass or a solo view into the saved thumbnail.
        if (!compare && !draft && tool === 'view' && overlayMode === 'off' && !layersBypassed && !soloLayer) {
          lastEdit.current = after
        }
        const target = canvas.current!
        target.width = after.width; target.height = after.height
        const x = target.getContext('2d')!
        x.drawImage(after, 0, 0)
        setReady(true)
        setFailed('')
        updateCanvasBox()
        setRenderTick(tick => tick + 1)
      })().catch(reason => { if (!stale) setFailed(String(reason)) })
      inflight.current = job
    })
    return () => { stale = true; cancelAnimationFrame(id) }
  }, [recipe, draft, tool, zoom, compare, split, source, image, restored,
    viewRecipe, overlayMode, layersBypassed, soloLayer, selectedMask, pro, updateCanvasBox])

  const retry = useCallback(() => redraw(n => n + 1), [])
  useEffect(() => {
    image.context.addEventListener('webglcontextrestored', retry)
    return () => image.context.removeEventListener('webglcontextrestored', retry)
  }, [image, retry])

  useEffect(() => {
    if (history === state) return
    let saved = false
    const target = canvas.current!
    const persist = () => {
      if (saved) return
      saved = true
      // The full history and cursor persist with the edits so undo survives reloads.
      void remember(photo, toLocalEdits(history), thumbnail(lastEdit.current ?? target))
        .then(() => setSaveError(false), () => setSaveError(true))
    }
    const timer = setTimeout(persist, 350)
    return () => { clearTimeout(timer); persist() }
  }, [history, photo, state])

  useEffect(() => {
    async function copyImage() {
      try {
        const [w, h] = outSize(source, history.recipe.geo)
        const layout = frameLayout(w, h, history.recipe.frame)
        // Leave rounding room for the outer mat inside the native 4096 px limit.
        const edge = layout ? Math.min(2560, Math.floor(4092 * Math.max(w, h) / Math.max(layout.W, layout.H))) : 2560
        const output = await preview(image, history.recipe, edge)
        const png = await new Promise<Blob>((resolve, reject) => output.toBlob(
          blob => blob ? resolve(blob) : reject(new Error('Cannot encode image')), 'image/png'))
        if (isTauri()) await invoke('copy_image', await png.arrayBuffer())
        else await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
        notify('Edited image copied')
      } catch { notify('Could not copy the edited image. Try Export instead.') }
    }
    function command(event: Event) {
      if (exporting) return
      switch ((event as CustomEvent<string>).detail) {
        case 'load-sidecar':
          void sidecarRecipe(photo).then(next => {
            if (currentHistory.current !== history) return notify('Edits changed. Load the sidecar again.')
            change(next, 'Load sidecar')
          }, e => notify(errText(e)))
          break
        case 'undo': undo(-1); break
        case 'redo': undo(1); break
        case 'fit': setScale(null); break
        case 'actual': setScale(1); break
        case 'export': setExporting(true); break
        case 'darkroom': setDark(v => !v); break
        case 'copy-image': void copyImage(); break
        case 'reveal':
          if ('path' in photo) void invoke('reveal_photo', { path: photo.path }).catch(() => notify('Could not reveal original.'))
          else notify('This photo has no Finder location.')
      }
    }
    function down(event: KeyboardEvent) {
      if (exporting || event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable], [role=slider], [role=tab]')) return
      // Space belongs to a focused control (button, link, toggle); only the
      // canvas and non-interactive surfaces hold-to-compare.
      if (event.key === ' ' && target?.closest('button, a, [role=button]')) return
      const key = event.key.toLowerCase()
      const mod = event.metaKey || event.ctrlKey
      if (mod && isTauri()) return
      if (mod && key === 'z') undo(event.shiftKey ? 1 : -1)
      else if (mod && key === 'e') setExporting(true)
      else if (mod && key === 'c' && event.shiftKey) void copyImage()
      else if (mod && (key === '0' || key === '1')) setScale(key === '1' ? 1 : null)
      else if (mod || event.altKey) return
      else if (key === 'd') setDark(value => !value)
      else if (key === 'c') setSplit(value => !value)
      else if (key === 'h') setTool(value => value === 'pan' ? 'view' : 'pan')
      else if (key === 'v') setTool('view')
      else if (key === 'a') assist ? showAdjust() : showAssistant()
      else if (key === 'e') showAdjust()
      else if (key === 'r') showAdjust('crop')
      else if (key === '+' || key === '=') zoomBy(1.2)
      else if (key === '-' || key === '_') zoomBy(1 / 1.2)
      else if (key === '?' || (event.shiftKey && key === '/')) helpRef.current?.showModal()
      else if (key === 'f') setFocus(value => !value)
      else if (key === 'escape' && focus) setFocus(false)
      else if (key === 'arrowleft' && index) select(index - 1)
      else if (key === 'arrowright' && index < photos.length - 1) select(index + 1)
      else if (key === ' ' || key === '\\') setCompare(true)
      else if (/^[0-5]$/.test(key)) rate(+key, history.flag)
      else if (key === 'p' || key === 'x') rate(history.rating, key === 'p' ? 1 : -1)
      else if (key === 'o' && pro && selectedMask >= 0 && recipe.masks[selectedMask]) {
        if (event.shiftKey) {
          const order: MaskOverlayMode[] = ['off', 'ruby', 'bw', 'outline']
          setOverlayMode(order[(order.indexOf(overlayMode) + 1) % order.length])
        } else setOverlayMode(overlayMode === 'off' ? 'ruby' : 'off')
      }
      else if (key === 'l') {
        if (pro && proTab === 'masks') setPro(false)
        else openLayers()
      }
      else return
      event.preventDefault()
    }
    const up = (e: KeyboardEvent) => { if (e.key === ' ' || e.key === '\\') setCompare(false) }
    const blur = () => setCompare(false)
    window.addEventListener('keydown', down)
    window.addEventListener('photo-command', command)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('photo-command', command)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  })

  function pointAt(e: PointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const u = (e.clientX - box.left) / box.width, v = (e.clientY - box.top) / box.height
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) setPoint(prev => ({ u, v, seq: (prev?.seq ?? 0) + 1 }))
  }
  function trackBrushCursor(e: PointerEvent<HTMLCanvasElement>) {
    if (!pro) return
    const box = e.currentTarget.getBoundingClientRect()
    setPointerUv({ u: (e.clientX - box.left) / Math.max(1, box.width), v: (e.clientY - box.top) / Math.max(1, box.height) })
  }
  // Downsampled edited pixels for the Adjust histogram; the full photo is
  // never read back — only this small copy.
  const readEditedPixels = useCallback(() => {
    const cv = canvas.current
    if (!cv || !cv.width || !cv.height) return null
    const k = Math.min(1, 160 / Math.max(cv.width, cv.height))
    const w = Math.max(1, Math.round(cv.width * k)), h = Math.max(1, Math.round(cv.height * k))
    const small = document.createElement('canvas')
    small.width = w; small.height = h
    const x = small.getContext('2d')
    if (!x) return null
    x.drawImage(cv, 0, 0, w, h)
    return x.getImageData(0, 0, w, h).data
  }, [])

  const controls = { image, recipe, change, notify }
  const zoomPct = scale !== null ? scale : fitScale()
  const setZoom = (actual: boolean) => setScale(actual ? 1 : null)
  return (
    <main className="viewer editing" data-focus={focus || undefined}>
      <header className="studio-header" data-tauri-drag-region>
        <button className="studio-back" aria-label="Back" title="Back to library (Esc)" onClick={onBack}>
          <StudioBrand />
        </button>
        <span className="studio-divider" aria-hidden="true" />
        <Button variant="ghost" onClick={onOpen} aria-label="Open" title="Open photos">
          <FolderOpen aria-hidden="true" /><span className="studio-action-label">Open</span>
        </Button>
        <span className="studio-file">
          <span className="truncate">{photo.name}</span>
          {edited && <span className="studio-badge">Edited</span>}
          {history.vcOf && <span className="vc-badge">Virtual copy</span>}
        </span>
        <span className="studio-drag" data-tauri-drag-region />
        <span className="studio-theme"><Appearance /></span>
        <Button variant="ghost" aria-label="Undo" title={`Undo (${undoHint.text})`} aria-keyshortcuts={undoHint.ariaKeyshortcuts}
          disabled={!history.cursor} onClick={() => undo(-1)}><Undo2 aria-hidden="true" /></Button>
        <Button variant="ghost" aria-label="Redo" title={`Redo (${redoHint.text})`} aria-keyshortcuts={redoHint.ariaKeyshortcuts}
          disabled={steps.length === history.steps.length} onClick={() => undo(1)}><Redo2 aria-hidden="true" /></Button>
        <span className="studio-divider" aria-hidden="true" />
        <Button aria-label="Before/After compare" aria-pressed={split}
          title="Split before/after view (C) · hold Space or Shift-press to see the original" onClick={() => setSplit(v => !v)}
          onPointerDown={e => { if (e.shiftKey) { e.currentTarget.setPointerCapture(e.pointerId); setCompare(true) } }}
          onLostPointerCapture={() => setCompare(false)}><Columns2 aria-hidden="true" /><span className="studio-action-label">Before/After</span></Button>
        <Button variant="primary" onClick={() => setExporting(true)} aria-label="Export" title={`Export (${exportHint.text})`}
          aria-keyshortcuts={exportHint.ariaKeyshortcuts}><Download aria-hidden="true" /><span className="studio-action-label">Export</span></Button>
      </header>
      <div className="workspace">
        <nav className="editbar studio-rail" aria-label="Editing tools">
          <IconButton aria-pressed={tool === 'view'} title="Select (V)" aria-label="Select (V)" onClick={() => setTool('view')}><MousePointer2 aria-hidden="true" /></IconButton>
          <IconButton aria-pressed={tool === 'pan'} title="Pan (H)" aria-label="Pan (H)" onClick={() => setTool(t => t === 'pan' ? 'view' : 'pan')}><Hand aria-hidden="true" /></IconButton>
          <IconButton aria-pressed={!assist && !pro && adjustTab === 'crop'} title="Crop (R)" aria-label="Crop (R)" onClick={() => showAdjust('crop')}><Crop aria-hidden="true" /></IconButton>
          <span className="rail-divider" aria-hidden="true" />
          <IconButton aria-pressed={assist} title="Assistant (A)" aria-label="Assistant" onClick={showAssistant}><Sparkles aria-hidden="true" /></IconButton>
          <IconButton aria-pressed={!assist && !pro && adjustTab !== 'crop'} title="Adjustments (E)" aria-label="Adjust" onClick={() => showAdjust()}><SlidersHorizontal aria-hidden="true" /></IconButton>
          <IconButton title="Enhance" aria-label="Enhance" onClick={enhance}><WandSparkles aria-hidden="true" /></IconButton>
          <IconButton aria-pressed={pro && proTab === 'masks'} title="Layers (L)" aria-label="Layers" onClick={() => {
            if (pro && proTab === 'masks') setPro(false)
            else openLayers()
          }}><Layers aria-hidden="true" />{layerCount > 0 && <span className="layer-pill" aria-hidden="true">{layerCount}</span>}</IconButton>
          <IconButton aria-pressed={pro && proTab !== 'masks'} title="Pro tools" aria-label="Pro" onClick={() => {
            if (pro) setPro(false)
            else { setPro(true); setAssist(false); resetCanvasInteraction() }
          }}><Blend aria-hidden="true" /></IconButton>
          <span className="rail-divider" aria-hidden="true" />
          <IconButton title="Reset" aria-label="Reset" disabled={!edited} onClick={() => change(newRecipe(), 'Reset')}><RotateCcw aria-hidden="true" /></IconButton>
          <span className="rail-gap" aria-hidden="true" />
          <IconButton aria-pressed={dark} title="Darkroom mat (D)" aria-label="Darkroom Mat" onClick={() => setDark(v => !v)}><Contrast aria-hidden="true" /></IconButton>
          <IconButton title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" onClick={() => helpRef.current?.showModal()}><CircleHelp aria-hidden="true" /></IconButton>
          <IconButton aria-pressed={focus} title="Focus mode (F)" aria-label="Focus mode" onClick={() => setFocus(v => !v)}><Maximize aria-hidden="true" /></IconButton>
        </nav>
        <section className="bench" data-focus={focus || undefined}>
          <div className="mat-host" ref={matHost}>
          <div className={`mat ${dark ? 'darkroom' : ''} ${zoom ? 'actual' : ''}`} ref={mat}>
            <canvas role="img" ref={canvas} aria-label={photo.name} data-tool={tool}
              style={zoom ? { width: `${Math.round((canvas.current?.width ?? 0) * (scale ?? 1))}px`, height: `${Math.round((canvas.current?.height ?? 0) * (scale ?? 1))}px` } : undefined}
              title={tool !== 'view' ? TOOL_TITLES[tool] : recipe.look !== 'none' ? 'Drag sideways for strength, up or down for mood' : undefined}
              onDoubleClick={() => {
                if (tool === 'view' && recipe.look !== 'none') change({ ...recipe, lookAmt: 70, lookMood: 0 }, 'Reset steering')
              }}
              onPointerDown={e => {
                e.currentTarget.setPointerCapture(e.pointerId)
                if (tool === 'brush') trackBrushCursor(e)
                if (tool === 'pan') {
                  const el = mat.current
                  if (el) steering.current = { pan: true, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, start: recipe }
                  return
                }
                if (tool !== 'view') pointAt(e)
                else if (recipe.look !== 'none') steering.current = { x: e.clientX, y: e.clientY, start: recipe }
              }}
              onPointerMove={e => {
                if (tool === 'brush') trackBrushCursor(e)
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                if (tool === 'brush') pointAt(e)
                const drag = steering.current
                if (!drag) return
                if (drag.pan && mat.current) {
                  mat.current.scrollLeft = (drag.left ?? 0) - (e.clientX - drag.x)
                  mat.current.scrollTop = (drag.top ?? 0) - (e.clientY - drag.y)
                  return
                }
                const frame = e.currentTarget.parentElement!
                const sx = Math.max(220, frame.clientWidth * 0.7), sy = Math.max(200, frame.clientHeight * 0.55)
                const amount = Math.round(drag.start.lookAmt + (e.clientX - drag.x) / sx * 100)
                const mood = Math.round(drag.start.lookMood - (e.clientY - drag.y) / sy * 200)
                drag.latest = { ...drag.start,
                  lookAmt: Math.abs(amount - 70) <= 2 ? 70 : Math.min(100, Math.max(0, amount)),
                  lookMood: Math.abs(mood) <= 4 ? 0 : Math.min(100, Math.max(-100, mood)),
                }
                setDraft(drag.latest)
              }}
              onPointerLeave={() => { if (tool === 'brush') setPointerUv(null) }}
              onLostPointerCapture={() => {
                const drag = steering.current
                if (drag?.latest && (drag.latest.lookAmt !== drag.start.lookAmt || drag.latest.lookMood !== drag.start.lookMood)) {
                  change(drag.latest, 'Look steering')
                } else if (drag) setDraft(undefined)
                steering.current = null
              }} />
            <CanvasOverlay image={image} recipe={recipe} tool={tool} selectedMask={selectedMask}
              brushCursor={brushCursor} overlayMode={overlayMode} layersBypassed={layersBypassed} soloLayer={soloLayer}
              active={pro} canvasBox={canvasBox} pointerUv={pointerUv} onChangeRecipe={change} />
            {split && !compare && <SplitCompare canvas={canvas} before={beforeCanvas} divider={divider.current}
              onDivider={value => { divider.current = value }} />}
            {assist && !playfulBench && <AgentScan canvas={canvas} activity={agent} />}
          </div>
          <PlayfulStage
            director={playfulDirector}
            hostRef={matHost}
            matRef={mat}
            canvasRef={canvas}
            recipe={recipe}
            source={source}
            tool={tool}
            cpu={image.cpu}
            suspended={compare || split || exporting}
            warm={assist}
            backendRef={playfulBackendRef}
            onBenchActiveChange={setPlayfulBench}
          />
          </div>
          <div className="tools details statusbar" role="toolbar" aria-label="Photo status">
            <span className="truncate">{photo.name}</span>
            <span className="statusbar-badge" aria-hidden="true">{fileKind(photo)}</span>
            <span role="status">{ready
              ? `${source.origW ?? source.w} × ${source.origH ?? source.h}${image.label ? ` · ${image.label}` : ''}`
              : 'Developing…'}</span>
            <span className="statusbar-zoom">
              <IconButton aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoomBy(1 / 1.2)}><Minus aria-hidden="true" /></IconButton>
              <button className="zoom-pct" aria-label="100%" title="Actual pixels" aria-pressed={scale === 1} onClick={() => setZoom(scale === null)}>{Math.round(zoomPct * 100)}%</button>
              <IconButton aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomBy(1.2)}><Plus aria-hidden="true" /></IconButton>
              <Button size="sm" variant="ghost" aria-pressed={scale === null} title="Fit to window (⌘0)" onClick={() => setScale(null)}>Fit</Button>
            </span>
            <span className="statusbar-rating">
              {[1, 2, 3, 4, 5].map(star => (
                <IconButton key={star} aria-pressed={history.rating >= star} aria-label={`${star} star${star > 1 ? 's' : ''}`}
                  title={`${star} star${star > 1 ? 's' : ''} (${star})`} onClick={() => rate(history.rating === star ? 0 : star, history.flag)}>
                  <Star aria-hidden="true" fill={history.rating >= star ? 'currentColor' : 'none'} /></IconButton>
              ))}
            </span>
            <span className="statusbar-flags">
              <IconButton aria-pressed={history.flag === 1} aria-label="Flag as pick" title="Pick (P)" onClick={() => rate(history.rating, history.flag === 1 ? 0 : 1)}><Flag aria-hidden="true" /></IconButton>
              <IconButton aria-pressed={history.flag === -1} aria-label="Flag as reject" title="Reject (X)" onClick={() => rate(history.rating, history.flag === -1 ? 0 : -1)}><Flag aria-hidden="true" /></IconButton>
            </span>
            <span className="studio-divider" aria-hidden="true" />
            {'path' in photo && <Button size="sm" variant="ghost" title="Save sidecar" onClick={() => void writeSidecar(photo, history).then(() => notify('Sidecar saved'), e => notify(errText(e)))}>Sidecar</Button>}
            <IconButton aria-pressed={filmOpen} aria-label="Toggle filmstrip" title="Toggle filmstrip" onClick={() => setFilmOpen(v => !v)}><PanelBottom aria-hidden="true" /></IconButton>
          </div>
          {filmOpen && <Filmstrip photos={photos} index={index} select={select} rating={history.rating} flag={history.flag} rate={rate} notify={notify} onImport={onImport} />}
          <div className="notices">
            {compare && <span className="proof">Before</span>}
            <span className="notice" role="status" aria-live="polite">{message}</span>
            {saveError && <span role="alert" className="notice">Could not save locally. Export a copy before closing.</span>}
            {failed && <span role="alert" className="notice">{failed}<Button size="sm" variant="ghost" onClick={retry}>Retry</Button></span>}
          </div>
        </section>
        <aside className="inspector" aria-label="Edit photo">
          <div className="studio-tabs" role="tablist" aria-label="Edit panels">
            <button role="tab" aria-selected={assist} aria-pressed={assist} onClick={showAssistant}><Sparkles aria-hidden="true" />Assistant</button>
            <button role="tab" aria-selected={!assist && !pro} aria-pressed={!assist && !pro} onClick={() => showAdjust()}><SlidersHorizontal aria-hidden="true" />Adjust</button>
            <span className="studio-drag" aria-hidden="true" />
            <IconButton aria-label="Edit history" title="Edit history" aria-pressed={pro && proTab === 'history'} onClick={() => {
              if (pro && proTab === 'history') setPro(false)
              else showPro('history')
            }}><HistoryIcon aria-hidden="true" /></IconButton>
          </div>
          {image.cpu && <div className="inspector-note"><Note>Basic preview: WebGL is unavailable.</Note></div>}
          {assist ? <Suspense fallback={<div className="inspector-note"><Note>Opening assistant…</Note></div>}>
            <Assistant image={image} recipe={history.recipe} preview={setDraft} apply={applyAssistant} undo={() => undo(-1)}
              aiming={tool === 'object'} point={point} aim={v => setTool(v ? 'object' : 'view')}
              onActivity={handleActivity} onCue={handleCue} onSelect={handleSelect} onOutcome={handleOutcome}
              onImport={onImport} />
          </Suspense> : pro ? <ProPanel {...controls} photoName={photo.name} tool={tool} setTool={setTool} point={point}
            tab={proTab} setTab={setProTab}
            layers={{ selectedMask, setSelectedMask, overlayMode, setOverlayMode, layersBypassed, setLayersBypassed, soloLayer, setSoloLayer }}
            onBrushChange={setBrushCursor}
            history={{ steps: history.steps, cursor: history.cursor, onJump: jumpHistoryTo }}
            snapshots={{ snaps: history.snaps ?? [], setSnaps: snaps => save({ ...history, snaps }) }}
            versions={{
              items: versions, currentId: currentEntryId,
              onCreate: handleCreateVirtualCopy, onSwitch: handleSwitchVersion, onDelete: handleDeleteVirtualCopy,
            }} />
            : <Inspector {...controls} intensity={boost?.value ?? 100} enhanced={!!boost} setIntensity={setIntensity}
              tab={adjustTab} setTab={setAdjustTab} onEnhance={enhance} onResetAll={() => change(newRecipe(), 'Reset')}
              histogram={{ tick: renderTick, read: readEditedPixels }} />}
        </aside>
      </div>
      <dialog ref={helpRef} className="studio-help" aria-label="Keyboard shortcuts">
        <h2>Keyboard shortcuts</h2>
        <ul>
          <li><kbd>V</kbd> Select tool</li>
          <li><kbd>H</kbd> Pan tool</li>
          <li><kbd>R</kbd> Crop</li>
          <li><kbd>A</kbd> Assistant</li>
          <li><kbd>E</kbd> Adjustments</li>
          <li><kbd>C</kbd> Split comparison</li>
          <li><kbd>Space</kbd> / <kbd>\</kbd> Hold to compare</li>
          <li><kbd>+</kbd> / <kbd>−</kbd> Zoom</li>
          <li><kbd>⌘0</kbd> Fit window · <kbd>⌘1</kbd> Actual pixels</li>
          <li><kbd>F</kbd> Focus mode</li>
          <li><kbd>D</kbd> Darkroom mat</li>
          <li><kbd>L</kbd> Layers</li>
          <li><kbd>0–5</kbd> Star rating · <kbd>P</kbd> Pick · <kbd>X</kbd> Reject</li>
          <li><kbd>←</kbd> / <kbd>→</kbd> Previous / next photo</li>
          <li><kbd>⌘Z</kbd> Undo · <kbd>⇧⌘Z</kbd> Redo</li>
          <li><kbd>⌘E</kbd> Export · <kbd>⇧⌘C</kbd> Copy image</li>
        </ul>
        <form method="dialog"><Button>Close</Button></form>
      </dialog>
      {exporting && <ExportSheet photo={photo} image={image} recipe={history.recipe} steps={steps}
        notify={notify} onClose={() => setExporting(false)} />}
    </main>
  )
}
