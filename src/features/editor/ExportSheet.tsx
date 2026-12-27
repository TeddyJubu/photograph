import { Progress, ProgressIndicator, ProgressTrack } from '@ui-sdk/react/progress'
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { Switch, SwitchThumb } from '@ui-sdk/react/switch'
import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle'
import {
  Columns2, Download, Film, GalleryHorizontal, Image as ImageIcon, LoaderCircle,
  Printer, Smartphone, Sparkles, X,
} from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { saveCopy } from '../../delivery'
import { renderExport, type ExportOptions } from '../../engine/export'
import { outSize } from '../../engine/math/geometry'
import type { Recipe } from '../../engine/model/recipe'
import { openPhoto, type OpenPhoto } from '../../engine/open'
import { exportReplay, replayDims, type ReplayStep } from '../../engine/replay'
import {
  exportDims, exportOutDims, fullOutSize,
  type ExportSize, type SizeOptions,
} from '../../engine/tiles'
import type { Photo } from '../../photos'
import { Button, IconButton, Slider } from '../../ui'
import './export.css'

type Preset = 'quick' | 'post' | 'story' | 'carousel' | 'print' | 'pair' | 'replay'
type Format = 'jpg' | 'png' | 'webp'
type Sharpness = 0 | 1 | 2 | 3
type SlideAspect = '4:5' | '1:1'

const PRESET_ORDER: readonly Preset[] = [
  'quick', 'post', 'story', 'carousel', 'print', 'pair', 'replay',
]

const FORMAT_NAMES: Record<Format, string> = { jpg: 'JPEG', png: 'PNG', webp: 'WebP' }

const PRESET_META: Record<Preset, { title: string; sub: string; icon: typeof Sparkles }> = {
  quick: { title: 'Quick Save', sub: 'Best quality · full resolution', icon: Sparkles },
  post: { title: 'Post', sub: '4:5 · 1080 × 1350', icon: ImageIcon },
  story: { title: 'Story', sub: '9:16 · 1080 × 1920', icon: Smartphone },
  carousel: { title: 'Carousel', sub: 'Seamless · 3–10 slides', icon: GalleryHorizontal },
  print: { title: 'High-Res Print', sub: 'Full resolution · print ready', icon: Printer },
  pair: { title: 'Before/After Pair', sub: 'Original beside your edit', icon: Columns2 },
  replay: { title: 'Edit Replay Video', sub: 'MP4 timelapse · plays History', icon: Film },
}

const SHARPNESS_OPTIONS: readonly { value: Sharpness; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 1, label: 'Low' },
  { value: 2, label: 'Standard' },
  { value: 3, label: 'High' },
]

const CRC32_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC32_TABLE[n] = c >>> 0
}

function crc32(bytes: Uint8Array<ArrayBuffer>): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

type ZipEntry = { name: string; data: Uint8Array<ArrayBuffer> }

// Small stored (uncompressed) ZIP writer for the carousel slides. No dependency needed.
function createZip(entries: readonly ZipEntry[]): Blob {
  const encoder = new TextEncoder()
  const now = new Date()
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31)
  const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31)
  const localParts: BlobPart[] = []
  const centralParts: BlobPart[] = []
  let offset = 0
  let centralSize = 0
  for (const entry of entries) {
    const name = encoder.encode(entry.name)
    const crc = crc32(entry.data)
    const size = entry.data.length
    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true)
    lv.setUint16(8, 0, true)
    lv.setUint16(10, dosTime, true)
    lv.setUint16(12, dosDate, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, name.length, true)
    lv.setUint16(28, 0, true)
    local.set(name, 30)
    localParts.push(local, entry.data)

    const central = new Uint8Array(46 + name.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, dosTime, true)
    cv.setUint16(14, dosDate, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, name.length, true)
    cv.setUint16(30, 0, true)
    cv.setUint16(32, 0, true)
    cv.setUint16(34, 0, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, 0, true)
    cv.setUint32(42, offset, true)
    central.set(name, 46)
    centralParts.push(central)
    centralSize += central.length
    offset += local.length + size
  }
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)
  return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' })
}

