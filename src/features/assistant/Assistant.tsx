import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { ArrowLeft, ArrowUp, Crosshair, Settings, Sparkles, Square, Undo2, Wand2, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fixRecipe } from '../../engine/analysis/enhance'
import { EngineSession } from '../../engine/gl/engine'
import { MAX_MASKS, type Mask, type Recipe } from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import type { ProProps } from '../editor/contract'
import { Button, IconButton } from '../../ui'
import { stageLabel, type AgentActivity } from './activity'
import { parseCards, PhotoSuggestion, systemPrompt, type Card } from './cards'
import { applicableDelta, describePoint, limits, snapshot, suggestion, withSelection, type Delta } from './context'
import { Suggestion, Suggestions } from './elements/Suggestion'
import { ProviderSettings } from './ProviderSettings'
import { DEFAULT_PROVIDER, isCliProvider, isProvider, providers, type Provider } from './providers'
import { RunTrace, type Run } from './RunTrace'
import './assistant.css'
import './elements/elements.css'

const PROMPTS = ['Why does this look flat?', 'Make the subject pop', 'Fix harsh sky', 'Give me 3 vibes', 'Write alt text', 'Check expression']
const PROVIDER_KEY = 'photograph.assistant.provider'
const MODEL_KEY = 'photograph.assistant.model'
const since = (started: number) => Math.round((Date.now() - started) / 1000)

function storedChoice(): { provider: Provider; model: string } {
  try {
    const saved = localStorage.getItem(PROVIDER_KEY)
    if (isProvider(saved)) return { provider: saved, model: localStorage.getItem(MODEL_KEY) || providers[saved].model }
  } catch { /* Storage unavailable: use the default. */ }
  return { provider: DEFAULT_PROVIDER, model: providers[DEFAULT_PROVIDER].model }
}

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

/** One exchange in the chat: what was asked, and the reply with its cards. */
type Turn = {
  id: number
  prompt: string
  provider: string
  run?: Run
  cards: Card[]
  note?: string
  /** The area the request targeted. Cleared, with the cards' edits, once the recipe moves on. */
  selection?: Mask
  /** Bumped when the cards are rebuilt so their slider state resets. */
  rev: number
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
  /** Mirrors what the assistant is doing so the viewer can animate the photo. */
  onActivity?: (activity?: AgentActivity) => void
}

