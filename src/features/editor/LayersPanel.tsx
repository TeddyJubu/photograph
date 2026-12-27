// Lightroom-style Adjustment Layers panel: a hierarchical stack of layer
// groups (a head mask plus the shapes combined into it), full-frame
// adjustment layers, the mask overlay mode and the per-layer editor. All
// structural edits run through the pure helpers in src/engine/model/layers.ts
// and are emitted through the parent's recipe patcher. Visibility, solo and
// bypass are non-destructive states the parent owns.
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import {
  ArrowDown, ArrowUp, Brush, ChevronDown, Circle, Cloud, Copy, Crosshair, Eye, EyeOff, Fingerprint,
  Layers, MoveUpRight, Palette, Pencil, Pipette, RotateCcw, SlidersHorizontal, SunMedium, Target,
  Trash2, UserRound, Wand2, X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { labCss } from '../../engine/math/color'
import {
  activeAdjustmentCount, deleteLayerGroup, deleteMaskComponent, duplicateLayerGroup, invertLayerGroup,
  moveLayerGroup, parseLayerGroups, renameMaskItem, reorderLayerGroup, resetLayerAdjustments,
  toggleMaskVisibility,
  type LayerComponent, type LayerGroup,
} from '../../engine/model/layers'
import { MAX_MASKS, type Mask, type MaskAdj, type MaskOp, type MaskType, type Recipe } from '../../engine/model/recipe'
import type { MaskOverlayMode, OpenPhoto } from '../../engine/open'
import { Button, Chip, IconButton, IconToggle, Note, SectionTitle, Slider } from '../../ui'
import type { LayerViewState, Tool } from './contract'
import { fmtNum } from './format'
import { MaskPreview } from './MaskPreview'
import './layers.css'

// ---------------------------------------------------------------------------
// Types shared with ProPanel
// ---------------------------------------------------------------------------

export type AddKind = MaskType | 'skin' | 'background' | 'object'
export type PendingComponent = { headIndex: number; op: MaskOp } | null

export type LayersPanelProps = LayerViewState & {
  image: OpenPhoto
  recipe: Recipe
  tool: Tool
  onPatch: (edit: (recipe: Recipe) => void, label: string, preview?: boolean) => void
  onActivateTool: (tool: Tool) => void
  onAddLayerOrMask: (kind: AddKind) => void
  onAddComponent: (headIndex: number, kind: AddKind, op: MaskOp) => void
  onRecomputeMask: () => void
  onRefineEdge: () => void
  onApplyMaskEdge: (shift: number, feather: number, preview?: boolean) => void
  onSetDetectedFeather: (value: number) => void
  pendingComponent: PendingComponent
  setPendingComponent: (pending: PendingComponent) => void
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

type AddItem = { kind: AddKind; name: string; icon: LucideIcon; title: string }

// Grouped by purpose so the eleven ways to add a layer scan as four choices.
const ADD_GROUPS: readonly { label: string; items: readonly AddItem[] }[] = [
  { label: 'Paint or draw', items: [
    { kind: 'layer', name: 'Adjustment', icon: SlidersHorizontal, title: 'Add a full-frame non-destructive adjustment layer' },
    { kind: 'brush', name: 'Brush', icon: Brush, title: 'Paint a mask by hand' },
    { kind: 'linear', name: 'Linear', icon: MoveUpRight, title: 'Linear gradient' },
    { kind: 'radial', name: 'Radial', icon: Circle, title: 'Radial gradient' },
  ] },
  { label: 'Detect', items: [
    { kind: 'sky', name: 'Sky', icon: Cloud, title: 'Detect the sky' },
    { kind: 'subject', name: 'Subject', icon: UserRound, title: 'Detect the subject' },
    { kind: 'skin', name: 'Skin', icon: Fingerprint, title: 'Skin tones, edges refined' },
    { kind: 'object', name: 'Object', icon: Target, title: 'Click an object in the photo to select it' },
  ] },
  { label: 'Select a range', items: [
    { kind: 'lum', name: 'Luma', icon: SunMedium, title: 'Luminance range' },
    { kind: 'color', name: 'Color', icon: Palette, title: 'Color range' },
  ] },
  { label: 'Effect', items: [
    { kind: 'background', name: 'Blur background', icon: Layers, title: 'Lens blur behind the subject' },
  ] },
]

// Shapes offered when combining a component into the active layer.
const COMPONENT_KINDS: readonly { kind: AddKind; name: string; icon: LucideIcon; title: string }[] = [
  { kind: 'brush', name: 'Brush', icon: Brush, title: 'Paint a shape by hand' },
  { kind: 'linear', name: 'Linear', icon: MoveUpRight, title: 'Linear gradient' },
  { kind: 'radial', name: 'Radial', icon: Circle, title: 'Radial gradient' },
  { kind: 'sky', name: 'Sky', icon: Cloud, title: 'Detect the sky' },
  { kind: 'subject', name: 'Subject', icon: UserRound, title: 'Detect the subject' },
  { kind: 'skin', name: 'Skin', icon: Fingerprint, title: 'Skin tones, edges refined' },
  { kind: 'lum', name: 'Luma', icon: SunMedium, title: 'Luminance range' },
  { kind: 'color', name: 'Color', icon: Palette, title: 'Color range' },
  { kind: 'object', name: 'Object', icon: Target, title: 'Click an object in the photo to select it' },
]

const COMBINE_OPS: readonly { op: MaskOp; label: string; title: string }[] = [
  { op: 'add', label: '+ Add', title: 'Add another shape to this layer' },
  { op: 'sub', label: '− Subtract', title: 'Cut a shape out of this layer' },
  { op: 'int', label: '∩ Intersect', title: 'Keep only where the shapes overlap' },
]

const OP_BADGE: Record<MaskOp, string> = { add: '+ Add', sub: '− Sub', int: '∩ Int' }
const OP_NAMES: Record<MaskOp, string> = { add: 'adds to', sub: 'is cut out of', int: 'intersects' }

const OVERLAY_MODES: readonly { id: MaskOverlayMode; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'ruby', label: 'Ruby' },
  { id: 'bw', label: 'B&W' },
  { id: 'outline', label: 'Edge' },
]

type AdjSpec = { key: keyof MaskAdj; label: string; min: number; max: number; step?: number; digits?: number }
const ADJ_GROUPS: readonly { label: string; items: readonly AdjSpec[] }[] = [
  {
    label: 'Light',
    items: [
      { key: 'exposure', label: 'Exposure', min: -4, max: 4, step: 0.01, digits: 2 },
      { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
      { key: 'highlights', label: 'Highlights', min: -100, max: 100 },
      { key: 'shadows', label: 'Shadows', min: -100, max: 100 },
      { key: 'whites', label: 'Whites', min: -100, max: 100 },
      { key: 'blacks', label: 'Blacks', min: -100, max: 100 },
    ],
  },
  {
    label: 'Color',
    items: [
      { key: 'temp', label: 'Warmth', min: -100, max: 100 },
      { key: 'tint', label: 'Tint', min: -100, max: 100 },
      { key: 'hue', label: 'Hue', min: -100, max: 100 },
      { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
    ],
  },
  {
    label: 'Detail',
    items: [
      { key: 'texture', label: 'Texture', min: -100, max: 100 },
      { key: 'clarity', label: 'Clarity', min: -100, max: 100 },
      { key: 'dehaze', label: 'Dehaze', min: -100, max: 100 },
      { key: 'sharpen', label: 'Sharpness', min: -100, max: 100 },
      { key: 'noise', label: 'Noise', min: 0, max: 100 },
    ],
  },
  {
    label: 'Blur',
    items: [
      { key: 'blur', label: 'Blur', min: 0, max: 100 },
    ],
  },
]

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function maskIcon(type: MaskType): ReactNode {
  const Icon = type === 'brush' ? Brush : type === 'linear' ? MoveUpRight : type === 'radial' ? Circle
    : type === 'sky' ? Cloud : type === 'subject' ? UserRound : type === 'lum' ? SunMedium
    : type === 'color' ? Palette : Layers
  return <Icon />
}

function setVec(mask: Mask, field: 'p0' | 'p1' | 'c' | 'r', axis: 0 | 1, v: number) {
  const cur = mask[field] ?? (field === 'r' ? [0.3, 0.3] : field === 'c' ? [0.5, 0.5] : field === 'p1' ? [0.5, 0.55] : [0.5, 0.2])
  mask[field] = axis === 0 ? [v, cur[1]] : [cur[0], v]
}

// ---------------------------------------------------------------------------
// Slider row with defaults for mask and adjustment fields
// ---------------------------------------------------------------------------

type NumSliderProps = {
  label: string
  ariaLabel?: string
  value: number
  min: number
  max: number
  step?: number
  def?: number
  digits?: number
  grad?: string
  compact?: boolean
  readout?: (v: number) => string
  onPreview: (v: number) => void
  onCommit: (v: number) => void
}

export function NumSlider({ label, ariaLabel, value, min, max, step = 1, def, digits = 0, grad, compact, readout, onPreview, onCommit }: NumSliderProps) {
  const bipolar = min < 0 && max > 0
  return (
    <Slider
      label={label}
      ariaLabel={ariaLabel}
      value={value}
      min={min}
      max={max}
      step={step}
      defaultValue={def}
      gradient={grad}
      compact={compact}
      format={readout ?? (v => fmtNum(v, digits, bipolar))}
      onPreview={onPreview}
      onCommit={onCommit}
    />
  )
}

// ---------------------------------------------------------------------------
// LayersPanel
// ---------------------------------------------------------------------------

export function LayersPanel({
  image, recipe, tool, selectedMask, setSelectedMask, overlayMode, setOverlayMode,
  layersBypassed, setLayersBypassed, soloLayer, setSoloLayer,
  onPatch, onActivateTool, onAddLayerOrMask, onAddComponent,
  onRecomputeMask, onRefineEdge, onApplyMaskEdge, onSetDetectedFeather,
  pendingComponent, setPendingComponent,
}: LayersPanelProps) {
  const count = recipe.masks.length
  const cur = count ? Math.min(Math.max(selectedMask, 0), count - 1) : -1
  const selected = cur >= 0 ? recipe.masks[cur] : undefined
  const aspect = image.source.w / image.source.h
  const groups = parseLayerGroups(recipe.masks)
  const activeGroup = cur >= 0
    ? groups.find(group => cur >= group.headIndex && cur <= group.endIndex) ?? null
    : null
  const pendingGroupIndex = pendingComponent
    ? groups.findIndex(group => pendingComponent.headIndex >= group.headIndex && pendingComponent.headIndex <= group.endIndex)
    : -1

  const [renaming, setRenaming] = useState<number | null>(null)
  const [renameText, setRenameText] = useState('')
  const [combinePick, setCombinePick] = useState<{ headIndex: number; op: MaskOp } | null>(null)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)

  // Close the combine picker when the active layer changes; drop stale rename state.
  useEffect(() => { setCombinePick(null) }, [activeGroup?.headIndex])
  useEffect(() => {
    if (renaming != null && renaming >= count) { setRenaming(null); setRenameText('') }
  }, [renaming, count])

  // ----- selection and immutable edits -----

  function select(index: number) {
    setSelectedMask(index)
    const m = recipe.masks[index]
    if (tool === 'brush' && m?.type !== 'brush') onActivateTool('view')
  }

  function patchMasks(masks: Mask[], label: string) {
    onPatch(next => { next.masks = masks }, label)
  }

  function patchMaskAt(index: number, fn: (mask: Mask) => void, label: string, preview = false) {
    if (!recipe.masks[index]) return
    onPatch(next => {
      const mask = next.masks[index]
      if (mask) fn(mask)
    }, label, preview)
  }

  // ----- inline rename -----

  function startRename(index: number) {
    setRenaming(index)
    setRenameText(recipe.masks[index]?.name ?? '')
  }
  function cancelRename() {
    setRenaming(null)
    setRenameText('')
  }
  function commitRename() {
    const index = renaming
    setRenaming(null)
    if (index == null) return
    const name = renameText.trim().slice(0, 40)
    setRenameText('')
    if (!name) return
    const m = recipe.masks[index]
    if (!m || m.name === name) return
    patchMasks(renameMaskItem(recipe.masks, index, name), `Rename layer: ${name}`)
  }

  // ----- layer group actions -----

  function toggleHead(group: LayerGroup) {
    patchMasks(toggleMaskVisibility(recipe.masks, group.headIndex), `${group.head.name} ${group.head.on ? 'off' : 'on'}`)
  }

  function moveGroup(group: LayerGroup, direction: -1 | 1) {
    const r = moveLayerGroup(recipe.masks, group.headIndex, direction)
    if (r.newHeadIndex < 0) return
    patchMasks(r.masks, `Move layer: ${group.head.name}`)
    setSelectedMask(r.newHeadIndex)
  }

  function duplicateGroup(group: LayerGroup) {
    const d = duplicateLayerGroup(recipe.masks, group.headIndex)
    if (!d) return
    patchMasks(d.masks, `Duplicate layer: ${group.head.name}`)
    setSelectedMask(d.newHeadIndex)
  }

  function deleteGroup(group: LayerGroup) {
    const next = deleteLayerGroup(recipe.masks, group.headIndex)
    patchMasks(next, `Delete layer: ${group.head.name}`)
    const after = parseLayerGroups(next)
    const target = after.find(g => g.headIndex >= group.headIndex) ?? after[after.length - 1]
    setSelectedMask(target ? target.headIndex : -1)
  }

  function dropOn(group: LayerGroup) {
    const from = dragFrom
    setDragOver(null)
    setDragFrom(null)
    if (from == null || from === group.groupIndex) return
    const r = reorderLayerGroup(recipe.masks, from, group.groupIndex)
    if (r.newHeadIndex < 0) return
    patchMasks(r.masks, 'Reorder layers')
    setSelectedMask(r.newHeadIndex)
  }

  function deleteComponent(group: LayerGroup, index: number) {
    const m = recipe.masks[index]
    if (!m) return
    const next = deleteMaskComponent(recipe.masks, index)
    patchMasks(next, `Delete component: ${m.name}`)
    const after = parseLayerGroups(next).find(g => g.headIndex === group.headIndex)
    setSelectedMask(after && index >= after.headIndex && index <= after.endIndex ? index : group.headIndex)
  }

  // ----- editor actions -----

  function invertActive() {
    if (!activeGroup || !selected) return
    if (cur === activeGroup.headIndex) {
      const was = activeGroup.slotCount === 1 ? selected.invert : !!selected.groupInvert
      patchMasks(invertLayerGroup(recipe.masks, activeGroup.headIndex), `${selected.name} ${was ? 'not inverted' : 'inverted'}`)
    } else {
      patchMaskAt(cur, m => { m.invert = !m.invert }, `${selected.name} ${selected.invert ? 'not inverted' : 'inverted'}`)
    }
  }

  function resetActive() {
    if (!activeGroup) return
    patchMasks(resetLayerAdjustments(recipe.masks, activeGroup.headIndex), `Reset edits: ${activeGroup.head.name}`)
  }

  function pickCombine(headIndex: number, op: MaskOp) {
    setCombinePick(pick => (pick && pick.headIndex === headIndex && pick.op === op ? null : { headIndex, op }))
  }

  // ----- render: one layer group card -----

  const renameField = (label: string) => (
    <input className="pro-layer-rename" value={renameText} aria-label={label} autoFocus
      onChange={event => setRenameText(event.target.value)} onBlur={commitRename}
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); commitRename() }
        if (event.key === 'Escape') { event.preventDefault(); cancelRename() }
      }} />
  )

  function renderComponentRow(group: LayerGroup, component: LayerComponent) {
    const m = component.mask
    const isActive = cur === component.index
    const renamingHere = renaming === component.index
    return (
      <div key={component.index} className="pro-comp-row" data-active={isActive || undefined}>
        <span className="pro-op-badge">{OP_BADGE[m.op ?? 'add']}</span>
        <span className="pro-row-ic">{maskIcon(m.type)}</span>
        {renamingHere ? renameField('Component name') : (
          <button type="button" className="pro-comp-name" onClick={() => select(component.index)}
            onDoubleClick={() => startRename(component.index)} title="Edit this shape">
            {m.name}
          </button>
        )}
        {!m.on && <span className="pro-layer-pill off">off</span>}
        <IconButton aria-label={m.on ? `Hide ${m.name}` : `Show ${m.name}`} title={m.on ? 'Hide component' : 'Show component'}
          onClick={() => patchMasks(toggleMaskVisibility(recipe.masks, component.index), `${m.name} ${m.on ? 'off' : 'on'}`)}>
          {m.on ? <Eye /> : <EyeOff />}
        </IconButton>
        <IconButton aria-label={`Delete ${m.name}`} title="Delete component"
          onClick={() => deleteComponent(group, component.index)}>
          <Trash2 />
        </IconButton>
      </div>
    )
  }

  function renderGroup(group: LayerGroup) {
    const isActive = cur >= group.headIndex && cur <= group.endIndex
    const isDragSource = dragFrom === group.groupIndex
    const isDropTarget = dragOver === group.groupIndex && dragFrom !== null && dragFrom !== group.groupIndex
    const showPending = pendingComponent !== null && pendingGroupIndex === group.groupIndex
    const pickOpen = combinePick !== null && combinePick.headIndex === group.headIndex
    const edits = activeAdjustmentCount(group.head.adj)
    const opacity = group.head.opacity ?? 100
    const renamingHead = renaming === group.headIndex

    return (
      <div key={group.headIndex} className="pro-layer-card" role="listitem"
        data-active={isActive || undefined}
        data-drag-over={isDropTarget || undefined}
        data-dragging={isDragSource || undefined}
        draggable={renaming === null}
        onDragStart={event => {
          setDragFrom(group.groupIndex)
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', `layer-group:${group.groupIndex}`)
        }}
        onDragEnd={() => { setDragFrom(null); setDragOver(null) }}
        onDragOver={event => {
          if (dragFrom == null || dragFrom === group.groupIndex) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setDragOver(group.groupIndex)
        }}
        onDragLeave={() => setDragOver(over => (over === group.groupIndex ? null : over))}
        onDrop={event => { event.preventDefault(); dropOn(group) }}>
        <div className="pro-layer-head">
          <button type="button" className="pro-layer-thumb-btn" onClick={() => select(group.headIndex)}
            aria-pressed={cur === group.headIndex} title={`Select ${group.head.name}`}>
            <MaskPreview mask={group.head} aspect={aspect} square />
          </button>
          {renamingHead ? renameField('Layer name') : (
            <button type="button" className="pro-layer-main" onClick={() => select(group.headIndex)}
              onDoubleClick={() => startRename(group.headIndex)} aria-pressed={cur === group.headIndex}>
              <span className="pro-layer-name">{group.head.name}</span>
              {(edits > 0 || opacity < 100 || !group.head.on) && (
                <span className="pro-layer-meta">
                  {edits > 0 && <span className="pro-layer-pill">{edits} {edits === 1 ? 'edit' : 'edits'}</span>}
                  {opacity < 100 && <span className="pro-layer-pill">{Math.round(opacity)}%</span>}
                  {!group.head.on && <span className="pro-layer-pill off">off</span>}
                </span>
              )}
            </button>
          )}
          <IconButton aria-label={renamingHead ? 'Cancel rename' : `Rename ${group.head.name}`} title="Rename layer"
            onClick={() => (renamingHead ? cancelRename() : startRename(group.headIndex))}>
            {renamingHead ? <X /> : <Pencil />}
          </IconButton>
          <IconButton aria-label={group.head.on ? `Hide ${group.head.name}` : `Show ${group.head.name}`}
            title={group.head.on ? 'Hide layer' : 'Show layer'} onClick={() => toggleHead(group)}>
            {group.head.on ? <Eye /> : <EyeOff />}
          </IconButton>
        </div>
        <div className="pro-layer-actions">
          <IconButton aria-label={`Move ${group.head.name} up`} title="Move layer up"
            disabled={group.groupIndex === 0} onClick={() => moveGroup(group, -1)}><ArrowUp /></IconButton>
          <IconButton aria-label={`Move ${group.head.name} down`} title="Move layer down"
            disabled={group.groupIndex === groups.length - 1} onClick={() => moveGroup(group, 1)}><ArrowDown /></IconButton>
          <IconButton aria-label={`Duplicate ${group.head.name}`} title="Duplicate layer"
            disabled={count + group.slotCount > MAX_MASKS} onClick={() => duplicateGroup(group)}><Copy /></IconButton>
          <IconButton aria-label={`Delete ${group.head.name}`} title="Delete layer"
            onClick={() => deleteGroup(group)}><Trash2 /></IconButton>
        </div>
        {group.components.length > 0 && (
          <div className="pro-layer-children">
            {group.components.map(component => renderComponentRow(group, component))}
          </div>
        )}
        {isActive && (
          <div className="pro-combine-bar">
            <span className="pro-combine-label">Combine mask</span>
            {COMBINE_OPS.map(({ op, label, title }) => (
              <Chip key={op} pressed={pickOpen && combinePick?.op === op} disabled={count >= MAX_MASKS} title={title}
                onPressedChange={() => pickCombine(group.headIndex, op)}>
                {label}
              </Chip>
            ))}
          </div>
        )}
        {pickOpen && combinePick && (
          <div className="pro-combine-picker" role="group" aria-label="Add a mask component">
            {COMPONENT_KINDS.map(item => (
              <button key={item.kind} type="button" className="pro-add-btn" title={item.title} disabled={count >= MAX_MASKS}
                onClick={() => { onAddComponent(group.headIndex, item.kind, combinePick.op); setCombinePick(null) }}>
                <item.icon /><span>{item.name}</span>
              </button>
            ))}
          </div>
        )}
        {showPending && (
          <div className="pro-combine-bar pro-combine-pending">
            <span className="pro-combine-label">Click an object in the photo to combine it into this layer.</span>
            <IconButton aria-label="Cancel object selection" title="Cancel" onClick={() => setPendingComponent(null)}><X /></IconButton>
          </div>
        )}
      </div>
    )
  }

  // ----- render: the selected layer / component editor -----

  function renderEditor() {
    if (!selected || !activeGroup) return null
    const m = selected
    const onHead = cur === activeGroup.headIndex
    const name = m.name ?? 'Mask'
    const hasRaster = !!m.raster
    const adjCount = activeAdjustmentCount(activeGroup.head.adj)
    const headInverted = activeGroup.slotCount === 1 ? !!activeGroup.head.invert : !!activeGroup.head.groupInvert
    const invertPressed = onHead ? headInverted : !!m.invert

    const maskNum = (key: 'opacity' | 'feather' | 'rot' | 'lo' | 'hi' | 'smooth' | 'tol', label: string, value: number, min: number, max: number, def: number) => (
      <NumSlider key={key} label={label} value={value} min={min} max={max} def={def}
        onPreview={v => patchMaskAt(cur, x => { x[key] = v }, `${name} ${label.toLowerCase()}`, true)}
        onCommit={v => patchMaskAt(cur, x => { x[key] = v }, `${name} ${label.toLowerCase()}`)} />
    )

    const vecSlider = (field: 'p0' | 'p1' | 'c' | 'r', axis: 0 | 1, label: string, min: number, max: number, step: number, percent: boolean) => {
      const arr = m[field] ?? (field === 'r' ? [0.3, 0.3] : field === 'c' ? [0.5, 0.5] : field === 'p1' ? [0.5, 0.55] : [0.5, 0.2])
      const readout = percent ? (v: number) => `${Math.round(v * 100)}%` : undefined
      return (
        <NumSlider key={`${field}${axis}`} label={label} value={arr[axis]} min={min} max={max} step={step} digits={2} readout={readout}
          onPreview={v => patchMaskAt(cur, x => setVec(x, field, axis, v), label, true)}
          onCommit={v => patchMaskAt(cur, x => setVec(x, field, axis, v), label)} />
      )
    }

    const renderAdjGroups = () => {
      const head = recipe.masks[activeGroup.headIndex]
      if (!head) return null
      return ADJ_GROUPS.map(group => (
        <div key={group.label} className="pro-adj-group">
          <span className="pro-adj-group-label">{group.label}</span>
          {group.items.map(a => (
            <NumSlider key={a.key} label={a.label} value={head.adj[a.key] ?? 0} min={a.min} max={a.max}
              step={a.step ?? 1} digits={a.digits ?? 0} def={0}
              onPreview={v => patchMaskAt(activeGroup.headIndex, x => { x.adj[a.key] = v }, `Layer ${a.label.toLowerCase()}`, true)}
              onCommit={v => patchMaskAt(activeGroup.headIndex, x => { x.adj[a.key] = v }, `Layer ${a.label.toLowerCase()}`)} />
          ))}
        </div>
      ))
    }

    return (
      <div className="pro-editor" key={cur}>
        <div className="pro-editor-head">
          <span className="pro-row-ic">{maskIcon(m.type)}</span>
          <span className="pro-editor-name">{name}</span>
        </div>
        <div className="pro-chips">
          <Chip pressed={invertPressed} onPressedChange={invertActive}>Invert layer</Chip>
          <Button size="sm" variant="ghost" disabled={adjCount === 0} onClick={resetActive}>Reset edits</Button>
        </div>
        <MaskPreview mask={m} aspect={aspect} />
        {!onHead && m.op && (
          <div className="ui-field">
            <span className="ui-field-label">Combine with the layer above</span>
            <SegmentedControl value={m.op} aria-label="Combine mask"
              onValueChange={v => {
                const op = v as 'new' | MaskOp | null
                if (!op) return
                patchMaskAt(cur, x => { if (op === 'new') delete x.op; else x.op = op },
                  `${name} ${op === 'new' ? 'on its own' : OP_NAMES[op]}`)
              }}>
              <SegmentedControlIndicator />
              <SegmentedControlItem value="new">Own</SegmentedControlItem>
              <SegmentedControlItem value="add">Add</SegmentedControlItem>
              <SegmentedControlItem value="sub">Subtract</SegmentedControlItem>
              <SegmentedControlItem value="int">Intersect</SegmentedControlItem>
            </SegmentedControl>
          </div>
        )}

        {m.type === 'layer' && (
          <Note>Affects the whole photo. Use − Subtract or ∩ Intersect above to restrict it to a region.</Note>
        )}

        {m.type === 'brush' && (
          <>
            <div className="pro-chips">
              <Chip pressed={tool === 'brush'} onPressedChange={() => onActivateTool('brush')}><Brush />Paint</Chip>
              {hasRaster && (
                <Button size="sm" variant="ghost" onClick={onRefineEdge} title="Snap the edge to the picture">
                  <Wand2 />Refine edge
                </Button>
              )}
            </div>
            {hasRaster ? (
              <>
                <NumSlider label="Edge feather" value={m.edgeFeather ?? 0} min={0} max={100} def={0}
                  onPreview={v => onApplyMaskEdge(m.edgeShift ?? 0, v, true)}
                  onCommit={v => onApplyMaskEdge(m.edgeShift ?? 0, v)} />
                <NumSlider label="Shift edge" value={m.edgeShift ?? 0} min={-50} max={50} def={0}
                  onPreview={v => onApplyMaskEdge(v, m.edgeFeather ?? 0, true)}
                  onCommit={v => onApplyMaskEdge(v, m.edgeFeather ?? 0)} />
              </>
            ) : (
              <Note>Switch to the Brush tool to paint this mask.</Note>
            )}
          </>
        )}

        {m.type === 'linear' && (
          <>
            <Note>Drag handles directly on the photo or fine-tune below.</Note>
            {vecSlider('p0', 0, 'Start X', 0, 1, 0.005, true)}
            {vecSlider('p0', 1, 'Start Y', 0, 1, 0.005, true)}
            {vecSlider('p1', 0, 'End X', 0, 1, 0.005, true)}
            {vecSlider('p1', 1, 'End Y', 0, 1, 0.005, true)}
          </>
        )}

        {m.type === 'radial' && (
          <>
            <Note>Drag the ellipse directly on the photo or fine-tune below.</Note>
            {vecSlider('c', 0, 'Center X', 0, 1, 0.005, true)}
            {vecSlider('c', 1, 'Center Y', 0, 1, 0.005, true)}
            {vecSlider('r', 0, 'Width', 0.02, 1.5, 0.005, false)}
            {vecSlider('r', 1, 'Height', 0.02, 1.5, 0.005, false)}
            {maskNum('rot', 'Angle', m.rot ?? 0, -180, 180, 0)}
            {maskNum('feather', 'Feather', m.feather ?? 55, 0, 100, 55)}
          </>
        )}

        {m.type === 'lum' && (
          <>
            {maskNum('lo', 'From', m.lo ?? 60, 0, 100, 60)}
            {maskNum('hi', 'To', m.hi ?? 100, 0, 100, 100)}
            {maskNum('smooth', 'Smoothness', m.smooth ?? 30, 0, 100, 30)}
            <Note>Selects tones between From and To on the luminance ramp.</Note>
          </>
        )}

        {m.type === 'color' && (
          <>
            <div className="pro-picked">
              <span className="pro-swatch" style={{ background: labCss(m.lab ?? [0.6, 0, 0]) }} />
              <span className="pro-picked-text">Range centre colour</span>
              <Chip pressed={tool === 'eyedropper'} onPressedChange={() => onActivateTool('eyedropper')}><Pipette />Pick</Chip>
            </div>
            {maskNum('tol', 'Tolerance', m.tol ?? 30, 1, 100, 30)}
          </>
        )}

        {(m.type === 'sky' || m.type === 'subject') && (
          <>
            <div className="pro-chips">
              <Button size="sm" variant="ghost" onClick={onRecomputeMask}><RotateCcw />Recompute</Button>
            </div>
            <NumSlider label="Edge feather" value={m.feather ?? 15} min={0} max={100} def={15}
              onPreview={() => {}} onCommit={v => onSetDetectedFeather(v)} />
          </>
        )}

        {maskNum('opacity', 'Amount', m.opacity ?? 100, 0, 100, 100)}

        {onHead ? (
          <Collapsible className="pro-fold" defaultOpen>
            <CollapsibleTrigger className="pro-fold-trigger">
              <span>Layer adjustments</span>
              <span className="pro-fold-meta">{adjCount ? `${adjCount} active` : ''}</span>
              <ChevronDown />
            </CollapsibleTrigger>
            <CollapsiblePanel className="pro-fold-panel">{renderAdjGroups()}</CollapsiblePanel>
          </Collapsible>
        ) : (
          <>
            <Note>This shape {OP_NAMES[m.op ?? 'add']} the layer above; its own adjustments stay off.</Note>
            <Collapsible className="pro-fold">
              <CollapsibleTrigger className="pro-fold-trigger">
                <span>Adjustments for {activeGroup.head.name}</span>
                <span className="pro-fold-meta">{adjCount ? `${adjCount} active` : ''}</span>
                <ChevronDown />
              </CollapsibleTrigger>
              <CollapsiblePanel className="pro-fold-panel">{renderAdjGroups()}</CollapsiblePanel>
            </Collapsible>
          </>
        )}
      </div>
    )
  }

  // ----- render -----

  return (
    <div className="pro-section pro-layers">
      <div className="pro-layers-head">
        <SectionTitle aside={
          <>
            <span className="ui-count pro-count">{count}/{MAX_MASKS}</span>
            <IconToggle pressed={layersBypassed} aria-label="Toggle all layers on/off" title="Toggle all layers on/off"
              onPressedChange={setLayersBypassed}>
              {layersBypassed ? <EyeOff /> : <Layers />}
            </IconToggle>
            <IconToggle pressed={soloLayer} aria-label="Solo selected layer" title="Solo selected layer"
              disabled={!activeGroup} onPressedChange={setSoloLayer}>
              <Crosshair />
            </IconToggle>
          </>
        }>Layers</SectionTitle>
      </div>

      {count > 0 && !image.cpu && (
        <div className="pro-overlay-bar">
          <span className="pro-overlay-label">Mask overlay (O)</span>
          <SegmentedControl value={overlayMode} aria-label="Mask overlay"
            onValueChange={v => { if (v === 'off' || v === 'ruby' || v === 'bw' || v === 'outline') setOverlayMode(v) }}>
            <SegmentedControlIndicator />
            {OVERLAY_MODES.map(mode => (
              <SegmentedControlItem key={mode.id} value={mode.id}>{mode.label}</SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
      )}

      {count > 0 && (
        <div className="pro-layer-stack" role="list" aria-label="Layers">
          {groups.map(group => renderGroup(group))}
        </div>
      )}

      {renderEditor()}
      {!selected && count > 0 && <Note>Pick a layer to edit it, or add another.</Note>}

      {/* Existing layers and the selected layer's settings come first; adding is below. */}
      <div className="pro-add" role="group" aria-label="Add a layer or mask">
        {count > 0 && <SectionTitle>Add a layer</SectionTitle>}
        {ADD_GROUPS.map(group => (
          <div key={group.label} className="pro-add-group" role="group" aria-label={group.label}>
            <span className="pro-add-caption" aria-hidden="true">{group.label}</span>
            <div className="pro-add-grid">
              {group.items.map(item => (
                <button key={item.kind} type="button" className="pro-add-btn" title={item.title}
                  data-active={item.kind === 'object' && tool === 'object' || undefined}
                  onClick={() => onAddLayerOrMask(item.kind)}>
                  <item.icon /><span>{item.name}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {count === 0 && (
        <Note>Use a mask or adjustment layer to limit edits to part of the photo. Sky, Subject and Skin are worked out from the picture on this device.</Note>
      )}
    </div>
  )
}
