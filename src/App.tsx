import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { open } from '@tauri-apps/plugin-dialog'
import { Button } from '@ui-sdk/react/button'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { ArrowLeft, FolderOpen } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Welcome } from './features/home/Welcome'
import { Viewer } from './features/editor/Viewer'
import { extensions, type Photo } from './photos'
import { Appearance } from './ui/Appearance'

const desktop = isTauri()

export function App() {
  const input = useRef<HTMLInputElement>(null)
  const [{ photos, id }, setBatch] = useState<{ photos: Photo[]; id: number }>({ photos: [], id: 0 })
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')

  function show(items: Photo[]) {
    setError('')
    setBatch(previous => ({ photos: items, id: previous.id + 1 }))
  }

  function fromPaths(paths: string[]) {
    show(paths.map(path => ({ name: path.split('/').pop()!, path })))
  }

  function fromFiles(files: FileList) {
    if (files.length) show(Array.from(files, file => ({ name: file.name, file })))
  }

  async function choose() {
    if (!desktop) return input.current?.click()
    try {
      const paths = await open({ multiple: true, filters: [{ name: 'Photos', extensions }] })
      if (paths?.length) fromPaths(paths)
    } catch {
      setError('Could not open the file picker. Try dropping a photo instead.')
    }
  }

  useShortcut('mod+o', choose, { description: 'Open Photos' })
  useShortcut(photos.length ? 'Escape' : null, () => show([]))

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      if (event.clipboardData?.files.length) fromFiles(event.clipboardData.files)
    }
    window.addEventListener('paste', paste)
    const listener = desktop && getCurrentWebviewWindow().onDragDropEvent(({ payload }) => {
      setDragging(payload.type === 'enter' || payload.type === 'over')
      if (payload.type === 'drop') fromPaths(payload.paths)
    }).catch(() => setError('Finder drop is unavailable. Use Open Photos instead.'))
    return () => {
      window.removeEventListener('paste', paste)
      if (listener) void listener.then(unlisten => unlisten?.())
    }
  }, [])

  return (
    <div className="app"
      onDragOver={event => { event.preventDefault(); if (!desktop) setDragging(true) }}
      onDragLeave={event => { if (!event.relatedTarget) setDragging(false) }}
      onDrop={event => {
        event.preventDefault()
        setDragging(false)
        if (!desktop) fromFiles(event.dataTransfer.files)
      }}
    >
      <header data-tauri-drag-region>
        {photos.length > 0 && <>
          <Button onClick={() => show([])} title="Back (Esc)"><ArrowLeft /> Back</Button>
          <Button onClick={choose}><FolderOpen /> Open Photos</Button>
        </>}
        <div className="ml-auto flex items-center gap-2"><Appearance /></div>
      </header>
      <input hidden type="file" multiple ref={input} accept={extensions.map(ext => `.${ext}`).join(',')}
        onChange={event => {
          if (event.target.files) fromFiles(event.target.files)
          event.target.value = ''
        }} />
      {error && <p role="alert">{error}</p>}
      {photos.length
        ? <Viewer key={id} photos={photos} />
        : <Welcome open={choose} openSample={(name, url) => show([{ name, url }])} />}
      {dragging && <div className="drop" role="status">Drop to open photos</div>}
    </div>
  )
}
