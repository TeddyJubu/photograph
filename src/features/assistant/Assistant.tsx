import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import { fixRecipe } from '../../engine/analysis/enhance'
import { EngineSession } from '../../engine/gl/engine'
import { MAX_MASKS, type Mask, type Recipe } from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import type { ProProps } from '../editor/contract'
import { Button } from '../../ui'
import { parseCards, PhotoSuggestion, systemPrompt, type Card } from './cards'
import { applicableDelta, describePoint, limits, snapshot, suggestion, withSelection, type Delta } from './context'
import { ProviderSettings } from './ProviderSettings'
import { providers, type Provider } from './providers'
import './assistant.css'

// Keep cards actionable for the selected mask: drop unsupported channels and
// omit suggestions that would otherwise become a vibrance-only no-op.
function targetCards(cards: Card[], selection?: Mask): Card[] {
  if (!selection) return cards
  return cards.flatMap(card => {
    const delta = applicableDelta(card.delta, selection)
    if (Object.keys(card.delta).length > 0 && Object.keys(delta).length === 0) return []
    return [{ ...card, delta }]
  })
}

type Props = {
  image: OpenPhoto
  recipe: Recipe
  point: ProProps['point']
  aiming: boolean
  aim: (enabled: boolean) => void
  preview: (next?: Recipe) => void
  apply: (next: Recipe, label: string) => void
  undo: () => void
}

