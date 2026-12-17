import { Button } from '@ui-sdk/react/button'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { Toggle } from '@ui-sdk/react/toggle'
import { ChevronLeft, ChevronRight, Contrast } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { displayPhoto, type Photo } from '../../photos'

export function Viewer({ photos }: { photos: Photo[] }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [index, setIndex] = useState(0)
  const photo = photos[index]
  const [darkroom, setDarkroom] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  useShortcut('d', () => setDarkroom(value => !value), { description: 'Darkroom Mat' })
  useShortcut(index > 0 ? 'ArrowLeft' : null, () => setIndex(index - 1))
  useShortcut(index < photos.length - 1 ? 'ArrowRight' : null, () => setIndex(index + 1))

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const target = canvas.current!
    setStatus('Opening…')
    setError('')
    // StrictMode discards the first effect before it should start a native file read.
    Promise.resolve().then(() => {
      signal.throwIfAborted()
      return displayPhoto(photo, target, signal, setStatus)
    }).then(label => {
      if (!signal.aborted) setStatus(`${target.width} × ${target.height} ${label}`)
    }).catch(reason => {
      if (signal.aborted) return
      setStatus('')
      setError(reason instanceof Error && reason.name === 'Error'
        ? reason.message : 'Cannot open this photo. Check the file or try another format.')
    })
    return () => {
      controller.abort()
      target.width = 0
    }
  }, [photo])

  return (
    <main className="viewer">
      <div className={darkroom ? 'mat darkroom' : 'mat'}>
        <canvas ref={canvas} role="img" aria-label={photo.name} />
      </div>
      <div className="tools">
        {photos.length > 1 && <>
          <Button aria-label="Previous photo" disabled={!index} onClick={() => setIndex(index - 1)}>
            <ChevronLeft />
          </Button>
          {index + 1} / {photos.length}
          <Button aria-label="Next photo" disabled={index === photos.length - 1}
            onClick={() => setIndex(index + 1)}><ChevronRight /></Button>
        </>}
        <span className="name truncate" title={photo.name}>{photo.name}</span>
        {error ? <span role="alert">{error}</span> : <span role="status">{status}</span>}
        <Toggle className="ml-auto" aria-label="Darkroom Mat" title="Darkroom Mat (D)"
          pressed={darkroom} onPressedChange={setDarkroom}><Contrast /></Toggle>
      </div>
    </main>
  )
}
