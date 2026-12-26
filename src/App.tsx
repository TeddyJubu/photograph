import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { open } from '@tauri-apps/plugin-dialog'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Welcome } from './features/home/Welcome'
import { extensions, type Photo } from './photos'

const desktop = isTauri()
const Viewer = lazy(async () => ({ default: (await import('./features/editor/Viewer')).Viewer }))

export function App() {
  const input = useRef<HTMLInputElement>(null)
  const appendInput = useRef<HTMLInputElement>(null)
  const [{ photos, id }, setBatch] = useState<{ photos: Photo[]; id: number }>({ photos: [], id: 0 })
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')

  function show(items: Photo[]) {
    setError('')
    setBatch(previous => ({ photos: items, id: previous.id + 1 }))
  }

  function fromPaths(paths: string[], append = false) {
    const extensionOf = (path: string) => {
      const base = path.split(/[\\/]/).pop() ?? ''
      const dot = base.lastIndexOf('.')
      return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
    }
    const items = paths.filter(path => extensions.includes(extensionOf(path)))
    if (!items.length) {
      if (!append) setError('Choose a supported photo or camera RAW file.')
      return
    }
    const next = items.map(path => ({ name: path.split(/[\\/]/).pop() || path, path }))
    // Appending keeps the batch id so the viewer stays mounted.
    if (append) setBatch(previous => ({ ...previous, photos: [...previous.photos, ...next] }))
    else show(next)
  }

  function fromFiles(files: FileList, append = false) {
    if (!files.length) return
    const next = Array.from(files, file => ({ name: file.name, file }))
    if (append) setBatch(previous => ({ ...previous, photos: [...previous.photos, ...next] }))
    else show(next)
  }

  async function choose(append = false) {
    if (!desktop) return (append ? appendInput : input).current?.click()
    try {
      const paths = await open({ multiple: true, filters: [{ name: 'Photos', extensions }] })
      if (paths?.length) fromPaths(paths, append)
    } catch {
      setError('Could not open the file picker. Try dropping a photo instead.')
    }
  }

  useShortcut(desktop ? null : 'mod+o', () => void choose(), { description: 'Open photos' })
  useShortcut(photos.length ? 'Escape' : null, () => {
    if (!document.querySelector('dialog[open]') && !document.querySelector('.viewer[data-focus]')) show([])
  })

  const wasEditing = useRef(false)
  useEffect(() => {
    if (photos.length) {
      wasEditing.current = true
      return
    }
    if (!wasEditing.current) return
    wasEditing.current = false
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('.welcome .open')?.focus()
    })
  }, [photos.length])

  useEffect(() => {
    if (!desktop) return
    let live = true
    const drain = async () => {
      if (!live) return
      try {
        const paths = await invoke<string[]>('take_opened')
        if (live && paths.length) fromPaths(paths)
      } catch { setError('Could not receive Finder photos. Use Open photos instead.') }
    }
    // Listen before draining: a file opened during startup is either queued
    // already or triggers the listener, never lost between the two.
    const opened = listen('photos-ready', drain).then(unlisten => {
      void drain()
      return unlisten
    })
    const editingText = () => !!document.activeElement?.matches(
      'input:not([type=range]):not([type=checkbox]):not([type=radio]), textarea, [contenteditable=true]')
    let textFocus: boolean | undefined
    function syncEditMenu() {
      const focused = editingText()
      if (focused === textFocus) return
      textFocus = focused
      void invoke('text_editing', { focused }).catch(() => { textFocus = undefined })
    }
    document.addEventListener('focusin', syncEditMenu)
    document.addEventListener('focusout', syncEditMenu)
    syncEditMenu()
    const menu = listen<string>('photo-command', ({ payload }) => {
      if (!live) return
      if ((payload === 'undo' || payload === 'redo') && editingText()) return
      if (!document.querySelector('dialog[open]')) {
        if (payload === 'open') void choose()
        else window.dispatchEvent(new CustomEvent('photo-command', { detail: payload }))
      }
    })
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => {
      if (live) void invoke('first_paint', { stage: 'home' })
    }))
    return () => {
      live = false
      document.removeEventListener('focusin', syncEditMenu)
      document.removeEventListener('focusout', syncEditMenu)
      cancelAnimationFrame(frame)
      for (const subscription of [opened, menu]) void subscription.then(remove => remove())
    }
  }, [])

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      if (event.clipboardData?.files.length) fromFiles(event.clipboardData.files)
    }
    window.addEventListener('paste', paste)
    const listener = desktop && getCurrentWebviewWindow().onDragDropEvent(({ payload }) => {
      setDragging(payload.type === 'enter' || payload.type === 'over')
      if (payload.type === 'drop') fromPaths(payload.paths)
    }).catch(() => setError('Finder drop is unavailable. Use Open photos instead.'))
    return () => {
      window.removeEventListener('paste', paste)
      if (listener) void listener.then(unlisten => unlisten?.())
    }
  }, [])

  return (
    <div className="app"
      data-desktop={desktop || undefined}
      onDragOver={event => { event.preventDefault(); if (!desktop) setDragging(true) }}
      onDragLeave={event => { if (!event.relatedTarget) setDragging(false) }}
      onDropCapture={() => setDragging(false)}
      onDrop={event => {
        event.preventDefault()
        setDragging(false)
        if (!desktop) fromFiles(event.dataTransfer.files)
      }}
    >
      <input hidden type="file" multiple ref={input} accept={extensions.map(ext => `.${ext}`).join(',')}
        onChange={event => {
          if (event.target.files) fromFiles(event.target.files)
          event.target.value = ''
        }} />
      <input hidden type="file" multiple ref={appendInput} accept={extensions.map(ext => `.${ext}`).join(',')}
        onChange={event => {
          if (event.target.files) fromFiles(event.target.files, true)
          event.target.value = ''
        }} />
      {error && (
        <div className="app-error" role="alert">
          <span>{error}</span>
          <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => setError('')}>Dismiss</button>
        </div>
      )}
      {photos.length
        ? <Suspense fallback={<main className="opening"><p role="status">Opening editor…</p></main>}>
          <Viewer key={id} photos={photos}
            onBack={() => show([])} onOpen={() => void choose()} onImport={() => void choose(true)} />
        </Suspense>
        : <Welcome show={show} open={() => choose()} openSample={(name, url) => show([{ name, url }])} />}
      {dragging && <div className="drop" role="status">Drop to open photos</div>}
    </div>
  )
}