function abortError(): Error {
  const error = new Error('Export cancelled.')
  error.name = 'AbortError'
  return error
}

function isAbortError(reason: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true
  return Boolean(reason && typeof reason === 'object' && 'name' in reason && reason.name === 'AbortError')
}

function openDialogElement(dialog: HTMLDialogElement | null): void {
  if (!dialog || dialog.open || dialog.hasAttribute('open')) return
  try {
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
  } catch {
    dialog.setAttribute('open', '')
  }
  if (!dialog.open && !dialog.hasAttribute('open')) dialog.setAttribute('open', '')
}

function closeDialogElement(dialog: HTMLDialogElement | null): void {
  if (!dialog || (!dialog.open && !dialog.hasAttribute('open'))) return
  try {
    if (typeof dialog.close === 'function') dialog.close()
  } catch { /* fall through to removing the attribute */ }
  if (dialog.open || dialog.hasAttribute('open')) dialog.removeAttribute('open')
}

function clampSlides(value: number): number {
  return Math.min(10, Math.max(3, Math.round(value)))
}

function clampQuality(value: number): number {
  return Math.min(100, Math.max(30, Math.round(value)))
}

function fileStem(name: string): string {
  const base = name.split(/[\\/]/).pop() || 'photo'
  const dot = base.lastIndexOf('.')
  const stem = (dot > 0 ? base.slice(0, dot) : base).trim()
  return stem || 'photo'
}

function replayExtension(blob: Blob): 'mp4' | 'webm' {
  return (blob.type || '').toLowerCase().includes('mp4') ? 'mp4' : 'webm'
}

function exportSizeFor(effectiveMP: number | null): ExportSize {
  return effectiveMP ? { mode: 'mp', mp: effectiveMP } : { mode: 'full' }
}

function requestedRenderDims(
  image: OpenPhoto,
  recipe: Recipe,
  preset: Preset,
  effectiveMP: number | null,
  slides: number,
): [number, number] | null {
  if (preset === 'replay') return null
  const cpu = image.cpu ? { cpu: true } : {}
  if (preset === 'carousel') {
    return exportDims(image.source, recipe, {
      size: { mode: 'long', long: 1080 * slides },
      layout: 'single',
      ...cpu,
    })
  }
  if (preset === 'post' || preset === 'story') {
    const [fw, fh] = fullOutSize(image.source, recipe)
    const W = 1080
    const H = preset === 'post' ? 1350 : 1920
    const scale = Math.min(1, Math.max(W / fw, H / fh) * 1.02)
    return [Math.max(8, Math.round(fw * scale)), Math.max(8, Math.round(fh * scale))]
  }
  let [w, h] = exportDims(image.source, recipe, {
    size: exportSizeFor(effectiveMP),
    layout: preset === 'pair' ? 'pair' : 'single',
    ...cpu,
  })
  if (preset === 'pair') {
    const limit = Math.min(1, 4096 / Math.max(w, h))
    w = Math.round(w * limit)
    h = Math.round(h * limit)
  }
  return [w, h]
}

// A capped working copy is enough for small shares, but larger exports need the
// uncapped original so renderExport never runs out of pixels.
function needsOriginal(
  image: OpenPhoto,
  recipe: Recipe,
  preset: Preset,
  effectiveMP: number | null,
  slides: number,
): boolean {
  const { source } = image
  const origW = source.origW ?? source.w
  const origH = source.origH ?? source.h
  if (origW <= source.w + 1 && origH <= source.h + 1) return false
  const dims = requestedRenderDims(image, recipe, preset, effectiveMP, slides)
  if (!dims) return false
  const [w, h] = outSize(source, recipe.geo)
  return dims[0] > w + 1 || dims[1] > h + 1
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number | undefined,
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted()
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (signal.aborted) {
        reject(signal.reason ?? abortError())
        return
      }
      if (!blob || !blob.size) {
        reject(new Error('Could not encode the carousel slides.'))
        return
      }
      resolve(blob)
    }, type, quality)
  })
}

