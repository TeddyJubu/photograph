import { Switch, SwitchThumb } from '@ui-sdk/react/switch'
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Toggle } from '@ui-sdk/react/toggle'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Aperture,
  ChevronDown,
  FlipHorizontal2,
  FlipVertical2,
  Layers,
  LoaderCircle,
  Plus,
  RotateCcw,
  RotateCw,
  ScanLine,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { autoLevel, matchVibe } from '../../engine/analysis/assist'
import { subjectMask } from '../../engine/analysis/detectors'
import { ruleVersions, type RuleVersion } from '../../engine/analysis/enhance'
import { proxyPlanes, type PixelGrid } from '../../engine/analysis/mask-grid'
import { frameLayout, paintFrame, rrect, type Rect } from '../../engine/frame'
import { EngineSession } from '../../engine/gl/engine'
import { fullOutSize } from '../../engine/tiles'
import { ASPECTS, aspectValue, fitCrop, frameSize, outSize } from '../../engine/math/geometry'
import { lookById, lookIds } from '../../engine/model/looks'
import {
  FRAME_ASPECTS,
  FRAME_STYLES,
  MAX_MASKS,
  TEXT_FONTS,
  newMask,
  newRecipe,
  type Aspect,
  type Frame,
  type FrameAspect,
  type FrameStyle,
  type Geometry,
  type Recipe,
  type Sliders,
  type TextFont,
  type TextLayer,
} from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import { cloneRecipe } from '../../engine/replay'
import type { AdjustTab, InspectorProps } from './contract'
import { histFrom, paintHistogram } from './histogram'
import { Button, Chip, IconButton, IconToggle, Note, Section, SectionTitle, Slider, Swatch } from '../../ui'
import './inspector.css'

type Change = InspectorProps['change']
type Notify = InspectorProps['notify']
type Crop = [number, number, number, number]
type TabId = AdjustTab
type ThumbJob = { id: string; look?: string; recipe?: Recipe }

const THUMB_LONG = 168
const LOOK_AMT0 = 70
// The recipe stores the hex value; the name is what people (and screen readers) see.
const TEXT_COLORS: readonly { value: string; name: string }[] = [
  { value: '#ffffff', name: 'White' },
  { value: '#111111', name: 'Ink' },
  { value: '#f1e4c8', name: 'Cream' },
  { value: '#ff8a3a', name: 'Amber' },
]
const FRAME_COLORS: readonly { value: string; name: string }[] = [
  { value: '#f3efe6', name: 'Cream' },
  { value: '#e9dcc6', name: 'Sand' },
  { value: '#c8b49a', name: 'Taupe' },
  { value: '#8a9a86', name: 'Sage' },
  { value: '#4c5a6e', name: 'Slate' },
  { value: '#a8473a', name: 'Brick' },
  { value: '#1c1c1c', name: 'Charcoal' },
]
const FRAME_ASPECT_LABELS: Record<FrameAspect, string> = {
  fit: 'Fit', '1:1': '1:1', '4:5': '4:5', '9:16': '9:16', '3:2': '3:2',
}
// Every ratio reads the same way: ratio first, then its shape.
const ASPECT_CHOICES: readonly (readonly [Aspect, string, string])[] = [
  ['orig', 'Original', ''],
  ['free', 'Free', ''],
  ['1:1', '1:1', 'Square'],
  ['4:5', '4:5', 'Portrait'],
  ['5:4', '5:4', 'Landscape'],
  ['9:16', '9:16', 'Story'],
  ['16:9', '16:9', 'Wide'],
]
const ALIGN_CHOICES = [
  ['left', 'Align left', AlignLeft],
  ['center', 'Align center', AlignCenter],
  ['right', 'Align right', AlignRight],
] as const
const TABS: readonly (readonly [TabId, string])[] = [
  ['looks', 'Looks'], ['light', 'Light'], ['color', 'Color'], ['crop', 'Crop'], ['finish', 'Finish'],
]

// Plain-mood grouping for the beginner-facing Looks tab. Legacy looks stay out
// of the strip; they are kept only for migration.
type Mood = 'Everyday' | 'Warm' | 'Film' | 'Crisp' | 'B&W'
const MOODS: readonly Mood[] = ['Everyday', 'Warm', 'Film', 'Crisp', 'B&W']
const MOOD_BY_FAM: Record<string, Mood> = {
  Classic: 'Everyday', Warm: 'Warm', Faded: 'Film', Cinematic: 'Film', Night: 'Film', Cool: 'Crisp', Mono: 'B&W',
}
const MOOD_BY_ID: Record<string, Mood> = { verde: 'Crisp' }
const LOOK_GROUPS = MOODS.map(title => ({
  title,
  looks: lookIds
    .map(id => lookById(id))
    .filter(look => !look.legacy && (
      look.id === 'none'
        ? title === 'Everyday'
        : (MOOD_BY_ID[look.id] ?? (look.fam ? MOOD_BY_FAM[look.fam] : undefined) ?? 'Everyday') === title
    )),
}))
const LOOK_IDS = LOOK_GROUPS.flatMap(group => group.looks.map(look => look.id))

const GRAD = {
  enhance: 'linear-gradient(90deg, color-mix(in srgb, var(--ink) 10%, var(--paper)), color-mix(in srgb, var(--accent) 70%, var(--paper)))',
  exposure: 'linear-gradient(90deg, #24211e 0%, #8a857d 48%, #f6f2ea 100%)',
  contrast: 'linear-gradient(90deg, #b8b4ad 0%, #d8d4cd 50%, #3c3935 100%)',
  highlights: 'linear-gradient(90deg, #4d4a45 0%, #b9b5ad 50%, #fbf8f1 100%)',
  shadows: 'linear-gradient(90deg, #191816 0%, #6d6963 50%, #d9d4cb 100%)',
  whites: 'linear-gradient(90deg, #5a5752 0%, #c4c0b8 50%, #ffffff 100%)',
  blacks: 'linear-gradient(90deg, #0e0d0c 0%, #69655f 50%, #c9c5bd 100%)',
  temp: 'linear-gradient(90deg, #4d7ccb 0%, #aaa7a1 50%, #dfa14b 100%)',
  tint: 'linear-gradient(90deg, #42994e 0%, #aaa7a1 50%, #b64ea8 100%)',
  vibrance: 'linear-gradient(90deg, #96938e 0%, #b8b4ad 50%, #d65b38 100%)',
  saturation: 'linear-gradient(90deg, #8f8c87 0%, #b8b4ad 50%, #c8432f 100%)',
  dehaze: 'linear-gradient(90deg, #c9c5be 0%, #aaa69f 50%, #3d3a36 100%)',
  soft: 'linear-gradient(90deg, color-mix(in srgb, var(--ink) 10%, var(--paper)), color-mix(in srgb, var(--accent) 58%, var(--paper)))',
  vignette: 'linear-gradient(90deg, #d3cfc8 0%, #7a756e 55%, #2a2724 100%)',
  grain: 'linear-gradient(90deg, #d0ccc5 0%, #8f8a83 55%, #5f5a54 100%)',
  blur: 'linear-gradient(90deg, #d6d2cb 0%, #9a958e 55%, #5a554f 100%)',
}

