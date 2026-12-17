import { Button } from '@ui-sdk/react/button'
import { useShortcutHint } from '@ui-sdk/react/shortcuts'
import { ArrowLeft, ArrowRight, FolderOpen, LockKeyhole } from 'lucide-react'
import { useState } from 'react'

const samples = [
  { id: 'camera', name: 'Camera', credit: 'Natalia Blauth' },
  { id: 'portrait', name: 'Portrait' },
  { id: 'skyline', name: 'Manhattan', credit: 'Getty Images' },
  { id: 'beach', name: 'Beach', credit: 'Luigi Comba' },
  { id: 'waterfall', name: 'Waterfall' },
]

interface WelcomeProps {
  open: () => Promise<void>
  openSample: (name: string, url: string) => void
}

export function Welcome({ open, openSample }: WelcomeProps) {
  const [index, setIndex] = useState(0)
  const current = samples[index]
  const hint = useShortcutHint('mod+o')
  const step = (delta: number) => setIndex(i => (i + delta + samples.length) % samples.length)

  return (
    <main className="welcome">
      <figure>
        <button className="hero" aria-label={`View ${current.name}`}
          onClick={() => openSample(current.name, `/samples/${current.id}.webp`)}>
          <img key={current.id} src={`/samples/${current.id}.webp`} alt={current.name} />
        </button>
        <figcaption className="flex items-center gap-2">
          <span className="counter">0{index + 1} / 05</span>
          <span className="mr-auto truncate">{current.credit ? `${current.credit} / ` : ''}Unsplash</span>
          <button aria-label="Previous sample" onClick={() => step(-1)}><ArrowLeft /></button>
          <button aria-label="Next sample" onClick={() => step(1)}><ArrowRight /></button>
        </figcaption>
      </figure>
      <section className="invite">
        <img className="mark" src="/icon.png" alt="" />
        <h1>Photograph</h1>
        <p>Drop a photo anywhere to get started.</p>
        <Button className="open" onClick={open} aria-keyshortcuts={hint.ariaKeyshortcuts}>
          <FolderOpen /> Open Photos <kbd aria-hidden="true">{hint.text}</kbd>
        </Button>
        <h2>Try a sample</h2>
        <div className="samples">
          {samples.map(({ id, name }, i) => (
            <button key={id} aria-label={`Open ${name} sample`} title={name}
              data-current={i === index} onFocus={() => setIndex(i)}
              onMouseEnter={() => setIndex(i)} onClick={() => openSample(name, `/samples/${id}.webp`)}>
              <img src={`/samples/${id}-thumb.webp`} alt="" />
            </button>
          ))}
        </div>
      </section>
      <footer><LockKeyhole /> Your originals stay private and unchanged on this device.</footer>
    </main>
  )
}