export function Assistant({ image, recipe, point, aiming, aim, preview, apply, undo }: Props) {
  const [provider, setProvider] = useState<Provider>('ollama')
  const [model, setModel] = useState(providers.ollama.model)
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [cards, setCards] = useState<Card[]>([])
  const [selection, setSelection] = useState<Mask>()
  const [target, setTarget] = useState<{ u: number; v: number }>()
  const [last, setLast] = useState<Recipe>()
  const active = useRef<symbol | null>(null)
  const scope = providers[provider]
  const desktop = isTauri()

  function stop() {
    if (active.current) {
      active.current = null
      void invoke('cancel_assist').catch(() => {})
    }
  }
  useEffect(() => {
    setSelection(undefined)
    setTarget(undefined)
    setCards([])
    setBusy(false)
    aim(false)
    return stop
  }, [recipe])

  useEffect(() => {
    if (!point || !aiming) return
    if (recipe.masks.length >= MAX_MASKS) {
      setSelection(undefined)
      setTarget(undefined)
      setCards([])
      preview()
      setMessage('Remove a mask before selecting another area.')
      return
    }
    const session = new EngineSession(image.source)
    try {
      Object.assign(session.recipe, { ...recipe, masks: [...recipe.masks] })
      const mask = session.selectObject(point.u, point.v)
      if (!mask) {
        setSelection(undefined)
        setTarget(undefined)
        setCards([])
        preview()
        setMessage('No clear edge found. Try a point closer to the center.')
        return
      }
      const next = suggestion(withSelection(recipe, mask), { exposure: 0.9 }, mask)
      setSelection(mask)
      setTarget({ u: point.u, v: point.v })
      setCards([])
      setMessage('The highlighted area is selected. Only this area will change.')
      aim(false)
      preview(next)
    } catch {
      setSelection(undefined)
      setTarget(undefined)
      setCards([])
      preview()
      setMessage('Selection needs WebGL. Try again after restoring the preview.')
    } finally { session.dispose() }
  }, [point])

  function edit(delta: Delta) {
    return selection
      ? suggestion(withSelection(recipe, selection), applicableDelta(delta, selection), selection)
      : suggestion(recipe, delta)
  }

  function local() {
    const result = fixRecipe(image.grid, recipe)
    const delta: Delta = {}
    for (const key of Object.keys(limits) as (keyof Delta)[]) {
      const value = result.p[key] - recipe[key]
      if (value && (!selection || key in selection.adj)) delta[key] = +value.toFixed(2)
    }
    if (selection && !Object.keys(delta).length) {
      setMessage('No local adjustment is available for the selected area.')
      setCards([])
      return
    }
    setMessage('Calculated on this device without a model.')
    setCards([{ kind: 'AdjustmentSuggestion', title: 'Balance light and color', note: result.caption, delta }])
  }

  async function send() {
    if (!desktop || active.current || !prompt.trim() || !model.trim()) return
    const id = active.current = Symbol()
    setCards([])
    setBusy(true)
    setMessage('')
    preview()
    let text = ''
    const stream = new Channel<string>()
    stream.onmessage = chunk => {
      if (active.current !== id || text.length >= 32768) return
      text += chunk
      setCards(targetCards(parseCards(text, true), selection))
    }
    try {
      // Include the selected mask in the effective recipe so the bounded context
      // counts it. Snapshot still renders with sel:-1 and sends no mask bytes.
      const effective = withSelection(recipe, selection)
      const { jpeg, context } = await snapshot(image, effective)
      if (active.current !== id) return
      const pointText = describePoint(target)
      const targetText = selection
        ? `\nTarget: selected object only. Do not adjust vibrance.${pointText ? `\n${pointText}` : ''}`
        : ''
      await invoke('assist', {
        provider, model: model.trim(), system: systemPrompt(), jpeg, stream,
        prompt: `${prompt.trim()}\nCurrent adjustments: ${context}${targetText}`,
      })
      if (active.current !== id) return
      const parsed = parseCards(text, false)
      const result = targetCards(parsed, selection)
      setCards(result)
      if (!result.length) setMessage(parsed.length
        ? 'Vibrance cannot be adjusted on a selected area. Ask for another change.'
        : 'No usable suggestion returned. Try a different model or request.')
    } catch {
      if (active.current === id) setMessage(scope.local
        ? 'Check that your local vision model is installed and running.'
        : 'Request failed. Check the provider, model and saved key.')
    } finally {
      if (active.current === id) {
        active.current = null
        setBusy(false)
      }
    }
  }

  return <section className="assistant" aria-label="Photo assistant">
    <h2>Photo assistant</h2>
    <Button className="assistant-btn" disabled={busy} onClick={local}>Suggest adjustments offline</Button>
    <Button className="assistant-btn" disabled={busy || image.cpu || recipe.masks.length >= MAX_MASKS}
      aria-pressed={aiming || !!selection}
      onClick={() => {
        setMessage('')
        setCards([])
        preview()
        setSelection(undefined)
        setTarget(undefined)
        aim(!aiming && !selection)
      }}>{selection ? 'Clear selection' : aiming ? 'Click the photo to select' : 'Point and Say'}</Button>
    <ProviderSettings provider={provider} model={model} disabled={busy} onChange={(p, m) => {
      stop()
      setProvider(p)
      setModel(m)
      setBusy(false)
      setMessage('')
      setCards([])
      setSelection(undefined)
      setTarget(undefined)
      preview()
    }} />
    <div className="assistant-row">
      {['Why does this look flat?', 'Make the subject pop', 'Fix harsh sky', 'Give me 3 vibes', 'Write alt text', 'Check expression'].map(text =>
        <Button key={text} size="sm" disabled={busy} onClick={() => setPrompt(text)}>{text}</Button>)}
    </div>
    <textarea aria-label="Ask about this photo" maxLength={1500} disabled={busy} value={prompt}
      onChange={e => setPrompt(e.target.value)} placeholder="What would you like to change…" />
    <p>{!desktop ? 'Model requests require the desktop app.' : scope.local
      ? 'Local endpoint. Use an offline model to keep the preview on this Mac.'
      : `Send shares a 768 px preview, adjustments and your message directly with ${scope.name}.`}</p>
    {busy ? <Button className="assistant-btn" onClick={() => { stop(); setBusy(false); setCards([]); preview() }}>Stop</Button>
      : <Button variant="primary" className="assistant-btn" disabled={!desktop || !prompt.trim() || !model.trim() || aiming} onClick={() => void send()}>Send to {scope.name}</Button>}
    <p aria-live="polite">{busy ? 'Reading the photo…' : message}</p>
    {last === recipe && <Button className="assistant-btn" onClick={undo}>Undo suggestion</Button>}
    {cards.map((card, i) => <PhotoSuggestion key={`${i}:${card.title}`} card={card} streaming={busy}
      preview={delta => {
        if (selection && !Object.keys(applicableDelta(delta, selection)).length) return preview()
        preview(delta ? edit(delta) : undefined)
      }}
      apply={delta => {
        const patch = selection ? applicableDelta(delta, selection) : delta
        if (selection && !Object.keys(patch).length) {
          setMessage('Vibrance cannot be adjusted on a selected area.')
          return
        }
        const next = edit(patch)
        stop()
        setLast(next)
        setMessage('')
        apply(next, `AI: ${card.title}`)
      }} />)}
  </section>
}