function fmtSigned(decimals = 0) {
  return (v: number) => {
    const epsilon = 0.5 * Math.pow(10, -decimals)
    const rounded = Math.abs(v) < epsilon ? 0 : v
    const text = decimals ? rounded.toFixed(decimals) : String(Math.round(rounded))
    return (rounded > 0 ? '+' : '') + text
  }
}
const fmtPercent = (v: number) => `${Math.round(v)}%`
const fmtFractionPercent = (v: number) => `${Math.round(v * 100)}%`
const fmtDecimalPercent = (v: number) => `${v.toFixed(1)}%`
const fmtDegrees = (v: number) => {
  const rounded = Math.abs(v) < 0.05 ? 0 : v
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}°`
}
const fmtPlain = (v: number) => String(Math.round(v))
const fmtSize = (v: number) => v.toFixed(1)

function withSlider(recipe: Recipe, key: keyof Sliders, value: number): Recipe {
  const next: Recipe = { ...recipe }
  next[key] = value
  return next
}

function sliderFor(recipe: Recipe, change: Change, key: keyof Sliders, label: string, previewLabel = label) {
  return {
    onPreview: (value: number) => change(withSlider(recipe, key, value), previewLabel, true),
    onCommit: (value: number) => change(withSlider(recipe, key, value), label, false),
  }
}

function withFrame(recipe: Recipe, patch: Partial<Frame>): Recipe {
  return { ...recipe, frame: { ...recipe.frame, ...patch } }
}

function withText(recipe: Recipe, index: number, patch: Partial<TextLayer>): Recipe {
  return {
    ...recipe,
    text: recipe.text.map((layer, i) => (i === index ? { ...layer, ...patch } : layer)),
  }
}

const cleanDateText = (value: string) => value.replace(/[^0-9 '.\/-]/g, '').slice(0, 12)

function maxCrop(img: { w: number; h: number }, geo: Geometry): Crop {
  const ar = aspectValue(img, geo)
  if (!ar) return [0, 0, 1, 1]
  const [fw, fh] = frameSize(img, geo)
  const k = ar / (fw / fh)
  const w = k >= 1 ? 1 : k
  const h = k >= 1 ? 1 / k : 1
  return [(1 - w) / 2, (1 - h) / 2, w, h]
}

function sameCrop(a: readonly number[], b: readonly number[]): boolean {
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-3)
}

// A crop counts as automatic when it is exactly what the current aspect and
// rotation produce; anything else is a hand-made crop worth preserving.
function isAutoCrop(img: { w: number; h: number }, geo: Geometry): boolean {
  return sameCrop(geo.crop, fitCrop(img, geo, maxCrop(img, geo)))
}

function blurMaskIndex(recipe: Recipe): number {
  const byName = recipe.masks.findIndex(mask => mask.name === 'Background blur')
  if (byName >= 0) return byName
  return recipe.masks.findIndex(mask => mask.type === 'subject' && mask.invert && mask.adj.blur > 0)
}

function geoEdited(geo: Geometry): boolean {
  return geo.angle !== 0 || geo.rot !== 0 || geo.flipH || geo.flipV
    || (geo.perspV ?? 0) !== 0 || (geo.perspH ?? 0) !== 0
    || geo.aspect !== 'orig' || !sameCrop(geo.crop, [0, 0, 1, 1])
}

function finishEdited(recipe: Recipe): boolean {
  const f = recipe.frame
  return recipe.sharpen !== 0 || recipe.vignette !== 0 || recipe.grain !== 0
    || recipe.nr !== 0 || recipe.nrColor !== 0 || recipe.halation !== 0 || recipe.bloom !== 0
    || recipe.grainSize !== 25 || recipe.grainRough !== 50
    || f.style !== 'none' || f.size !== 5 || f.color !== '#f3efe6' || f.aspect !== 'fit'
    || f.date || f.dateText !== '' || recipe.text.length > 0 || blurMaskIndex(recipe) >= 0
}

// Everything a look thumbnail depends on except the look itself, so changing
// the selected look never restarts the thumbnail queue.
function thumbSignature(recipe: Recipe): string {
  const numbers: number[] = []
  for (const [key, value] of Object.entries(recipe)) {
    if (typeof value === 'number' && key !== 'lookAmt' && key !== 'lookMood') numbers.push(value)
  }
  return JSON.stringify({
    numbers,
    curve: recipe.curve,
    hsl: recipe.hsl,
    grade: recipe.grade,
    geo: recipe.geo,
    masks: recipe.masks.map(mask => [
      mask.type, mask.name, mask.on, mask.invert, mask.opacity, mask.adj,
      mask.raster ? mask.raster.length : 0, mask.raster ? mask.raster[0] : 0,
    ]),
    frame: recipe.frame,
    text: recipe.text,
    spots: recipe.spots,
  })
}

const imageIds = new WeakMap<OpenPhoto, number>()
let nextImageId = 1
function imageIdOf(image: OpenPhoto): number {
  let id = imageIds.get(image)
  if (!id) {
    id = nextImageId++
    imageIds.set(image, id)
  }
  return id
}

async function referenceGrid(file: File): Promise<PixelGrid> {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 360 / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(8, Math.round(bitmap.width * scale))
    const h = Math.max(8, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2D canvas unavailable')
    ctx.drawImage(bitmap, 0, 0, w, h)
    const data = ctx.getImageData(0, 0, w, h).data
    return { px: new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice(), w, h }
  } finally {
    bitmap.close()
  }
}

function More({
  id,
  open,
  edited,
  onToggle,
  children,
}: {
  id: string
  open: boolean
  edited: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <div className="insp-more-wrap">
      <Button
        className={open ? 'insp-more is-open' : 'insp-more'}
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <span className="insp-more-text">More{edited && <span className="insp-dot" aria-hidden="true" />}</span>
        <ChevronDown className="insp-chevron" aria-hidden="true" />
      </Button>
      {open && <div className="insp-more-body" id={id}>{children}</div>}
    </div>
  )
}

function FrameSwatch({ style }: { style: FrameStyle }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const x = canvas.getContext('2d')
    if (!x) return
    const W = 112, H = 84
    canvas.width = W
    canvas.height = H
    x.clearRect(0, 0, W, H)
    const frame: Frame = { style, size: style === 'none' ? 0 : 8, color: '#c9b79a', aspect: 'fit', date: false, dateText: '' }
    const layout = frameLayout(60, 40, frame) ?? { W: 60, H: 40, x: 0, y: 0, w: 60, h: 40, r: 0, or: 0 }
    const k = Math.min(98 / layout.W, 70 / layout.H)
    const ox = (W - layout.W * k) / 2
    const oy = (H - layout.H * k) / 2
    const ph: Rect = [ox + layout.x * k, oy + layout.y * k, 60 * k, 40 * k]
    const gradient = x.createLinearGradient(0, ph[1], 0, ph[1] + ph[3])
    gradient.addColorStop(0, '#6b7c93')
    gradient.addColorStop(0.55, '#c99a6a')
    gradient.addColorStop(1, '#3b3a36')
    x.fillStyle = gradient
    x.beginPath()
    rrect(x, ph[0], ph[1], ph[2], ph[3], layout.r * k)
    x.fill()
    if (style !== 'none') {
      paintFrame(x, [ox, oy, layout.W * k, layout.H * k], ph, frame, layout, k, { frameNo: 7 }, false)
    } else {
      x.strokeStyle = 'rgba(33,31,28,.28)'
      x.lineWidth = 1
      x.setLineDash([3, 3])
      x.strokeRect(ph[0] + 0.5, ph[1] + 0.5, ph[2] - 1, ph[3] - 1)
    }
  }, [style])
  return <canvas ref={ref} className="insp-frame-swatch" aria-hidden="true" />
}

type PanelBase = { image: OpenPhoto; recipe: Recipe; change: Change; notify: Notify }

type LooksPanelProps = PanelBase & {
  thumbs: Record<string, string>
  versions: RuleVersion[] | null
  versionsOpen: boolean
  versionRun: number
  onToggleVersions: () => void
  onApplyVersion: (version: RuleVersion) => void
}

function LooksPanel({
  image,
  recipe,
  change,
  notify,
  thumbs,
  versions,
  versionsOpen,
  versionRun,
  onToggleVersions,
  onApplyVersion,
}: LooksPanelProps) {
  const latest = useRef(recipe)
  latest.current = recipe
  const fileRef = useRef<HTMLInputElement>(null)
  const busy = useRef(false)
  const [vibeBusy, setVibeBusy] = useState(false)
  const [vibeDrag, setVibeDrag] = useState(false)

  async function handleVibe(file: File) {
    if (busy.current) return
    busy.current = true
    setVibeBusy(true)
    try {
      const reference = await referenceGrid(file)
      const next = matchVibe(reference, image.grid, latest.current)
      const name = file.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'reference'
      change(next, `Vibe: ${name}`, false)
      notify(`Matched the vibe of ${file.name}`)
    } catch {
      notify('That file could not be read as a picture.')
    } finally {
      busy.current = false
      setVibeBusy(false)
    }
  }

  function selectLook(id: string) {
    if (recipe.look === id) return
    const look = lookById(id)
    const next: Recipe = { ...recipe, look: id }
    if (id !== 'none') next.lookAmt = LOOK_AMT0
    change(next, id === 'none' ? 'Look: original' : `Look: ${look.name}`, false)
  }

  const lookOff = recipe.look === 'none'

  return (
    <>
      <Button
        className={versionsOpen ? 'insp-pill is-open' : 'insp-pill'}
        aria-expanded={versionsOpen}
        onClick={onToggleVersions}
      >
        <span className="insp-pill-icon"><Layers aria-hidden="true" /></span>
        <span className="insp-pill-text">
          <b>Three versions</b>
          <em>Natural · Warm · Moody</em>
        </span>
        <ChevronDown className="insp-pill-chevron" aria-hidden="true" />
      </Button>

      {versionsOpen && versions && (
        <div className="insp-versions">
          {versions.map((version, i) => {
            const thumb = thumbs[`version-${versionRun}-${i}`]
            return (
              <Button key={version.name} className="insp-version" onClick={() => onApplyVersion(version)} title={version.note}>
                <span className="insp-version-thumb">
                  {thumb ? <img src={thumb} alt="" draggable={false} /> : <span className="ui-skeleton" aria-hidden="true" />}
                </span>
                <span className="insp-version-copy">
                  <span className="insp-version-name">{version.name}</span>
                  <span className="insp-version-note">{version.note}</span>
                </span>
              </Button>
            )
          })}
        </div>
      )}

      <div className="insp-look-groups">
        {LOOK_GROUPS.map(group => (
          <section className="insp-look-group" key={group.title} aria-label={group.title}>
            <h3 className="insp-group-title">{group.title}</h3>
            <div className="insp-look-grid">
              {group.looks.map(look => {
                const name = look.id === 'none' ? 'Original' : look.name
                const thumb = thumbs[look.id]
                return (
                  <Toggle
                    key={look.id}
                    className="insp-look"
                    pressed={recipe.look === look.id}
                    onPressedChange={() => selectLook(look.id)}
                    aria-label={name}
                    title={look.tag ? `${name} — ${look.tag}` : name}
                  >
                    <span className="insp-look-frame">
                      {thumb
                        ? <img src={thumb} alt="" draggable={false} />
                        : <span className="ui-skeleton" aria-hidden="true" />}
                    </span>
                    <span className="insp-look-name">{name}</span>
                  </Toggle>
                )
              })}
            </div>
          </section>
        ))}
      </div>

      <div className="insp-stack">
        <Slider
          label="Look strength"
          value={recipe.lookAmt}
          min={0}
          max={100}
          step={1}
          defaultValue={LOOK_AMT0}
          format={fmtPercent}
          gradient={GRAD.enhance}
          disabled={lookOff}
          title="Strength of the film look"
          onPreview={v => change({ ...recipe, lookAmt: v }, 'Look strength', true)}
          onCommit={v => change({ ...recipe, lookAmt: v }, `Look strength ${Math.round(v)}%`, false)}
        />
        <Slider
          label="Mood"
          value={recipe.lookMood}
          min={-100}
          max={100}
          step={1}
          defaultValue={0}
          format={fmtSigned(0)}
          gradient={GRAD.contrast}
          disabled={lookOff}
          title="Drag left for calmer, right for bolder"
          onPreview={v => change({ ...recipe, lookMood: v }, 'Look mood', true)}
          onCommit={v => change({ ...recipe, lookMood: v }, 'Look mood', false)}
        />
        {lookOff && <Note>Pick a look to tune its strength and mood.</Note>}
      </div>

      <div
        className={vibeDrag ? 'insp-vibe-wrap is-dragging' : 'insp-vibe-wrap'}
        onDragOver={event => {
          if (Array.from(event.dataTransfer.types).includes('Files')) {
            event.preventDefault()
            event.stopPropagation()
            setVibeDrag(true)
          }
        }}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setVibeDrag(false)
        }}
        onDrop={event => {
          event.preventDefault()
          event.stopPropagation()
          setVibeDrag(false)
          const file = event.dataTransfer.files?.[0]
          if (file) void handleVibe(file)
        }}
      >
        <Button
          className="insp-vibe"
          disabled={vibeBusy}
          onClick={() => fileRef.current?.click()}
          title="Use any photo as a style reference — film still, screenshot, anything"
        >
          {vibeBusy ? <LoaderCircle className="ui-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
          {vibeBusy ? 'Reading reference…' : 'Match a vibe…'}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void handleVibe(file)
          }}
        />
      </div>
      <Note>Drop a reference photo here to match its light, color and grain.</Note>
    </>
  )
}

function LightPanel({ recipe, change }: PanelBase) {
  const [more, setMore] = useState(false)
  const moreEdited = recipe.whites !== 0 || recipe.blacks !== 0 || recipe.clarity !== 0 || recipe.texture !== 0
  const slider = (key: keyof Sliders, label: string) => sliderFor(recipe, change, key, label)
  return (
    <>
      <div className="insp-stack">
        <Slider
          label="Brighten" value={recipe.exposure} min={-5} max={5} step={0.05} defaultValue={0}
          format={fmtSigned(2)} gradient={GRAD.exposure} title="Exposure"
          {...slider('exposure', 'Brighten')}
        />
        <Slider
          label="Contrast" value={recipe.contrast} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.contrast} title="Soft on the left, punchy on the right"
          {...slider('contrast', 'Contrast')}
        />
        <Slider
          label="Highlights" value={recipe.highlights} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.highlights}
          title="Drag left to recover bright areas, right to brighten them"
          {...slider('highlights', 'Highlights')}
        />
        <Slider
          label="Shadows" value={recipe.shadows} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.shadows}
          title="Drag right to lift shadows, left to deepen them"
          {...slider('shadows', 'Shadows')}
        />
      </div>
      <More id="insp-more-light" open={more} edited={moreEdited} onToggle={() => setMore(v => !v)}>
        <Slider
          label="Whites" value={recipe.whites} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.whites} {...slider('whites', 'Whites')}
        />
        <Slider
          label="Blacks" value={recipe.blacks} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.blacks} {...slider('blacks', 'Blacks')}
        />
        <Slider
          label="Clarity" value={recipe.clarity} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.soft} {...slider('clarity', 'Clarity')}
        />
        <Slider
          label="Texture" value={recipe.texture} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.soft} {...slider('texture', 'Texture')}
        />
      </More>
    </>
  )
}

function ColorPanel({ recipe, change }: PanelBase) {
  const [more, setMore] = useState(false)
  const moreEdited = recipe.tint !== 0 || recipe.dehaze !== 0
  const slider = (key: keyof Sliders, label: string) => sliderFor(recipe, change, key, label)
  return (
    <>
      <div className="insp-stack">
        <Slider
          label="Warmth" value={recipe.temp} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.temp} title="Cooler on the left, warmer on the right"
          {...slider('temp', 'Warmth')}
        />
        <Slider
          label="Vibrance" value={recipe.vibrance} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.vibrance} title="Lifts muted colors first"
          {...slider('vibrance', 'Vibrance')}
        />
        <Slider
          label="Richness" value={recipe.saturation} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.saturation} title="Overall color depth"
          {...slider('saturation', 'Richness')}
        />
      </div>
      <More id="insp-more-color" open={more} edited={moreEdited} onToggle={() => setMore(v => !v)}>
        <Slider
          label="Tint" value={recipe.tint} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.tint} title="Green on the left, magenta on the right"
          {...slider('tint', 'Tint')}
        />
        <Slider
          label="Dehaze" value={recipe.dehaze} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.dehaze} title="Clear haze on the right, add softness on the left"
          {...slider('dehaze', 'Dehaze')}
        />
      </More>
    </>
  )
}

function CropPanel({ image, recipe, change, notify }: PanelBase) {
  const [more, setMore] = useState(false)
  const cropBase = useRef<Crop | null>(null)
  const img = image.source
  const geo = recipe.geo
  const moreEdited = (geo.perspV ?? 0) !== 0 || (geo.perspH ?? 0) !== 0
  // Saved-file size in original pixels, not the downscaled editing preview.
  const [ow, oh] = fullOutSize(img, recipe)

  function refit(next: Geometry): Crop {
    const base = cropBase.current
      ?? (isAutoCrop(img, geo) ? maxCrop(img, next) : (geo.crop.slice() as Crop))
    if (cropBase.current === null) cropBase.current = base
    return fitCrop(img, next, base)
  }

  function setAngle(value: number, preview: boolean) {
    const next: Geometry = { ...geo, angle: value }
    next.crop = refit(next)
    if (!preview) cropBase.current = null
    change({ ...recipe, geo: next }, preview ? 'Straighten' : `Straighten ${fmtDegrees(value)}`, preview)
  }

  function setPerspective(key: 'perspV' | 'perspH', value: number, preview: boolean) {
    const next: Geometry = key === 'perspV' ? { ...geo, perspV: value } : { ...geo, perspH: value }
    next.crop = refit(next)
    if (!preview) cropBase.current = null
    const label = key === 'perspV' ? 'Perspective vertical' : 'Perspective horizontal'
    change({ ...recipe, geo: next }, preview ? label : `${label} ${fmtSigned(0)(value)}`, preview)
  }

  function setAspect(id: Aspect, name: string) {
    if (geo.aspect === id) return
    cropBase.current = null
    const next: Geometry = { ...geo, aspect: id }
    if (id !== 'free') next.crop = fitCrop(img, next, maxCrop(img, next))
    change({ ...recipe, geo: next }, `Aspect ${name}`, false)
  }

  function rotate(delta: -1 | 1) {
    cropBase.current = null
    const next: Geometry = { ...geo, rot: (geo.rot + delta + 4) % 4 }
    if (geo.aspect && geo.aspect !== 'orig' && geo.aspect !== 'free' && geo.aspect !== '1:1') {
      const [a, c] = geo.aspect.split(':')
      const swapped = `${c}:${a}`
      if (ASPECTS.some(([id]) => id === swapped)) next.aspect = swapped as Aspect
    }
    next.crop = fitCrop(img, next, maxCrop(img, next))
    change({ ...recipe, geo: next }, delta > 0 ? 'Rotate right' : 'Rotate left', false)
  }

  function flipH() {
    cropBase.current = null
    const crop = geo.crop.slice() as Crop
    crop[0] = 1 - crop[0] - crop[2]
    const next: Geometry = { ...geo, flipH: !geo.flipH, crop, angle: -geo.angle, perspH: -(geo.perspH ?? 0) }
    change({ ...recipe, geo: next }, 'Flip horizontal', false)
  }

  function flipV() {
    cropBase.current = null
    const crop = geo.crop.slice() as Crop
    crop[1] = 1 - crop[1] - crop[3]
    const next: Geometry = { ...geo, flipV: !geo.flipV, crop, angle: -geo.angle, perspV: -(geo.perspV ?? 0) }
    change({ ...recipe, geo: next }, 'Flip vertical', false)
  }

  function level() {
    if (geo.rot || geo.flipH || geo.flipV) {
      notify('Auto level works before rotating or flipping')
      return
    }
    const found = autoLevel(image.grid)
    if (found === null) {
      notify('No clear horizon or level line found')
      return
    }
    if (Math.abs(found) < 0.13) {
      notify('It already looks level')
      return
    }
    const angle = Math.max(-45, Math.min(45, Math.round(found * 10) / 10))
    cropBase.current = null
    const next: Geometry = { ...geo, angle }
    const base = isAutoCrop(img, geo) ? maxCrop(img, next) : (geo.crop.slice() as Crop)
    next.crop = fitCrop(img, next, base)
    change({ ...recipe, geo: next }, `Auto level ${fmtDegrees(angle)}`, false)
    notify(`Leveled by ${Math.abs(angle).toFixed(1)}°`)
  }

  function reset() {
    if (!geoEdited(geo)) return
    cropBase.current = null
    change({ ...recipe, geo: newRecipe().geo }, 'Crop reset', false)
  }

  return (
    <>
      <Section first title="Aspect" aria-label="Aspect"
        aside={<span className="ui-count" title="Size of the saved file">Saves at {ow} × {oh} px</span>}>
        <div className="insp-chip-grid insp-aspects">
          {ASPECT_CHOICES.map(([id, ratio, shape]) => {
            const label = shape ? `${ratio} ${shape}` : ratio
            return (
              <Chip
                key={id}
                pressed={geo.aspect === id}
                onPressedChange={() => setAspect(id, label)}
                title={id === 'orig' ? 'Keep the photo’s own aspect' : id === 'free' ? 'Crop to any shape' : label}
                aria-label={label}
              >
                {shape ? <><b>{ratio}</b><small>{shape}</small></> : ratio}
              </Chip>
            )
          })}
        </div>
      </Section>

      <div className="insp-stack">
        <Slider
          label="Straighten" value={geo.angle} min={-45} max={45} step={0.1} defaultValue={0}
          format={fmtDegrees} gradient={GRAD.contrast} title="Straighten the horizon"
          onPreview={v => setAngle(v, true)}
          onCommit={v => setAngle(v, false)}
        />
        <Button className="insp-wide" onClick={level} title="Find the horizon and straighten automatically">
          <ScanLine aria-hidden="true" /> Auto level
        </Button>
        <SectionTitle>Rotate &amp; flip</SectionTitle>
        <div className="insp-actions" role="group" aria-label="Rotate and flip">
          <Button aria-label="Rotate left" title="Rotate left" onClick={() => rotate(-1)}><RotateCcw aria-hidden="true" /></Button>
          <Button aria-label="Rotate right" title="Rotate right" onClick={() => rotate(1)}><RotateCw aria-hidden="true" /></Button>
          <Button aria-label="Flip horizontal" title="Flip horizontal" onClick={flipH}><FlipHorizontal2 aria-hidden="true" /></Button>
          <Button aria-label="Flip vertical" title="Flip vertical" onClick={flipV}><FlipVertical2 aria-hidden="true" /></Button>
        </div>
      </div>

      <More id="insp-more-crop" open={more} edited={moreEdited} onToggle={() => setMore(v => !v)}>
        <Slider
          label="Vertical" value={geo.perspV ?? 0} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.contrast} title="Vertical perspective"
          onPreview={v => setPerspective('perspV', v, true)}
          onCommit={v => setPerspective('perspV', v, false)}
        />
        <Slider
          label="Horizontal" value={geo.perspH ?? 0} min={-100} max={100} step={1} defaultValue={0}
          format={fmtSigned(0)} gradient={GRAD.contrast} title="Horizontal perspective"
          onPreview={v => setPerspective('perspH', v, true)}
          onCommit={v => setPerspective('perspH', v, false)}
        />
      </More>

      <div className="insp-crop-foot">
        <span />
        <Button variant="ghost" size="sm" disabled={!geoEdited(geo)} onClick={reset}>Reset crop</Button>
      </div>
    </>
  )
}

function FinishPanel({ image, recipe, change, notify }: PanelBase) {
  const latest = useRef(recipe)
  latest.current = recipe
  const [more, setMore] = useState(false)
  const [sel, setSel] = useState(0)
  const [blurBusy, setBlurBusy] = useState(false)
  const dateDirty = useRef(false)
  const textDirty = useRef<Set<number>>(new Set())

  const blurIx = blurMaskIndex(recipe)
  const blurMask = blurIx >= 0 ? recipe.masks[blurIx] : undefined
  const moreEdited = recipe.nr !== 0 || recipe.nrColor !== 0 || recipe.halation !== 0 || recipe.bloom !== 0
    || recipe.grainSize !== 25 || recipe.grainRough !== 50
  const frame = recipe.frame
  const layers = recipe.text
  const activeIndex = layers.length ? Math.min(sel, layers.length - 1) : -1
  const active = activeIndex >= 0 ? layers[activeIndex] : undefined

  function setFrame(patch: Partial<Frame>, label: string, preview = false) {
    change(withFrame(recipe, patch), label, preview)
  }

  function selectFrameStyle(id: FrameStyle, name: string) {
    if (frame.style === id) return
    const patch: Partial<Frame> = { style: id }
    if (id !== 'none' && id !== 'film' && frame.size < 2) patch.size = 5
    setFrame(patch, `Frame: ${name}`)
  }

  function setDateText(value: string, preview: boolean) {
    const clean = cleanDateText(value)
    change(withFrame(recipe, { dateText: clean }), 'Date text', preview)
  }

  async function addBackgroundBlur() {
    if (blurBusy || blurMaskIndex(latest.current) >= 0) return
    if (latest.current.masks.length >= MAX_MASKS) {
      notify(`A photo can carry ${MAX_MASKS} masks. Remove one to add another.`)
      return
    }
    setBlurBusy(true)
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0))
      let detected: { raster: Uint8Array; cover: number }
      if (image.cpu) {
        detected = subjectMask(proxyPlanes(image.grid))
      } else {
        const temp = new EngineSession(image.source)
        try {
          detected = temp.detectMask('subject')
        } finally {
          temp.dispose()
        }
      }
      if (detected.cover < 0.03) {
        notify('No clear subject found to keep sharp.')
        return
      }
      const mask = newMask('subject', { raster: detected.raster, name: 'Background blur', invert: true })
      mask.adj.blur = 55
      const current = latest.current
      change({ ...current, masks: [...current.masks, mask] }, 'Background blur', false)
      notify('Background blurred — the subject stays sharp.')
    } catch {
      notify('Could not blur the background on this photo.')
    } finally {
      setBlurBusy(false)
    }
  }

  function updateBlur(value: number, preview: boolean) {
    const index = blurMaskIndex(recipe)
    if (index < 0) return
    const masks = recipe.masks.map((mask, i) => (
      i === index ? { ...mask, adj: { ...mask.adj, blur: value } } : mask
    ))
    change({ ...recipe, masks }, 'Background blur strength', preview)
  }

  function removeBlur() {
    const index = blurMaskIndex(recipe)
    if (index < 0) return
    change({ ...recipe, masks: recipe.masks.filter((_, i) => i !== index) }, 'Background blur removed', false)
    notify('Background blur removed')
  }

  function addText() {
    if (layers.length >= 4) {
      notify('Four text layers is the limit')
      return
    }
    const y = frame.style === 'instant' ? 0.92 : ([0.86, 0.14, 0.5][layers.length] ?? 0.5)
    const layer: TextLayer = {
      t: 'Your words',
      font: frame.style === 'instant' ? 'hand' : 'serif',
      size: 7,
      x: 0.5,
      y,
      color: frame.style === 'instant' || frame.style === 'white' ? '#1c1c1c' : '#ffffff',
      align: 'center',
    }
    setSel(layers.length)
    change({ ...recipe, text: [...layers, layer] }, 'Text added', false)
  }

  function removeText(index: number) {
    const nextText = layers.filter((_, i) => i !== index)
    setSel(Math.max(0, nextText.length - 1))
    textDirty.current.clear()
    change({ ...recipe, text: nextText }, 'Text removed', false)
  }

  function editText(index: number, patch: Partial<TextLayer>, label: string, preview: boolean) {
    change(withText(recipe, index, patch), label, preview)
  }

  return (
    <>
      <div className="insp-stack">
        <Slider
          label="Sharpen" value={recipe.sharpen} min={0} max={150} step={1} defaultValue={0}
          format={fmtPlain} gradient={GRAD.soft} title="Bring out fine detail"
          onPreview={v => change(withSlider(recipe, 'sharpen', v), 'Sharpen', true)}
          onCommit={v => change(withSlider(recipe, 'sharpen', v), 'Sharpen', false)}
        />
        <Slider
          label="Vignette" value={Math.max(0, Math.min(100, -recipe.vignette))} min={0} max={100} step={1} defaultValue={0}
          format={fmtPercent} gradient={GRAD.vignette} title="Darken the corners"
          onPreview={v => change(withSlider(recipe, 'vignette', -v), 'Vignette', true)}
          onCommit={v => change(withSlider(recipe, 'vignette', -v), 'Vignette', false)}
        />
      </div>

      <Section title="Background blur" aria-label="Background blur">
        {blurMask ? (
          <div className="insp-blur-active">
            <Slider
              label="Blur strength" value={blurMask.adj.blur} min={0} max={100} step={1} defaultValue={55}
              format={fmtPercent} gradient={GRAD.blur} title="Softness of the background"
              onPreview={v => updateBlur(v, true)}
              onCommit={v => updateBlur(v, false)}
            />
            <div className="insp-blur-row">
              <Note>Subject stays sharp</Note>
              <IconButton variant="danger" aria-label="Remove background blur" title="Remove background blur" onClick={removeBlur}>
                <Trash2 aria-hidden="true" />
              </IconButton>
            </div>
          </div>
        ) : (
          <>
            <Button className="insp-wide" onClick={() => void addBackgroundBlur()} disabled={blurBusy} title="Find the subject and blur what is behind it">
              {blurBusy ? <LoaderCircle className="ui-spin" aria-hidden="true" /> : <Aperture aria-hidden="true" />}
              {blurBusy ? 'Finding the subject…' : 'Blur background'}
            </Button>
            <Note>Keeps your subject sharp and softly blurs what’s behind it.</Note>
          </>
        )}
      </Section>

      <div className="insp-stack">
        <Slider
          label="Film grain" value={recipe.grain} min={0} max={100} step={1} defaultValue={0}
          format={fmtPercent} gradient={GRAD.grain} title="Add fine film texture"
          onPreview={v => change(withSlider(recipe, 'grain', v), 'Film grain', true)}
          onCommit={v => change(withSlider(recipe, 'grain', v), 'Film grain', false)}
        />
      </div>

      <More id="insp-more-finish" open={more} edited={moreEdited} onToggle={() => setMore(v => !v)}>
        <Slider
          label="Noise reduction" value={recipe.nr} min={0} max={100} step={1} defaultValue={0}
          format={fmtPercent} gradient={GRAD.blur} title="Smooth sensor noise"
          onPreview={v => change(withSlider(recipe, 'nr', v), 'Noise reduction', true)}
          onCommit={v => change(withSlider(recipe, 'nr', v), 'Noise reduction', false)}
        />
        <Slider
          label="Color noise" value={recipe.nrColor} min={0} max={100} step={1} defaultValue={0}
          format={fmtPercent} gradient={GRAD.blur}
          onPreview={v => change(withSlider(recipe, 'nrColor', v), 'Color noise', true)}
          onCommit={v => change(withSlider(recipe, 'nrColor', v), 'Color noise', false)}
        />
        <Slider
          label="Halation" value={recipe.halation} min={0} max={100} step={1} defaultValue={0}
          format={fmtPercent} gradient={GRAD.grain}
          onPreview={v => change(withSlider(recipe, 'halation', v), 'Halation', true)}
          onCommit={v => change(withSlider(recipe, 'halation', v), 'Halation', false)}
        />
        <Slider
          label="Bloom" value={recipe.bloom} min={0} max={100} step={1} defaultValue={0}
          format={fmtPercent} gradient={GRAD.grain}
          onPreview={v => change(withSlider(recipe, 'bloom', v), 'Bloom', true)}
          onCommit={v => change(withSlider(recipe, 'bloom', v), 'Bloom', false)}
        />
        <Slider
          label="Grain size" value={recipe.grainSize} min={0} max={100} step={1} defaultValue={25}
          format={fmtPercent} gradient={GRAD.grain}
          onPreview={v => change(withSlider(recipe, 'grainSize', v), 'Grain size', true)}
          onCommit={v => change(withSlider(recipe, 'grainSize', v), 'Grain size', false)}
        />
        <Slider
          label="Grain roughness" value={recipe.grainRough} min={0} max={100} step={1} defaultValue={50}
          format={fmtPercent} gradient={GRAD.grain}
          onPreview={v => change(withSlider(recipe, 'grainRough', v), 'Grain roughness', true)}
          onCommit={v => change(withSlider(recipe, 'grainRough', v), 'Grain roughness', false)}
        />
      </More>

      <Section title={<>Frames &amp; Date Stamp</>} aria-label="Frames and date stamp">
        <div className="insp-frame-grid">
          {FRAME_STYLES.map(([id, name]) => (
            <Toggle
              key={id}
              className="insp-frame-tile"
              pressed={frame.style === id}
              onPressedChange={() => selectFrameStyle(id, name)}
              aria-label={`Frame: ${name}`}
              title={name}
            >
              <FrameSwatch style={id} />
              <span className="insp-frame-name">{name}</span>
            </Toggle>
          ))}
        </div>

        <div className="insp-frame-row">
          <span className="insp-mini-label">Format</span>
          <div className="insp-chip-row">
            {FRAME_ASPECTS.map(id => (
              <Chip
                key={id}
                pressed={frame.aspect === id}
                onPressedChange={() => { if (frame.aspect !== id) setFrame({ aspect: id }, `Format ${FRAME_ASPECT_LABELS[id]}`) }}
              >
                {FRAME_ASPECT_LABELS[id]}
              </Chip>
            ))}
          </div>
        </div>

        {frame.style !== 'none' && (
          <Slider
            label="Border width" value={frame.size} min={0} max={30} step={0.5} defaultValue={5}
            format={fmtDecimalPercent} gradient={GRAD.soft} title="Width of the frame border"
            onPreview={v => setFrame({ size: v }, 'Border width', true)}
            onCommit={v => setFrame({ size: v }, 'Border width')}
          />
        )}

        {frame.style === 'color' && (
          <div className="insp-frame-row">
            <span className="insp-mini-label">Color</span>
            <div className="insp-swatches" role="group" aria-label="Frame color">
              {FRAME_COLORS.map(({ value, name }) => (
                <Swatch
                  key={value}
                  color={value}
                  name={name}
                  pressed={frame.color === value}
                  onPressedChange={() => { if (frame.color !== value) setFrame({ color: value }, 'Frame color') }}
                />
              ))}
            </div>
          </div>
        )}

        <label className="insp-row">
          <span className="insp-row-label">Date stamp</span>
          <Switch
            className="insp-switch"
            checked={frame.date}
            onCheckedChange={checked => setFrame({ date: checked }, checked ? 'Date stamp on' : 'Date stamp off')}
            aria-label="Date stamp"
          >
            <SwitchThumb className="insp-switch-thumb" />
          </Switch>
        </label>
        {frame.date && (
          <div className="insp-date-row ui-field">
            <label className="ui-field-label" htmlFor="insp-date-text">Imprint text (leave empty for the photo’s date)</label>
            <input
              id="insp-date-text"
              className="ui-input"
              value={frame.dateText}
              maxLength={12}
              placeholder="’26  12  18"
              aria-label="Date stamp text"
              onFocus={() => { dateDirty.current = false }}
              onChange={event => {
                dateDirty.current = true
                setDateText(event.target.value, true)
              }}
              onBlur={event => {
                if (!dateDirty.current) return
                dateDirty.current = false
                setDateText(event.target.value, false)
              }}
              onKeyDown={event => {
                event.stopPropagation()
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
            />
          </div>
        )}

        <div className="insp-text-block">
          <div className="ui-section-head">
            <h4 className="insp-mini-title">Text</h4>
            <Button
              size="sm"
              onClick={addText}
              disabled={layers.length >= 4}
              title={layers.length >= 4 ? 'Four text layers is the limit' : 'Add a line of text'}
            >
              <Plus aria-hidden="true" /> Add text
            </Button>
          </div>
          {layers.length > 0 && (
            <>
              <div className="insp-text-list">
                {layers.map((layer, i) => (
                  <div key={i} className={i === activeIndex ? 'insp-text-row is-selected' : 'insp-text-row'}>
                    <input
                      className="ui-input"
                      value={layer.t}
                      maxLength={80}
                      placeholder="Your words"
                      aria-label={`Text layer ${i + 1}`}
                      onFocus={() => setSel(i)}
                      onChange={event => {
                        textDirty.current.add(i)
                        editText(i, { t: event.target.value }, 'Text edited', true)
                      }}
                      onBlur={event => {
                        if (!textDirty.current.has(i)) return
                        textDirty.current.delete(i)
                        editText(i, { t: event.target.value }, 'Text edited', false)
                      }}
                      onKeyDown={event => {
                        event.stopPropagation()
                        if (event.key === 'Enter') event.currentTarget.blur()
                      }}
                    />
                    <IconButton
                      variant="danger"
                      aria-label={`Delete text layer ${i + 1}`}
                      title="Delete text"
                      onClick={() => removeText(i)}
                    >
                      <Trash2 aria-hidden="true" />
                    </IconButton>
                  </div>
                ))}
              </div>
              {active && (
                <div className="insp-text-controls">
                  <label className="insp-field ui-field-row">
                    <span className="ui-field-label insp-field-label">Typeface</span>
                    <span className="insp-select-wrap">
                      <select
                        className="ui-select"
                        value={active.font}
                        aria-label="Typeface"
                        onChange={event => editText(activeIndex, { font: event.target.value as TextFont }, 'Typeface', false)}
                        onKeyDown={event => event.stopPropagation()}
                      >
                        {TEXT_FONTS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </select>
                      <ChevronDown aria-hidden="true" />
                    </span>
                  </label>
                  <div className="insp-inline-row">
                    <div className="insp-swatches" role="group" aria-label="Text color">
                      {TEXT_COLORS.map(({ value, name }) => (
                        <Swatch
                          key={value}
                          color={value}
                          name={name}
                          pressed={active.color === value}
                          onPressedChange={() => { if (active.color !== value) editText(activeIndex, { color: value }, 'Text color', false) }}
                        />
                      ))}
                    </div>
                    <div className="insp-align" role="group" aria-label="Text alignment">
                      {ALIGN_CHOICES.map(([align, label, Icon]) => (
                        <IconToggle
                          key={align}
                          pressed={active.align === align}
                          onPressedChange={() => { if (active.align !== align) editText(activeIndex, { align }, 'Text alignment', false) }}
                          aria-label={label}
                          title={label}
                        >
                          <Icon aria-hidden="true" />
                        </IconToggle>
                      ))}
                    </div>
                  </div>
                  <Slider
                    label="Text size" value={active.size} min={2} max={30} step={0.5} defaultValue={7}
                    format={fmtSize} gradient={GRAD.soft}
                    onPreview={v => editText(activeIndex, { size: v }, 'Text size', true)}
                    onCommit={v => editText(activeIndex, { size: v }, 'Text size', false)}
                  />
                  <Slider
                    label="Horizontal position" value={active.x} min={0} max={1} step={0.01} defaultValue={0.5}
                    format={fmtFractionPercent}
                    onPreview={v => editText(activeIndex, { x: v }, 'Text position', true)}
                    onCommit={v => editText(activeIndex, { x: v }, 'Text position', false)}
                  />
                  <Slider
                    label="Vertical position" value={active.y} min={0} max={1} step={0.01} defaultValue={0.5}
                    format={fmtFractionPercent}
                    onPreview={v => editText(activeIndex, { y: v }, 'Text position', true)}
                    onCommit={v => editText(activeIndex, { y: v }, 'Text position', false)}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </Section>
    </>
  )
}

export function Inspector({ image, recipe, change, notify, intensity, setIntensity, enhanced,
    tab: tabProp, setTab: setTabProp, onEnhance, onResetAll, histogram }: InspectorProps) {
  const [ownTab, setOwnTab] = useState<TabId>('looks')
  const tab = tabProp ?? ownTab
  const setTab = setTabProp ?? setOwnTab
  // Live histogram of the downsampled edited canvas; painted only while the
  // panel is visible, on each completed render.
  const histRef = useRef<HTMLCanvasElement>(null)
  const histTick = histogram?.tick ?? 0
  useEffect(() => {
    const cv = histRef.current
    const pixels = histogram?.read()
    if (!cv || !pixels) return
    paintHistogram(cv, histFrom(pixels))
  }, [histTick, histogram])
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const thumbsRef = useRef<Record<string, string>>({})
  const recipeRef = useRef(recipe)
  recipeRef.current = recipe

  const imageId = imageIdOf(image)
  const baseSig = useMemo(() => thumbSignature(recipe), [recipe])
  const rawSig = `${imageId}:${baseSig}`
  const [thumbSig, setThumbSig] = useState(rawSig)
  const lastImageId = useRef(imageId)
  const activeSig = lastImageId.current !== imageId ? rawSig : thumbSig

  useEffect(() => {
    if (rawSig === thumbSig) {
      lastImageId.current = imageId
      return
    }
    const imageChanged = lastImageId.current !== imageId
    // Look thumbnails refresh only while the Looks tab is open, so editing text
    // or frame settings elsewhere never queues background renders.
    if (!imageChanged && tab !== 'looks') return
    const delay = imageChanged ? 0 : 260
    lastImageId.current = imageId
    const timer = setTimeout(() => setThumbSig(rawSig), delay)
    return () => clearTimeout(timer)
  }, [rawSig, thumbSig, imageId, tab])

  const [versions, setVersions] = useState<RuleVersion[] | null>(null)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [versionRun, setVersionRun] = useState(0)

  useEffect(() => {
    setVersions(null)
    setVersionsOpen(false)
  }, [image])

  const sessionRef = useRef<EngineSession | null>(null)
  const sessionImageRef = useRef<OpenPhoto | null>(null)
  const glOkRef = useRef(true)
  const lastBatchSig = useRef('')

  useEffect(() => () => {
    sessionRef.current?.dispose()
    sessionRef.current = null
    sessionImageRef.current = null
  }, [])

  // One reusable EngineSession renders every look (and version) thumbnail in
  // turn, on its own canvas and never through the editor's session.
  useEffect(() => {
    let cancelled = false
    if (lastBatchSig.current !== activeSig) {
      lastBatchSig.current = activeSig
      thumbsRef.current = {}
      setThumbs({})
    }
    const jobs: ThumbJob[] = LOOK_IDS.map(id => ({ id, look: id }))
    if (versionsOpen && versions) {
      versions.forEach((version, i) => jobs.push({ id: `version-${versionRun}-${i}`, recipe: version.p }))
    }
    const pending = jobs.filter(job => !thumbsRef.current[job.id])
    if (!pending.length) return

    let session = sessionRef.current
    if (session && sessionImageRef.current !== image) {
      session.dispose()
      session = null
      sessionRef.current = null
      sessionImageRef.current = null
    }
    if (!session) {
      session = new EngineSession(image.source)
      sessionRef.current = session
      sessionImageRef.current = image
      glOkRef.current = !image.cpu
    }
    const active = session
    const base = cloneRecipe(recipeRef.current)
    let first = true

    const run = async () => {
      for (const job of pending) {
        if (cancelled) return
        if (!first) await new Promise<void>(resolve => setTimeout(resolve, 0))
        first = false
        if (cancelled) return
        try {
          if (job.look !== undefined) {
            base.look = job.look
            base.lookAmt = LOOK_AMT0
          }
          Object.assign(active.recipe, job.look !== undefined ? base : cloneRecipe(job.recipe!))
          const [ow, oh] = outSize(image.source, active.recipe.geo)
          const scale = Math.min(1, THUMB_LONG / Math.max(ow, oh))
          const w = Math.max(8, Math.round(ow * scale))
          const h = Math.max(8, Math.round(oh * scale))
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          if (!ctx) continue
          let pixels: Uint8Array | undefined
          if (glOkRef.current) {
            try {
              pixels = active.renderGL(w, h, { scale, sel: -1, seed: 0 })
            } catch {
              glOkRef.current = false
            }
          }
          if (pixels) {
            for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
            const data = new Uint8ClampedArray(pixels.buffer as ArrayBuffer, pixels.byteOffset, pixels.byteLength)
            ctx.putImageData(new ImageData(data, w, h), 0, 0)
          } else {
            const after = active.render2D(w, h, false).after
            ctx.drawImage(after, 0, 0)
          }
          if (cancelled) return
          const url = canvas.toDataURL('image/jpeg', 0.84)
          thumbsRef.current = { ...thumbsRef.current, [job.id]: url }
          setThumbs(prev => ({ ...prev, [job.id]: url }))
        } catch {
          // A single failed thumbnail must not stall the rest of the queue.
        }
      }
    }
    void run()
    return () => { cancelled = true }
  }, [image, activeSig, versionsOpen, versions, versionRun])

  function toggleVersions() {
    if (versionsOpen) {
      setVersionsOpen(false)
      return
    }
    try {
      const current = recipeRef.current
      setVersions(ruleVersions(image.grid, current).map(version => ({
        ...version, p: { ...version.p, frame: current.frame, text: current.text },
      })))
      setVersionRun(n => n + 1)
      setVersionsOpen(true)
    } catch {
      notify('Could not work out versions for this photo.')
    }
  }

  function applyVersion(version: RuleVersion) {
    const { frame, text, geo, masks, spots } = recipeRef.current
    change(cloneRecipe({ ...version.p, frame, text, geo, masks, spots }), `Version: ${version.name}`, false)
    setVersionsOpen(false)
    notify(`Applied the ${version.name} version`)
  }

  const edits: Record<TabId, boolean> = {
    looks: recipe.look !== 'none' || recipe.lookMood !== 0,
    light: recipe.exposure !== 0 || recipe.contrast !== 0 || recipe.highlights !== 0 || recipe.shadows !== 0
      || recipe.whites !== 0 || recipe.blacks !== 0 || recipe.clarity !== 0 || recipe.texture !== 0,
    color: recipe.temp !== 0 || recipe.tint !== 0 || recipe.vibrance !== 0 || recipe.saturation !== 0 || recipe.dehaze !== 0,
    crop: geoEdited(recipe.geo),
    finish: finishEdited(recipe),
  }

  const baseProps: PanelBase = { image, recipe, change, notify }

  return (
    <div className="insp-panel ui-panel">
      <div className="insp-head">
        <h2 className="insp-title">Adjustments</h2>
        {onResetAll && <button className="insp-reset" type="button" onClick={onResetAll}>Reset all</button>}
      </div>
      {histogram && <canvas ref={histRef} className="insp-histogram" width={268} height={64} role="img" aria-label="RGB histogram" />}
      {onEnhance && <Button variant="default" className="insp-auto" onClick={onEnhance}><Sparkles aria-hidden="true" />Auto enhance</Button>}
      <section className="insp-enhance" data-active={enhanced || undefined} aria-label="Enhancement intensity">
        <div className="insp-enhance-head">
          <span className="insp-enhance-title"><Sparkles aria-hidden="true" /> Enhance</span>
          <span
            className="insp-enhance-state"
            title={enhanced ? 'Tune how strongly Enhance is applied' : 'Run Enhance to tune its strength'}
          >
            {enhanced ? 'On' : 'Off'}
          </span>
        </div>
        <Slider
          label="Intensity"
          ariaLabel="Enhancement intensity"
          value={enhanced ? intensity : 0}
          min={0}
          max={100}
          step={1}
          defaultValue={100}
          format={enhanced ? fmtPercent : () => 'Off'}
          gradient={enhanced ? GRAD.enhance : undefined}
          disabled={!enhanced}
          title={enhanced ? 'How strongly Enhance is applied' : 'Run Auto enhance first to tune its strength'}
          onPreview={v => setIntensity(v, true)}
          onCommit={v => setIntensity(v, false)}
        />
        {!enhanced && <p className="insp-enhance-hint">Run Auto enhance to tune its strength. Your other edits are unaffected.</p>}
      </section>

      <Tabs value={tab} onValueChange={value => { if (value) setTab(value as TabId) }} className="insp-tabs">
        <div className="insp-tabs-bar">
          <TabsList className="insp-tabs-list" aria-label="Adjustment sections">
            <TabsIndicator className="insp-tabs-indicator" />
            {TABS.map(([id, label]) => (
              <TabsTab key={id} value={id} className="insp-tab" title={edits[id] ? `${label} · edited` : undefined}>
                <span className="insp-tab-text">
                  {label}
                  {edits[id] && (
                    <>
                      <span className="insp-dot" aria-hidden="true" />
                      <span className="sr-only"> (edited)</span>
                    </>
                  )}
                </span>
              </TabsTab>
            ))}
          </TabsList>
          {Object.values(edits).some(Boolean) && (
            <p className="insp-legend" aria-hidden="true"><span className="insp-dot" /> Edited section</p>
          )}
        </div>

        <TabsPanel value="looks" className="insp-tab-panel" keepMounted>
          <LooksPanel
            {...baseProps}
            thumbs={thumbs}
            versions={versions}
            versionsOpen={versionsOpen}
            versionRun={versionRun}
            onToggleVersions={toggleVersions}
            onApplyVersion={applyVersion}
          />
        </TabsPanel>
        <TabsPanel value="light" className="insp-tab-panel" keepMounted>
          <LightPanel {...baseProps} />
        </TabsPanel>
        <TabsPanel value="color" className="insp-tab-panel" keepMounted>
          <ColorPanel {...baseProps} />
        </TabsPanel>
        <TabsPanel value="crop" className="insp-tab-panel" keepMounted>
          <CropPanel {...baseProps} />
        </TabsPanel>
        <TabsPanel value="finish" className="insp-tab-panel" keepMounted>
          <FinishPanel {...baseProps} />
        </TabsPanel>
      </Tabs>
    </div>
  )
}