async function renderCarousel(
  active: OpenPhoto,
  recipe: Recipe,
  settings: { slides: number; aspect: SlideAspect; quality: number; sharpness: Sharpness; stem: string },
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
): Promise<Blob> {
  const { slides, aspect, quality, sharpness, stem } = settings
  const result = await renderExport(active.source, recipe, {
    fmt: 'jpg',
    q: quality,
    sharp: sharpness,
    layout: 'single',
    size: { mode: 'long', long: 1080 * slides },
    exif: false,
    ...(active.cpu ? { cpu: true } : {}),
    signal,
    onProgress: fraction => onProgress(fraction * 0.7),
  })
  signal.throwIfAborted()
  const bitmap = await createImageBitmap(result.blob)
  try {
    signal.throwIfAborted()
    const width = 1080
    const height = aspect === '1:1' ? 1080 : 1350
    const totalWidth = width * slides
    const scale = Math.max(totalWidth / bitmap.width, height / bitmap.height)
    const drawWidth = bitmap.width * scale
    const drawHeight = bitmap.height * scale
    const offsetX = (totalWidth - drawWidth) / 2
    const offsetY = (height - drawHeight) / 2
    const files: ZipEntry[] = []
    for (let i = 0; i < slides; i++) {
      signal.throwIfAborted()
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Not enough memory for this carousel. Choose fewer slides.')
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, offsetX - i * width, offsetY, drawWidth, drawHeight)
      const blob = await canvasToBlob(canvas, 'image/jpeg', quality / 100, signal)
      files.push({
        name: `${stem}-carousel-${String(i + 1).padStart(2, '0')}.jpg`,
        data: new Uint8Array(await blob.arrayBuffer()),
      })
      onProgress(0.7 + (0.25 * (i + 1)) / slides)
    }
    signal.throwIfAborted()
    return createZip(files)
  } finally {
    bitmap.close()
  }
}

