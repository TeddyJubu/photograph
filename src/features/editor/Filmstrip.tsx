import {
  ChevronLeft,
  ChevronRight,
  CircleX,
  Columns2,
  Flag,
  LayoutGrid,
  LoaderCircle,
  Star,
  Trophy,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { focusScore } from '../../engine/analysis/assist'
import { openPhoto, type OpenPhoto } from '../../engine/open'
import { rawExtensions, type Photo } from '../../photos'
import { Button, Chip, IconButton, IconToggle } from '../../ui'
import './strip.css'

type FilmstripProps = {
  photos: Photo[]
  index: number
  select: (index: number) => void
  rating: number
  flag: number
  rate: (rating: number, flag: number) => void
  notify: (message: string) => void
}

type Mode = 'browse' | 'compare' | 'survey'

function photoExt(name: string) {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

function isRawName(name: string) {
  return rawExtensions.includes(photoExt(name))
}

function extBadge(name: string) {
  const ext = photoExt(name)
  if (!ext) return 'IMG'
  return (ext.length > 5 ? ext.slice(0, 5) : ext).toUpperCase()
}

function tileKey(photo: Photo, index: number) {
  const source = 'path' in photo
    ? `path:${photo.path}`
    : 'url' in photo
      ? `url:${photo.url}`
      : `file:${photo.file.size}:${photo.file.lastModified}`
  return `${index}:${photo.id ?? ''}:${photo.name}:${source}`
}

function batchSignature(photos: Photo[]) {
  return photos.map((photo, index) => tileKey(photo, index)).join('\u0002')
}

// Preview only safe, already-available sources. RAW files and path-backed
// originals never get an <img> or an object URL: opening those is reserved for
// the explicit Survey → Rank by focus action below.
function Thumb({ photo }: { photo: Photo }) {
  const raw = isRawName(photo.name)
  const url = !raw && 'url' in photo ? photo.url : null
  const file = !raw && 'file' in photo ? photo.file : null
  const [src, setSrc] = useState<string | null>(url)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
    if (url) {
      setSrc(url)
      return
    }
    if (!file) {
      setSrc(null)
      return
    }
    const objectUrl = URL.createObjectURL(file)
    setSrc(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [url, file])

  if (src && !failed) {
    return (
      <img
        className="strip-thumb-img"
        src={src}
        alt=""
        width={160}
        height={160}
        draggable={false}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
      />
    )
  }

  return (
    <span className="strip-placeholder" aria-hidden="true">
      <span className="strip-ext">{extBadge(photo.name)}</span>
    </span>
  )
}

export function Filmstrip({ photos, index, select, rating, flag, rate, notify }: FilmstripProps) {
  const [mode, setMode] = useState<Mode>('browse')
  const [candidate, setCandidate] = useState(-1)
  const [ranking, setRanking] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [scores, setScores] = useState<Record<number, number>>({})
  const [rankedOrder, setRankedOrder] = useState<number[] | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const count = photos.length
  const batchKey = useMemo(() => batchSignature(photos), [photos])

  // A new batch invalidates any measurement or in-flight decode from the old one.
  // The cleanup also aborts a running rank pass when the filmstrip unmounts.
  useEffect(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setRanking(false)
    setProgress(null)
    setScores({})
    setRankedOrder(null)
    setMode('browse')
    setCandidate(-1)
    return () => {
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [batchKey])

  useEffect(() => {
    setCandidate(previous => {
      if (count < 2) return -1
      if (previous >= 0 && previous < count && previous !== index) return previous
      return index + 1 < count ? index + 1 : 0
    })
  }, [index, count, batchKey])

  const current = photos[index] ?? photos[0]
  if (!count || !current) return null

  const clampedRating = Math.min(5, Math.max(0, Math.round(rating)))
  const clampedFlag = flag === 1 ? 1 : flag === -1 ? -1 : 0

  const stopRanking = () => {
    if (!abortRef.current) return false
    abortRef.current.abort()
    abortRef.current = null
    setRanking(false)
    setProgress(null)
    return true
  }

  const cancelRanking = () => {
    if (stopRanking()) notify('Focus ranking cancelled.')
  }

  const showCompare = (next: boolean) => {
    if (next) {
      stopRanking()
      setMode('compare')
    } else {
      setMode('browse')
    }
  }

  const showSurvey = (next: boolean) => {
    if (next) {
      setMode('survey')
    } else {
      stopRanking()
      setMode('browse')
    }
  }

  const stepCandidate = (delta: number) => {
    const others = photos.map((_, i) => i).filter(i => i !== index)
    if (!others.length) return
    const at = others.indexOf(candidate)
    const next = at < 0
      ? (delta > 0 ? 0 : others.length - 1)
      : (at + delta + others.length) % others.length
    setCandidate(others[next])
  }

  const rankByFocus = async () => {
    if (count < 2) {
      notify('Add at least two photos to rank by focus.')
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const { signal } = controller
    const targets = photos.map((_, i) => i).filter(i => i !== index)
    const measured: Record<number, number> = {}
    let skipped = 0
    let cancelled = false

    setRanking(true)
    setProgress({ done: 0, total: targets.length })
    setScores({})
    setRankedOrder(null)

    try {
      for (let step = 0; step < targets.length; step++) {
        if (signal.aborted) {
          cancelled = true
          break
        }
        const at = targets[step]
        const photo = photos[at]
        let opened: OpenPhoto | null = null
        try {
          opened = await openPhoto(photo, signal)
          if (signal.aborted) {
            cancelled = true
            break
          }
          measured[at] = focusScore(opened.grid)
          if (signal.aborted) {
            cancelled = true
            break
          }
          setScores({ ...measured })
        } catch {
          if (signal.aborted) {
            cancelled = true
            break
          }
          skipped += 1
        } finally {
          opened?.close()
        }
        if (signal.aborted) {
          cancelled = true
          break
        }
        setProgress({ done: step + 1, total: targets.length })
      }

      if (!cancelled && !signal.aborted && abortRef.current === controller) {
        const order = Object.keys(measured)
          .map(Number)
          .sort((a, b) => measured[b] - measured[a])
        setRankedOrder(order)
        if (!order.length) {
          notify(skipped ? 'Could not measure focus for these photos.' : 'No other photos to rank.')
        } else if (skipped) {
          notify(`Ranked ${order.length} ${order.length === 1 ? 'photo' : 'photos'} by focus; skipped ${skipped} that could not be opened.`)
        } else {
          notify(`Ranked ${order.length} ${order.length === 1 ? 'photo' : 'photos'} by measured focus.`)
        }
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setRanking(false)
        setProgress(null)
      }
    }
  }

  const surveyOrder = rankedOrder
    ? [index, ...rankedOrder.filter(i => i !== index)]
    : photos.map((_, i) => i)
  const maxScore = Object.values(scores).reduce((max, score) => Math.max(max, score), 0)
  const bestIndex = rankedOrder?.[0] ?? null

  return (
    <section
      className="filmstrip"
      data-single={count < 2 || undefined}
      aria-label="Photos and culling"
      onKeyDown={event => {
        // Let Space activate the focused filmstrip control instead of the parent's hold-to-compare shortcut.
        if (event.key === ' ' && (event.target as HTMLElement).closest('button')) event.stopPropagation()
      }}
      onKeyUp={event => {
        if (event.key === ' ' && (event.target as HTMLElement).closest('button')) event.stopPropagation()
      }}
    >
      <div className="filmstrip-deck">
        <div className="strip-nav">
          {count > 1 && (
            <IconButton
              variant="default"
              className="strip-nav-btn"
              aria-label="Previous photo"
              title="Previous photo (←)"
              disabled={index <= 0}
              onClick={() => select(Math.max(0, index - 1))}
            >
              <ChevronLeft aria-hidden="true" />
            </IconButton>
          )}
          <span className="strip-count" title={`Photo ${index + 1} of ${count}`}>
            {index + 1} / {count}
          </span>
          {count > 1 && (
            <IconButton
              variant="default"
              className="strip-nav-btn"
              aria-label="Next photo"
              title="Next photo (→)"
              disabled={index >= count - 1}
              onClick={() => select(Math.min(count - 1, index + 1))}
            >
              <ChevronRight aria-hidden="true" />
            </IconButton>
          )}
        </div>

        <div className="strip-thumbs" role="group" aria-label="Photos">
          {photos.map((photo, i) => {
            const active = i === index
            const tileRating = active ? clampedRating : 0
            const tileFlag = active ? clampedFlag : 0
            const label = `View ${photo.name}${active ? ', current' : ''}${tileRating ? `, ${tileRating} star${tileRating === 1 ? '' : 's'}` : ''}${tileFlag === 1 ? ', picked' : tileFlag === -1 ? ', rejected' : ''}`
            return (
              <button
                key={tileKey(photo, i)}
                type="button"
                className="strip-tile"
                aria-label={label}
                aria-current={active ? 'true' : undefined}
                title={photo.name}
                onClick={() => select(i)}
              >
                <span className="strip-frame">
                  <Thumb photo={photo} />
                  <span className="strip-index" aria-hidden="true">{i + 1}</span>
                  {active && tileFlag === 1 && (
                    <span className="strip-mark pick" aria-hidden="true"><Flag /></span>
                  )}
                  {active && tileFlag === -1 && (
                    <span className="strip-mark reject" aria-hidden="true"><CircleX /></span>
                  )}
                  {active && tileRating > 0 && (
                    <span className="strip-rating-dots" aria-hidden="true">{'★'.repeat(tileRating)}</span>
                  )}
                </span>
                <span className="strip-name" aria-hidden="true">{photo.name}</span>
              </button>
            )
          })}
        </div>

        <div className="strip-modes" role="group" aria-label="Culling views">
          <Chip
            className="strip-btn strip-mode-btn"
            pressed={mode === 'compare'}
            disabled={count < 2}
            aria-label="Compare photos"
            title={count < 2 ? 'Compare needs at least two photos' : 'Compare current photo with another'}
            onPressedChange={showCompare}
          >
            <Columns2 aria-hidden="true" />
            <span className="strip-label">Compare</span>
          </Chip>
          <Chip
            className="strip-btn strip-mode-btn"
            pressed={mode === 'survey'}
            disabled={count < 2}
            aria-label="Survey photos"
            title={count < 2 ? 'Survey needs at least two photos' : 'Survey the batch and rank by focus'}
            onPressedChange={showSurvey}
          >
            <LayoutGrid aria-hidden="true" />
            <span className="strip-label">Survey</span>
          </Chip>
        </div>
      </div>

      <div className="filmstrip-cull" role="group" aria-label="Culling controls">
        <div className="strip-flags" role="group" aria-label="Pick or reject">
          <Chip
            className="strip-btn strip-pick"
            pressed={clampedFlag === 1}
            aria-label="Pick"
            aria-keyshortcuts="P"
            title="Pick (P)"
            onPressedChange={next => rate(clampedRating, next ? 1 : 0)}
          >
            <Flag aria-hidden="true" />
            <span className="strip-label">Pick</span>
          </Chip>
          <Chip
            className="strip-btn strip-reject"
            pressed={clampedFlag === -1}
            aria-label="Reject"
            aria-keyshortcuts="X"
            title="Reject (X)"
            onPressedChange={next => rate(clampedRating, next ? -1 : 0)}
          >
            <CircleX aria-hidden="true" />
            <span className="strip-label">Reject</span>
          </Chip>
        </div>

        <div className="strip-stars" role="group" aria-label="Rating">
          {[1, 2, 3, 4, 5].map(n => (
            <IconToggle
              key={n}
              className="strip-star"
              pressed={clampedRating >= n}
              aria-label={`${n} star${n === 1 ? '' : 's'}`}
              aria-keyshortcuts={String(n)}
              title={`${clampedRating === n ? 'Clear' : 'Rate'} ${n} star${n === 1 ? '' : 's'}`}
              onPressedChange={() => rate(clampedRating === n ? 0 : n, clampedFlag)}
            >
              <Star aria-hidden="true" fill={clampedRating >= n ? 'currentColor' : 'none'} />
            </IconToggle>
          ))}
        </div>

        <span className="strip-flag-state" aria-hidden="true">
          {clampedFlag === 1 ? 'Picked' : clampedFlag === -1 ? 'Rejected' : 'Unflagged'}
        </span>
        <span className="strip-hint" aria-hidden="true">P pick · X reject · 1–5 stars</span>
      </div>

      {mode === 'compare' && count > 1 && candidate >= 0 && photos[candidate] && (
        <div className="strip-panel strip-compare" role="region" aria-label="Compare photos">
          <div className="compare-pane">
            <span className="compare-role">Current</span>
            <div className="compare-frame">
              <Thumb key={`current-${tileKey(current, index)}`} photo={current} />
            </div>
            <span className="compare-name" title={current.name}>{current.name}</span>
          </div>
          <div className="compare-pane">
            <span className="compare-role">Candidate</span>
            <div className="compare-frame">
              <Thumb
                key={`candidate-${tileKey(photos[candidate], candidate)}`}
                photo={photos[candidate]}
              />
            </div>
            <span className="compare-name" title={photos[candidate].name}>{photos[candidate].name}</span>
          </div>
          <div className="compare-actions">
            <IconButton
              variant="default"
              className="strip-btn"
              aria-label="Previous candidate"
              title="Previous candidate"
              onClick={() => stepCandidate(-1)}
            >
              <ChevronLeft aria-hidden="true" />
            </IconButton>
            <IconButton
              variant="default"
              className="strip-btn"
              aria-label="Next candidate"
              title="Next candidate"
              onClick={() => stepCandidate(1)}
            >
              <ChevronRight aria-hidden="true" />
            </IconButton>
            <Button size="sm" variant="primary" className="strip-btn" onClick={() => select(candidate)}>
              Make current
            </Button>
            <Button size="sm" className="strip-btn" aria-label="Close compare" onClick={() => setMode('browse')}>
              Close
            </Button>
          </div>
        </div>
      )}

      {mode === 'survey' && count > 1 && (
        <div className="strip-panel strip-survey" role="region" aria-label="Survey photos">
          <div className="survey-head">
            <span className="survey-summary" aria-live="polite">
              {ranking ? (
                <>
                  <LoaderCircle className="ui-spin" aria-hidden="true" />
                  Measuring focus{progress ? ` ${progress.done} of ${progress.total}` : ''}…
                </>
              ) : rankedOrder ? (
                <>Ranked by measured focus · {rankedOrder.length} scored</>
              ) : (
                <>Survey · {count} photos</>
              )}
            </span>
            <div className="survey-actions">
              {ranking ? (
                <Button
                  size="sm"
                  variant="primary"
                  className="strip-btn"
                  aria-label="Cancel ranking"
                  onClick={cancelRanking}
                >
                  Cancel ranking
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  className="strip-btn"
                  title="Measure focus sharpness for the other photos, one at a time"
                  onClick={() => rankByFocus()}
                >
                  <Trophy aria-hidden="true" />
                  <span>Rank by focus</span>
                </Button>
              )}
              <Button size="sm" className="strip-btn" aria-label="Close survey" onClick={() => showSurvey(false)}>
                Close
              </Button>
            </div>
          </div>

          <ol className="survey-grid">
            {surveyOrder.map(i => {
              const photo = photos[i]
              if (!photo) return null
              const active = i === index
              const score = scores[i]
              const rel = score != null && maxScore > 0
                ? Math.round(Math.sqrt(score / maxScore) * 100)
                : null
              const sharpest = score != null && bestIndex === i
              const scoreLabel = score == null ? '' : sharpest ? 'Sharpest' : rel != null ? `Sharp ${rel}` : 'Measured'
              const label = `View ${photo.name}${active ? ', current' : ''}${scoreLabel ? `, ${scoreLabel}` : ''}`
              return (
                <li key={tileKey(photo, i)} className="survey-item">
                  <button
                    type="button"
                    className="survey-tile"
                    aria-label={label}
                    aria-current={active ? 'true' : undefined}
                    title={photo.name}
                    onClick={() => select(i)}
                  >
                    <span className="survey-frame"><Thumb photo={photo} /></span>
                    <span className="survey-meta">
                      <span className="survey-name" aria-hidden="true">{photo.name}</span>
                      <span className="survey-badges" aria-hidden="true">
                        {active && <span className="survey-badge current">Current</span>}
                        {score != null && (
                          <span
                            className={`survey-badge${sharpest ? ' best' : rel != null && rel < 70 ? ' soft' : ''}`}
                            title={`Focus score ${score.toFixed(1)}`}
                          >
                            {scoreLabel}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </section>
  )
}
