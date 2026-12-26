import { ChevronRight, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { lookById } from '../../engine/model/looks'
import type { Recipe } from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import { renderThumbs } from '../editor/thumbs'
import type { Card } from './cards'
import { editRecipe } from './context'

const PRESETS = [
  ['pacific', 'Soft contrast and natural skin'],
  ['goldenhr', 'Soft light and warm tones'],
  ['tealhour', 'Cinematic teal and orange'],
  ['nordlys', 'Cool, crisp color'],
  ['ashgrove', 'Soft black and white'],
  ['saturday', 'Rich color and deeper shadows'],
] as const

export type LocalPick = { id: string; label: string; next: Recipe }

type Props = {
  image: OpenPhoto
  recipe: Recipe
  /** Current persistent local preview, if any. */
  selected?: string
  disabled?: boolean
  onPick: (pick: LocalPick) => void
}

/**
 * Three real look previews rendered from this photo in an isolated engine
 * session. These are local presets — never provider responses — and clicking
 * one only previews; nothing is committed until Apply.
 */
export function SuggestedLooks({ image, recipe, selected, disabled, onPick }: Props) {
  const [round, setRound] = useState(0)
  const jobs = useMemo(() => {
    const start = round * 3
    return PRESETS.slice(start, start + 3).map(([id, note]) => {
      const label = lookById(id).name
      const card: Card = {
        kind: 'PresetCard', title: label, note, delta: {},
        tool: { type: 'look', id, amount: 70 },
      }
      return { id, label, note, recipe: editRecipe(recipe, card, card.delta) }
    })
  }, [round, recipe])
  const [thumbs, setThumbs] = useState<{ image: OpenPhoto; jobs: typeof jobs; urls: Record<string, string> }>()
  const urls = thumbs?.image === image && thumbs.jobs === jobs ? thumbs.urls : undefined

  useEffect(() => {
    let batch: ReturnType<typeof renderThumbs> | undefined
    const timer = setTimeout(() => {
      batch = renderThumbs(image, jobs, 160, (id, url) => {
        setThumbs(prev => ({
          image,
          jobs,
          urls: { ...(prev?.image === image && prev.jobs === jobs ? prev.urls : {}), [id]: url },
        }))
      })
    }, 0)
    return () => {
      clearTimeout(timer)
      batch?.cancel()
    }
  }, [image, jobs])

  return (
    <div className="suggested-looks" aria-label="Suggested looks">
      <div className="suggested-looks-head">
        <span>Suggested looks</span>
        <button type="button" className="look-refresh" aria-label="Show different looks" title="Show different looks"
          onClick={() => setRound(r => (r + 1) % (PRESETS.length / 3))}>
          <RefreshCw aria-hidden="true" />
        </button>
      </div>
      <div className="suggested-looks-rows" role="group" aria-label="Look previews">
        {jobs.map(({ id, label, note, recipe: next }) => (
            <button key={id} type="button" className="look-row" disabled={disabled}
              aria-pressed={selected === id}
              onClick={() => onPick({ id, label, next })}>
              <span className="look-thumb">
                {urls?.[id] && <img src={urls[id]} alt="" width={77} height={58} />}
              </span>
              <span className="look-copy">
                <strong>{label}</strong>
                <span>{note}</span>
              </span>
              <ChevronRight className="look-chev" aria-hidden="true" />
            </button>
        ))}
      </div>
    </div>
  )
}