export function ExportSheet(props: {
  photo: Photo
  image: OpenPhoto
  recipe: Recipe
  steps: ReplayStep[]
  onClose: () => void
  notify: (message: string) => void
}) {
  const { photo, image, recipe, steps, onClose, notify } = props
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closedRef = useRef(false)
  const mountedRef = useRef(true)
  const operationRef = useRef<AbortController | null>(null)
  // The uncapped original, decoded once per sheet (in the background as soon as
  // the settings need it) and released when the sheet closes.
  const originalRef = useRef<{ promise: Promise<OpenPhoto>; abort: AbortController } | null>(null)
  const original = useCallback(() => {
    if (!originalRef.current) {
      const abort = new AbortController()
      const promise = openPhoto(photo, abort.signal, true)
      const entry = { promise, abort }
      originalRef.current = entry
      // A failed decode is retried by the next save rather than cached.
      promise.catch(() => { if (originalRef.current === entry) originalRef.current = null })
    }
    return originalRef.current.promise
  }, [photo])
  const backdropDown = useRef<boolean | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [moreBelow, setMoreBelow] = useState(false)
  const checkOverflow = useCallback(() => {
    const el = bodyRef.current
    if (el) setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 4)
  }, [])
  useEffect(() => {
    const el = bodyRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(checkOverflow)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [checkOverflow])
  const titleId = useId()
  const noteId = useId()

  const [preset, setPreset] = useState<Preset>('quick')
  const [format, setFormat] = useState<Format>('jpg')
  const [quality, setQuality] = useState(92)
  const [sharpness, setSharpness] = useState<Sharpness>(1)
  const [maxMP, setMaxMP] = useState('')
  const [keepExif, setKeepExif] = useState(true)
  const [mark, setMark] = useState(false)
  const [slideAspect, setSlideAspect] = useState<SlideAspect>('4:5')
  const [slides, setSlides] = useState(() => {
    try {
      const [ow, oh] = outSize(image.source, recipe.geo)
      return Math.min(10, Math.max(3, Math.round((ow / oh) * 1.25)))
    } catch {
      return 3
    }
  })
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const effectiveMP = useMemo(() => {
    const parsed = Number.parseFloat(maxMP)
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(200, Math.max(0.1, parsed)) : null
  }, [maxMP])

  const closeSheet = useCallback(() => {
    if (closedRef.current) return
    closedRef.current = true
    closeDialogElement(dialogRef.current)
    onClose()
  }, [onClose])

  const dismiss = useCallback(() => {
    operationRef.current?.abort(abortError())
    operationRef.current = null
    closeSheet()
  }, [closeSheet])

  useEffect(() => {
    mountedRef.current = true
    closedRef.current = false
    const dialog = dialogRef.current
    openDialogElement(dialog)
    return () => {
      mountedRef.current = false
      closedRef.current = true
      operationRef.current?.abort(abortError())
      operationRef.current = null
      const entry = originalRef.current
      originalRef.current = null
      if (entry) {
        entry.abort.abort(abortError())
        entry.promise.then(opened => {
          try { opened.close() } catch { /* cleanup is best effort */ }
        }, () => {})
      }
      closeDialogElement(dialog)
    }
  }, [])

  useEffect(() => {
    if (preset !== 'replay' && needsOriginal(image, recipe, preset, effectiveMP, slides)) {
      original().catch(() => {}) // errors surface when Save awaits it
    }
  }, [original, image, recipe, preset, effectiveMP, slides])

  const dimensions = useMemo(() => {
    try {
      if (preset === 'replay') {
        const dims = replayDims(image.source, recipe.geo)
        return `${dims.w} × ${dims.h} px`
      }
      if (preset === 'carousel') {
        return `${slides} slides · 1080 × ${slideAspect === '1:1' ? 1080 : 1350} px`
      }
      const options: SizeOptions = {
        layout: preset === 'pair' ? 'pair' : 'single',
        ...(preset === 'post' || preset === 'story' ? { target: preset } : {}),
        ...(preset === 'post' || preset === 'story' ? {} : { size: exportSizeFor(effectiveMP) }),
        ...(image.cpu ? { cpu: true } : {}),
      }
      const [w, h] = exportOutDims(image.source, recipe, options)
      return `${w} × ${h} px`
    } catch {
      return ''
    }
  }, [preset, image, recipe, effectiveMP, slides, slideAspect])

  const replayUnavailable = preset === 'replay' && steps.length < 2
  // What the save produces: file type, count and how the photo is fitted.
  const outcome = useMemo(() => {
    const type = FORMAT_NAMES[format]
    const framed = recipe.frame.style !== 'none'
    switch (preset) {
      case 'post': return `1 ${type} · ${framed ? 'frame reshaped to 4:5' : 'photo cropped to fill 4:5'}`
      case 'story': return `1 ${type} · ${framed ? 'frame reshaped to 9:16' : 'photo fitted on a blurred 9:16 backdrop'}`
      case 'carousel': return `1 ZIP · ${slides} JPEG slides cut from the photo`
      case 'pair': return `1 ${type} · original and edit side by side`
      case 'replay': return '1 video · MP4, or WebM where MP4 is unavailable'
      default: return `1 ${type} · full resolution`
    }
  }, [preset, format, recipe.frame.style, slides])
  const imagePreset = preset !== 'replay'
  const showFormat = preset !== 'replay' && preset !== 'carousel'
  const showQuality = preset !== 'replay'
  const showSharpness = preset !== 'replay'
  const showMaxMP = preset === 'quick' || preset === 'print' || preset === 'pair'
  const showExif = preset !== 'replay' && preset !== 'carousel'
  const showMark = preset !== 'replay' && preset !== 'carousel'
  const qualityDisabled = format === 'png' && preset !== 'carousel'

  async function runSave(): Promise<void> {
    if (operationRef.current) return
    if (replayUnavailable) {
      const message = 'Make an edit first: the replay plays your History.'
      setError(message)
      setStatus('')
      notify(message)
      return
    }
    const controller = new AbortController()
    operationRef.current = controller
    const { signal } = controller
    const stem = fileStem(photo.name)
    const reportProgress = (fraction: number) => {
      if (signal.aborted || !mountedRef.current) return
      setProgress(Math.max(0, Math.min(1, fraction)))
    }
    setBusy(true)
    setError('')
    setProgress(0)
    setStatus(preset === 'replay' ? 'Recording replay…' : 'Preparing…')
    try {
      if (preset === 'replay') {
        const blob = await exportReplay(image.source, steps, { signal, onProgress: reportProgress })
        if (signal.aborted || !mountedRef.current) return
        const fileName = `${stem}-replay.${replayExtension(blob)}`
        setStatus('Saving…')
        setProgress(1)
        const saved = await saveCopy(blob, fileName)
        if (signal.aborted || !mountedRef.current) return
        if (!saved) {
          setStatus('Not saved.')
          notify('Not saved.')
          return
        }
        const dims = replayDims(image.source, recipe.geo)
        notify(`Saved ${fileName} · ${dims.w} × ${dims.h}`)
        closeSheet()
        return
      }

      let active = image
      if (needsOriginal(image, recipe, preset, effectiveMP, slides)) {
        if (mountedRef.current) setStatus('Opening full-resolution original…')
        active = await original()
        if (signal.aborted || !mountedRef.current) return
      }
      if (signal.aborted) return

      if (preset === 'carousel') {
        if (mountedRef.current) setStatus('Rendering carousel…')
        const zip = await renderCarousel(
          active,
          recipe,
          { slides, aspect: slideAspect, quality, sharpness, stem },
          signal,
          reportProgress,
        )
        if (signal.aborted || !mountedRef.current) return
        const fileName = `${stem}-carousel.zip`
        setStatus('Saving…')
        setProgress(1)
        const saved = await saveCopy(zip, fileName)
        if (signal.aborted || !mountedRef.current) return
        if (!saved) {
          setStatus('Not saved.')
          notify('Not saved.')
          return
        }
        notify(`Saved ${fileName} · ${slides} slides`)
        closeSheet()
        return
      }

      if (mountedRef.current) setStatus('Rendering…')
      const options: ExportOptions = {
        fmt: format,
        q: quality,
        sharp: sharpness,
        layout: preset === 'pair' ? 'pair' : 'single',
        ...(preset === 'post' || preset === 'story' ? { target: preset } : {}),
        ...(preset === 'post' || preset === 'story' ? {} : { size: exportSizeFor(effectiveMP) }),
        mark,
        exif: keepExif,
        ...(active.cpu ? { cpu: true } : {}),
        signal,
        onProgress: reportProgress,
      }
      const result = await renderExport(active.source, recipe, options)
      if (signal.aborted || !mountedRef.current) return
      const suffix = preset === 'quick' ? '-photograph'
        : preset === 'post' ? '-post'
          : preset === 'story' ? '-story'
            : preset === 'print' ? '-print'
              : '-before-after'
      const fileName = `${stem}${suffix}.${result.fmt}`
      setStatus('Saving…')
      setProgress(1)
      const saved = await saveCopy(result.blob, fileName)
      if (signal.aborted || !mountedRef.current) return
      if (!saved) {
        setStatus('Not saved.')
        notify('Not saved.')
        return
      }
      notify(`Saved ${fileName} · ${result.w} × ${result.h}`)
      closeSheet()
    } catch (reason) {
      if (signal.aborted || isAbortError(reason) || !mountedRef.current) return
      const message = reason instanceof Error && reason.message
        ? reason.message
        : 'Export failed. Try a smaller size or format.'
      setError(message)
      setStatus('')
      notify(message)
    } finally {
      if (operationRef.current === controller) operationRef.current = null
      if (!signal.aborted && !closedRef.current && mountedRef.current) setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="export-sheet"
      aria-labelledby={titleId}
      aria-describedby={noteId}
      onCancel={event => {
        event.preventDefault()
        dismiss()
      }}
      onClose={event => {
        if (closedRef.current || event.currentTarget.open) return
        closedRef.current = true
        operationRef.current?.abort(abortError())
        operationRef.current = null
        onClose()
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          dismiss()
          return
        }
        if (event.key !== 'Tab') return
        const dialog = event.currentTarget
        const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])',
        )).filter(element => element.getClientRects().length > 0)
        if (!focusable.length) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        const active = document.activeElement
        if (!event.shiftKey && (active === last || !dialog.contains(active))) {
          event.preventDefault()
          first.focus()
        } else if (event.shiftKey && (active === first || !dialog.contains(active))) {
          event.preventDefault()
          last.focus()
        }
      }}
      onPointerDown={event => {
        backdropDown.current = event.target === event.currentTarget
      }}
      onClick={event => {
        if (event.target !== event.currentTarget) return
        if (backdropDown.current === false) {
          backdropDown.current = null
          return
        }
        backdropDown.current = null
        dismiss()
      }}
    >
      <div className="export-panel" data-more-below={moreBelow || undefined}>
        <header className="export-head">
          <div className="export-heading">
            <p className="export-kicker">Finish</p>
            <h2 id={titleId}>Export</h2>
            <p className="export-sub" id={noteId}>
              Rendered here from the original file. Nothing is uploaded.
            </p>
          </div>
          <IconButton className="export-icon-btn" aria-label="Close export" title="Close (Esc)" onClick={dismiss}>
            <X aria-hidden="true" />
          </IconButton>
        </header>

        <div className="export-body" ref={bodyRef} onScroll={checkOverflow}>
          <fieldset className="export-options" disabled={busy}>
            <legend className="export-sr-only">Export options</legend>

            <ToggleGroup
              className="export-presets"
              aria-label="Export type"
              value={[preset]}
              onValueChange={(values: Preset[]) => {
                const next = values[0]
                if (next) setPreset(next)
              }}
              deselectable={false}
            >
              {PRESET_ORDER.map(id => {
                const meta = PRESET_META[id]
                const Icon = meta.icon
                return (
                  <Toggle
                    key={id}
                    value={id}
                    aria-label={meta.title}
                    className={id === 'quick' ? 'export-preset export-preset-featured' : 'export-preset'}
                  >
                    <span className="export-preset-icon" aria-hidden="true"><Icon /></span>
                    <b className="export-preset-title">{meta.title}</b>
                    <span className="export-preset-sub">{meta.sub}</span>
                  </Toggle>
                )
              })}
            </ToggleGroup>

            <div className="export-summary" aria-live="polite">
              <span className="export-dims">{dimensions}</span>
              <span className="export-outcome">{outcome}</span>
              <span>Saved as a new copy · original untouched</span>
            </div>

            {preset === 'replay' && (
              <p className="export-hint" role="status">
                {steps.length < 2
                  ? 'Make an edit first: the replay plays your History.'
                  : 'Records your edit building up step by step, at up to 960 px, as MP4 when supported.'}
              </p>
            )}

            {preset === 'carousel' && (
              <div className="export-carousel-opts">
                <div className="export-field">
                  <Slider
                    className="export-slider"
                    label="Slides"
                    value={slides}
                    min={3}
                    max={10}
                    step={1}
                    defaultValue={3}
                    onPreview={value => setSlides(clampSlides(value))}
                    onCommit={value => setSlides(clampSlides(value))}
                  />
                </div>
                <div className="export-field">
                  <span className="export-label">Slide shape</span>
                  <SegmentedControl
                    className="export-seg"
                    aria-label="Slide shape"
                    value={slideAspect}
                    onValueChange={value => {
                      if (value === '4:5' || value === '1:1') setSlideAspect(value)
                    }}
                  >
                    <SegmentedControlItem value="4:5">4:5 portrait</SegmentedControlItem>
                    <SegmentedControlItem value="1:1">Square</SegmentedControlItem>
                  </SegmentedControl>
                </div>
                <p className="export-hint">
                  Saves a ZIP of numbered JPEG slides that join into one panorama.
                </p>
              </div>
            )}

            <details
              className="export-advanced"
              onToggle={event => {
                // Bring the expanded options above the fixed footer instead of
                // leaving them clipped below the fold.
                const el = event.currentTarget
                if (!el.open) return
                const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                requestAnimationFrame(() => el.scrollIntoView?.({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }))
              }}
            >
              <summary>Advanced export options</summary>
              <div className="export-advanced-body">
                {showFormat && (
                  <div className="export-field">
                    <span className="export-label">Format</span>
                    <SegmentedControl
                      className="export-seg"
                      aria-label="Format"
                      value={format}
                      onValueChange={value => {
                        if (value === 'jpg' || value === 'png' || value === 'webp') setFormat(value)
                      }}
                    >
                      <SegmentedControlItem value="jpg">JPEG</SegmentedControlItem>
                      <SegmentedControlItem value="png">PNG</SegmentedControlItem>
                      <SegmentedControlItem value="webp">WebP</SegmentedControlItem>
                    </SegmentedControl>
                  </div>
                )}

                {showQuality && (
                  <div className="export-field">
                    <Slider
                      className="export-slider"
                      label="Quality"
                      value={quality}
                      min={30}
                      max={100}
                      step={1}
                      defaultValue={92}
                      disabled={qualityDisabled}
                      format={value => (qualityDisabled ? 'Lossless' : `${Math.round(value)}%`)}
                      onPreview={value => setQuality(clampQuality(value))}
                      onCommit={value => setQuality(clampQuality(value))}
                    />
                  </div>
                )}

                {showSharpness && (
                  <div className="export-field">
                    <span className="export-label">Sharpness</span>
                    <SegmentedControl
                      className="export-seg"
                      aria-label="Sharpness"
                      value={String(sharpness)}
                      onValueChange={value => {
                        if (value === null) return
                        const next = Number(value)
                        if (next === 0 || next === 1 || next === 2 || next === 3) setSharpness(next)
                      }}
                    >
                      {SHARPNESS_OPTIONS.map(option => (
                        <SegmentedControlItem key={option.value} value={String(option.value)}>
                          {option.label}
                        </SegmentedControlItem>
                      ))}
                    </SegmentedControl>
                  </div>
                )}

                {showMaxMP && (
                  <label className="export-field export-field-inline">
                    <span className="export-label">Max megapixels</span>
                    <input
                      className="ui-input export-input"
                      type="number"
                      inputMode="decimal"
                      min="0.1"
                      max="200"
                      step="any"
                      placeholder="Original size…"
                      value={maxMP}
                      aria-label="Max megapixels"
                      onChange={event => setMaxMP(event.target.value)}
                    />
                  </label>
                )}

                {showExif && (
                  <label className="export-switch-row">
                    <span className="export-switch-copy">
                      <b>Keep EXIF camera data</b>
                      <small>{format === 'jpg' ? 'Camera settings only · GPS is never included' : 'JPEG only · stripped from this format'}</small>
                    </span>
                    <Switch
                      aria-label="Keep EXIF camera data"
                      checked={keepExif && format === 'jpg'}
                      disabled={format !== 'jpg'}
                      onCheckedChange={checked => setKeepExif(checked)}
                    >
                      <SwitchThumb />
                    </Switch>
                  </label>
                )}

                {showMark && (
                  <label className="export-switch-row">
                    <span className="export-switch-copy">
                      <b>Watermark</b>
                      <small>Corner mark · “edited in Photograph”</small>
                    </span>
                    <Switch aria-label="Watermark" checked={mark} onCheckedChange={checked => setMark(checked)}>
                      <SwitchThumb />
                    </Switch>
                  </label>
                )}
              </div>
            </details>
          </fieldset>
        </div>

        <footer className="export-foot">
          <div className="export-status" role="status" aria-live="polite">
            {error
              ? <span className="export-error" role="alert">{error}</span>
              : status
                ? <span>{status}{busy && progress > 0 && progress < 1 ? ` · ${Math.round(progress * 100)}%` : ''}</span>
                : <span>{imagePreset ? 'Ready when you are.' : 'Records your History.'}</span>}
          </div>
          {busy && (
            <Progress
              className="export-progress"
              value={Math.round(Math.max(0, Math.min(1, progress)) * 100)}
              aria-label="Export progress"
            >
              <ProgressTrack>
                <ProgressIndicator />
              </ProgressTrack>
            </Progress>
          )}
          <div className="export-actions">
            <Button className="export-btn export-cancel" onClick={dismiss}>Cancel</Button>
            <Button
              className="export-btn export-save"
              onClick={runSave}
              pendingAnnouncement="Saving"
            >
              <Download data-show="idle" aria-hidden="true" />
              <LoaderCircle data-show="pending" data-slot="spinner" aria-hidden="true" />
              <span data-show="idle">Save a Copy</span>
              <span data-show="pending">Saving…</span>
            </Button>
          </div>
        </footer>
      </div>
    </dialog>
  )
}