export function Assistant({ image, recipe, point, aiming, aim, preview, apply, undo, onActivity }: Props) {
  const [{ provider, model }, setChoice] = useState(storedChoice)
  const [keySaved, setKeySaved] = useState<boolean>()
  const [settings, setSettings] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [selection, setSelection] = useState<Mask>()
  const [target, setTarget] = useState<{ u: number; v: number }>()
  const [last, setLast] = useState<Recipe>()
  const active = useRef<symbol | null>(null)
  const seq = useRef(0)
  const thread = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const scope = providers[provider]
  const missing = scope.cli
    ? `${scope.name} was not found on this Mac. Install it and sign in from Terminal.`
    : `Add your ${scope.name} API key to start.`
  const desktop = isTauri()

  const working = busy ? turns.find(turn => turn.run && !turn.run.outcome)?.run : undefined
  useEffect(() => {
    onActivity?.(working && { stage: working.stage, started: working.started, label: stageLabel(working.stage, scope.name) })
  }, [working?.stage, working?.started, scope.name])
  useEffect(() => () => onActivity?.(undefined), [])

  useEffect(() => {
    try {
      localStorage.setItem(PROVIDER_KEY, provider)
      localStorage.setItem(MODEL_KEY, model)
    } catch { /* Not saved: the choice still applies to this session. */ }
  }, [provider, model])

  useEffect(() => {
    setKeySaved(undefined)
    if (!desktop) return
    let current = true
    const ready = isCliProvider(provider)
      ? invoke<string | null>('cli_status', { provider }).then(path => !!path)
      : invoke<boolean>('key_status', { provider })
    ready.then(saved => { if (current) setKeySaved(saved) }, () => {})
    return () => { current = false }
  }, [provider, desktop])

  // Follow the conversation as it streams, unless the user scrolled up to read.
  useEffect(() => {
    const el = thread.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [turns, settings, last])

  function stop() {
    if (active.current) {
      active.current = null
      void invoke('cancel_assist').catch(() => {})
    }
  }
  function markStopped() {
    setTurns(list => list.map(turn => turn.run && !turn.run.outcome
      ? { ...turn, run: { ...turn.run, outcome: 'stopped', finished: since(turn.run.started) } } : turn))
  }

  // A new photo starts a new conversation.
  useEffect(() => {
    setTurns([])
    setLast(undefined)
    setNotice('')
  }, [image])

  // Once the recipe changes, a targeted area is part of it: cards that would add
  // that mask again become text only. Plain adjustments stay applicable.
  useEffect(() => {
    setSelection(undefined)
    setTarget(undefined)
    setBusy(false)
    markStopped()
    setTurns(list => list.map(turn => turn.selection
      ? { ...turn, selection: undefined, rev: turn.rev + 1, cards: turn.cards.map(card => ({ ...card, delta: {} })) } : turn))
    aim(false)
    return stop
  }, [recipe])

  useEffect(() => {
    if (!point || !aiming) return
    if (recipe.masks.length >= MAX_MASKS) {
      clearSelection()
      setNotice('Remove a mask before selecting another area.')
      return
    }
    const session = new EngineSession(image.source)
    try {
      Object.assign(session.recipe, { ...recipe, masks: [...recipe.masks] })
      const mask = session.selectObject(point.u, point.v)
      if (!mask) {
        clearSelection()
        setNotice('No clear edge found. Try a point closer to the center.')
        return
      }
      setSelection(mask)
      setTarget({ u: point.u, v: point.v })
      setNotice('')
      aim(false)
      preview(suggestion(withSelection(recipe, mask), { exposure: 0.9 }, mask))
    } catch {
      clearSelection()
      setNotice('Selection needs WebGL. Try again after restoring the preview.')
    } finally { session.dispose() }
  }, [point])

  function clearSelection() {
    setSelection(undefined)
    setTarget(undefined)
    preview()
  }

  function edit(delta: Delta, area?: Mask) {
    return area
      ? suggestion(withSelection(recipe, area), applicableDelta(delta, area), area)
      : suggestion(recipe, delta)
  }

  function addTurn(turn: Omit<Turn, 'id' | 'rev'>) {
    const id = ++seq.current
    pinned.current = true
    setTurns(list => [...list, { ...turn, id, rev: 0 }])
    return id
  }

  function balance() {
    const result = fixRecipe(image.grid, recipe)
    const delta: Delta = {}
    for (const key of Object.keys(limits) as (keyof Delta)[]) {
      const value = result.p[key] - recipe[key]
      if (value && (!selection || key in selection.adj)) delta[key] = +value.toFixed(2)
    }
    if (selection && !Object.keys(delta).length) {
      setNotice('No offline adjustment is available for the selected area.')
      return
    }
    setNotice('')
    addTurn({
      prompt: 'Balance light and color', provider: 'This Mac', selection,
      note: 'Calculated on this device without a model.',
      cards: [{ kind: 'AdjustmentSuggestion', title: 'Balance light and color', note: result.caption, delta }],
    })
  }

  async function send(request = prompt) {
    const text0 = request.trim()
    if (!desktop || active.current || !text0 || !model.trim() || aiming) return
    if (keySaved === false) {
      setNotice(scope.cli ? missing : `Add your ${scope.name} API key in settings to start.`)
      return
    }
    const token = active.current = Symbol()
    const started = Date.now()
    const area = selection, spot = target
    const id = addTurn({ prompt: text0, provider: scope.name, selection: area, cards: [], run: { started, stage: 'capture', text: '' } })
    const update = (patch: Partial<Turn>, run?: Partial<Run>) => {
      if (active.current !== token) return
      setTurns(list => list.map(turn => turn.id !== id ? turn
        : { ...turn, ...patch, run: run && turn.run ? { ...turn.run, ...run } : turn.run }))
    }
    setPrompt('')
    setBusy(true)
    setNotice('')
    preview()
    let text = ''
    const stream = new Channel<string>()
    stream.onmessage = chunk => {
      if (active.current !== token || text.length >= 32768) return
      const first = !text
      text += chunk
      update({ cards: targetCards(parseCards(text, true), area) }, first ? { stage: 'write', firstAt: since(started), text } : { text })
    }
    try {
      // Include the selected mask in the effective recipe so the bounded context
      // counts it. Snapshot still renders with sel:-1 and sends no mask bytes.
      const { jpeg, context } = await snapshot(image, withSelection(recipe, area))
      if (active.current !== token) return
      update({}, { stage: 'wait' })
      const pointText = describePoint(spot)
      const targetText = area
        ? `\nTarget: selected object only. Do not adjust vibrance.${pointText ? `\n${pointText}` : ''}`
        : ''
      await invoke('assist', {
        provider, model: model.trim(), system: systemPrompt(), jpeg, stream,
        prompt: `${text0}\nCurrent adjustments: ${context}${targetText}`,
      })
      if (active.current !== token) return
      const parsed = parseCards(text, false)
      const cards = targetCards(parsed, area)
      update({
        cards,
        note: cards.length ? undefined : parsed.length
          ? 'Vibrance cannot be adjusted on a selected area. Ask for another change.'
          : 'No usable suggestion came back. Try rephrasing, or another model in settings.',
      }, { outcome: 'done', finished: since(started) })
    } catch (reason) {
      // CLI errors are fixed, user-safe messages from the desktop backend.
      update({ note: scope.cli && typeof reason === 'string' ? reason
        : 'Request failed. Check the provider, model and API key in settings.' },
        { outcome: 'error', finished: since(started) })
    } finally {
      if (active.current === token) {
        active.current = null
        setBusy(false)
      }
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void send()
  }

  const canSend = desktop && !!prompt.trim() && !!model.trim() && !aiming
  const blocked = !desktop ? 'Model requests need the desktop app.'
    : keySaved === false ? missing : ''

  return <section className="assistant" aria-label="Photo assistant">
    <header className="assistant-head">
      {settings && <IconButton aria-label="Back to chat" title="Back to chat" onClick={() => setSettings(false)}><ArrowLeft /></IconButton>}
      <h2>{settings ? 'Settings' : 'Assistant'}</h2>
      {!settings && <span className="assistant-model" title={model}>{scope.name}</span>}
      {!settings && <IconButton className="assistant-gear" aria-label="Assistant settings" title="Settings"
        onClick={() => setSettings(true)}><Settings /></IconButton>}
    </header>

    {settings ? <div className="assistant-settings">
      <ProviderSettings provider={provider} model={model} disabled={busy} onKeyChange={setKeySaved} onChange={(p, m) => {
        if (p !== provider) {
          stop()
          markStopped()
          setBusy(false)
        }
        setChoice({ provider: p, model: m })
      }} />
    </div> : <>
      <div ref={thread} className="assistant-thread" onScroll={event => {
        const el = event.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
      }}>
        {!turns.length && <div className="assistant-empty">
          <span className="assistant-empty-icon" aria-hidden="true"><Sparkles /></span>
          <strong>Ask about this photo</strong>
          <p>Each message shares a 768 px preview and your current adjustments with {scope.name}. Suggestions show up as cards you can preview and apply.</p>
          {blocked && <p className="assistant-blocked">{blocked}
            {desktop && <Button size="sm" onClick={() => setSettings(true)}><Settings aria-hidden="true" />Open settings</Button>}
          </p>}
        </div>}
        {turns.map(turn => <article key={turn.id} className="chat-turn">
          <div className="chat-user">
            <p>{turn.prompt}</p>
            {turn.selection && <span className="chat-tag"><Crosshair aria-hidden="true" />Selected area</span>}
          </div>
          <div className="chat-reply">
            {turn.run && <RunTrace run={turn.run} name={turn.provider} cards={turn.cards.length} />}
            {turn.note && <p className="chat-note">{turn.note}</p>}
            {turn.cards.map((card, i) => <PhotoSuggestion key={`${turn.rev}:${i}:${card.title}`} card={card}
              streaming={!!turn.run && !turn.run.outcome}
              preview={delta => {
                if (turn.selection && delta && !Object.keys(applicableDelta(delta, turn.selection)).length) return preview()
                preview(delta ? edit(delta, turn.selection) : undefined)
              }}
              apply={delta => {
                const patch = turn.selection ? applicableDelta(delta, turn.selection) : delta
                if (turn.selection && !Object.keys(patch).length) {
                  setNotice('Vibrance cannot be adjusted on a selected area.')
                  return
                }
                const next = edit(patch, turn.selection)
                stop()
                setLast(next)
                setNotice('')
                apply(next, `AI: ${card.title}`)
              }} />)}
          </div>
        </article>)}
        {last === recipe && <Button size="sm" className="chat-undo" onClick={undo}><Undo2 aria-hidden="true" />Undo suggestion</Button>}
      </div>

      <form className="chat-composer" onSubmit={submit}>
        <p className="chat-notice" role="status" aria-live="polite">{notice}</p>
        {(aiming || selection) && <div className="chat-context">
          <Crosshair aria-hidden="true" />
          <span>{selection ? 'Selected area. Only it will change.' : 'Click the photo to select an area.'}</span>
          <IconButton aria-label={selection ? 'Clear selection' : 'Cancel selecting'} onClick={() => { clearSelection(); aim(false) }}><X /></IconButton>
        </div>}
        <Suggestions aria-label="Suggested requests">
          {PROMPTS.map(text => <Suggestion key={text} suggestion={text} disabled={busy} onClick={next => {
            setPrompt(next)
            void send(next)
          }} />)}
        </Suggestions>
        <div className="chat-input">
          <textarea aria-label="Message the assistant" maxLength={1500} rows={2} value={prompt}
            placeholder="Ask anything about this photo…"
            onChange={event => setPrompt(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (!busy) void send()
              }
            }} />
          <div className="chat-input-bar">
            <IconButton aria-label="Point and Say: select an area of the photo" title="Point and Say"
              aria-pressed={aiming || !!selection} disabled={busy || image.cpu || recipe.masks.length >= MAX_MASKS}
              onClick={() => {
                setNotice('')
                if (aiming || selection) { clearSelection(); aim(false) } else aim(true)
              }}><Crosshair /></IconButton>
            <IconButton aria-label="Balance light and color on this device" title="Auto-balance (offline, no model)"
              disabled={busy} onClick={balance}><Wand2 /></IconButton>
            {busy
              ? <IconButton variant="default" className="chat-send" aria-label="Stop" title="Stop" onClick={() => {
                stop()
                markStopped()
                setBusy(false)
                preview()
              }}><Square /></IconButton>
              : <IconButton type="submit" variant="primary" className="chat-send" aria-label={`Send to ${scope.name}`}
                title={`Send to ${scope.name} (Enter)`} disabled={!canSend}><ArrowUp /></IconButton>}
          </div>
        </div>
      </form>
    </>}
  </section>
}
