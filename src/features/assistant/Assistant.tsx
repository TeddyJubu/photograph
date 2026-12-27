import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { ArrowLeft, ArrowUp, Crosshair, Plus, Settings, Sparkles, Square, Undo2, Wand2, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fixRecipe } from '../../engine/analysis/enhance'
import { EngineSession } from '../../engine/gl/engine'
import { MAX_MASKS, type Mask, type Recipe } from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import type { ProProps } from '../editor/contract'
import { Button, Chip, IconButton } from '../../ui'
import { stageLabel, type AgentActivity } from './activity'
import { PhotoSuggestion, summarizeCard, type Card } from './cards'
import { applicableDelta, editRecipe, limits, SNAPSHOT_MAX_EDGE, suggestion, withSelection, type Delta } from './context'
import { guidedEdit } from './guided'
import { SuggestedLooks, type LocalPick } from './SuggestedLooks'
import { Suggestion, Suggestions } from './elements/Suggestion'
import { ProviderSettings } from './ProviderSettings'
import { DEFAULT_PROVIDER, isCliProvider, isProvider, providers, type Provider } from './providers'
import { RunTrace, type Run } from './RunTrace'
import { playfulDirector } from '../playful/director'
import './assistant.css'
import './elements/elements.css'

const PROMPTS = ['Why does this look flat?', 'Make the subject pop', 'Fix harsh sky', 'Give me 3 vibes', 'Write alt text', 'Check expression']
const PROVIDER_KEY = 'photograph.assistant.provider'
const MODEL_KEY = 'photograph.assistant.model'
const MAX_HISTORY_MESSAGES = 12
const MAX_HISTORY_CHARS = 20_000
const since = (started: number) => Math.round((Date.now() - started) / 1000)

export type HistoryMessage = { role: 'user' | 'assistant'; content: string }

function storedChoice(): { provider: Provider; model: string } {
  try {
    const saved = localStorage.getItem(PROVIDER_KEY)
    if (isProvider(saved)) return { provider: saved, model: localStorage.getItem(MODEL_KEY) || providers[saved].model }
  } catch { /* Storage unavailable: use the default. */ }
  return { provider: DEFAULT_PROVIDER, model: providers[DEFAULT_PROVIDER].model }
}

/** One exchange in the chat: what was asked, and the reply with its cards. */
export type Turn = {
  id: number
  prompt: string
  provider: string
  run?: Run
  cards: Card[]
  /** Indexes of cards the user applied, so follow-ups know what changed. */
  applied?: number[]
  note?: string
  /** The area the request targeted. Cleared, with the cards' edits, once the recipe moves on. */
  selection?: Mask
  /** Per-card area approved by review: a created mask or the request's selection. */
  areas?: (Mask | undefined)[]
  /** Bumped when the cards are rebuilt so their slider state resets. */
  rev: number
}

// Bounded prior-turn history so follow-ups know what was asked, suggested and
// applied without overflowing the backend's limits (16 messages, 48 KiB).
export function buildHistory(turns: readonly Turn[]): HistoryMessage[] {
  const pairs: [HistoryMessage, HistoryMessage][] = []
  for (const turn of turns) {
    if (turn.run && turn.run.outcome !== 'done') continue
    const reply = turn.cards.map((card, i) => `${summarizeCard(card)}${turn.applied?.includes(i) ? ' [applied]' : ''}`)
    if (!reply.length) continue
    const asked = turn.selection ? `${turn.prompt}\n[Targeted: selected area]` : turn.prompt
    pairs.push([
      { role: 'user', content: asked.slice(0, 2000) },
      { role: 'assistant', content: reply.join('\n').slice(0, 4000) },
    ])
  }
  const kept: HistoryMessage[] = []
  let chars = 0
  for (const [user, assistant] of pairs.reverse()) {
    const cost = user.content.length + assistant.content.length
    if (kept.length + 2 > MAX_HISTORY_MESSAGES || chars + cost > MAX_HISTORY_CHARS) break
    kept.unshift(user, assistant)
    chars += cost
  }
  return kept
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
  /** Lightweight pre-roll cue for card hover/slider preview (never fires for Point-and-Say highlight). */
  onCue?: (next?: Recipe) => void
  /** Fires when Point-and-Say creates or clears a target mask selection. */
  onSelect?: (info: { u: number; v: number; kind?: string } | null) => void
  /** Fires when a run concludes with an error or stop. */
  onOutcome?: (outcome: 'done' | 'error' | 'stopped') => void
  /** Imports additional photos into the open batch. */
  onImport?: () => void
}

export function Assistant({ image, recipe, point, aiming, aim, preview, apply, undo, onActivity, onCue, onSelect, onOutcome, onImport }: Props) {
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
  // A persistent, uncommitted local preview (suggested look or quick chip).
  // Shows in the mat with a Cancel/Apply bar; nothing is sent to a model.
  const [local, setLocal] = useState<LocalPick | null>(null)
  const [playfulOn, setPlayfulOn] = useState(() => playfulDirector.getSnapshot().enabled)
  const [canAnimate, setCanAnimate] = useState(() => playfulDirector.getSnapshot().active)
  const active = useRef<symbol | null>(null)
  const seq = useRef(0)
  const thread = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const scope = providers[provider]
  const missing = scope.cli
    ? `${scope.name} was not found on this Mac. Install it and sign in from Terminal.`
    : `Add your ${scope.name} API key to start.`
  const desktop = isTauri()

  useEffect(() => playfulDirector.subscribe(snap => {
    setPlayfulOn(snap.enabled)
    setCanAnimate(snap.active)
  }), [])

  const activeTurn = busy ? turns.find(turn => turn.run && !turn.run.outcome) : undefined
  const working = activeTurn?.run
  useEffect(() => {
    onActivity?.(working && {
      stage: working.stage,
      started: working.started,
      cards: activeTurn?.cards.length,
      label: working.detail || stageLabel(working.stage, scope.name),
      target: selection ? target : undefined,
      selectionKind: selection ? 'object' : undefined,
    })
  }, [working?.stage, working?.detail, working?.started, activeTurn?.cards.length, scope.name, target?.u, target?.v, !!selection])
  useEffect(() => () => {
    onCue?.()
    onActivity?.(undefined)
    playfulDirector.cancel()
  }, [])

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
    if (el && pinned.current && (turns.length || last === recipe)) el.scrollTop = el.scrollHeight
  }, [turns, settings, last])

  useEffect(() => {
    const el = thread.current
    if (el && local) el.scrollTop = el.scrollHeight
  }, [local])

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
    stop()
    setBusy(false)
    setTurns([])
    setLast(undefined)
    setNotice('')
    setLocal(null)
  }, [image])

  // Reviewed edits and selections belong to the old recipe. Only untargeted
  // offline adjustments can be reused without a new review.
  useEffect(() => {
    setSelection(undefined)
    onSelect?.(null)
    onCue?.()
    setTarget(undefined)
    setBusy(false)
    setLocal(null)
    markStopped()
    setTurns(list => list.map(turn => {
      const stale = turn.selection || turn.areas?.length
      if (!stale) return turn
      return {
        ...turn, selection: undefined, areas: undefined, rev: turn.rev + 1,
        cards: turn.cards.map(card => ({ ...card, delta: {}, tool: undefined })),
      }
    }))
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
      // A stable id keeps the selection distinct from masks already in the recipe.
      if (mask.id == null) mask.id = Math.max(0, ...recipe.masks.map(m => m.id ?? 0)) + 1
      setSelection(mask)
      setTarget({ u: point.u, v: point.v })
      setNotice('')
      aim(false)
      onSelect?.({ u: point.u, v: point.v, kind: 'object' })
      preview(suggestion(withSelection(recipe, mask), { exposure: 0.9 }, mask))
    } catch {
      clearSelection()
      setNotice('Selection needs WebGL. Try again after restoring the preview.')
    } finally { session.dispose() }
  }, [point])

  function clearSelection() {
    setSelection(undefined)
    setTarget(undefined)
    onSelect?.(null)
    preview()
  }

  // Selecting a look/chip previews it persistently; Apply commits, Cancel
  // restores. Reused after either path — a pick never writes history.
  function pickLocal(pick: LocalPick) {
    setNotice('')
    setLocal(pick)
    onCue?.(pick.next)
    preview(pick.next)
  }
  function cancelLocal() {
    setLocal(null)
    onCue?.()
    preview()
  }
  function applyLocal() {
    if (!local) return
    stop()
    setLast(local.next)
    setNotice('')
    const label = `Local: ${local.label}`
    const next = local.next
    setLocal(null)
    onCue?.()
    apply(next, label)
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
    playfulDirector.playBalance(target)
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
    const history = buildHistory(turns)
    const id = addTurn({
      prompt: text0, provider: scope.name, selection: area, cards: [],
      run: { started, stage: 'capture', detail: 'Capturing the photo', steps: ['Capturing the photo'] },
    })
    const update = (patch: Partial<Turn>, run?: Partial<Run>) => {
      if (active.current !== token) return
      setTurns(list => list.map(turn => {
        if (turn.id !== id) return turn
        const merged = run && turn.run
          ? {
              ...turn.run, ...run,
              steps: run.detail && run.detail !== turn.run.detail ? [...turn.run.steps, run.detail] : turn.run.steps,
            }
          : turn.run
        return { ...turn, ...patch, run: merged }
      }))
    }
    setPrompt('')
    setBusy(true)
    setNotice('')
    setLocal(null)
    onCue?.()
    preview()
    try {
      const result = await guidedEdit({
        image, recipe, area, spot, request: text0, history,
        active: () => active.current === token,
        progress: p => update({}, p),
        ask: async args => {
          let text = ''
          const stream = new Channel<string>()
          stream.onmessage = chunk => {
            if (active.current === token) text = (text + chunk).slice(0, 32768)
          }
          await invoke('assist', { provider, model: model.trim(), ...args, stream })
          return text
        },
      })
      if (active.current !== token) return
      update({ cards: result.cards, areas: result.areas, note: result.note },
        { outcome: 'done', finished: since(started) })
      onOutcome?.('done')
    } catch (reason) {
      if (active.current !== token) return
      // CLI errors are fixed, user-safe messages from the desktop backend.
      update({ note: scope.cli && typeof reason === 'string' ? reason
        : 'Request failed. Check the provider, model and API key in settings.' },
        { outcome: 'error', finished: since(started) })
      onOutcome?.('error')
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
      {!settings && <span className="assistant-orb" aria-hidden="true"><Sparkles /></span>}
      <div className="assistant-heading">
        <h2>{settings ? 'Settings' : 'Photograph Assistant'}</h2>
        {!settings && <span className="assistant-model" title={desktop ? `${scope.name} · ${model}` : undefined}>
          {desktop ? scope.name : 'Local tools'}
        </span>}
      </div>
      {!settings && <IconButton className="assistant-gear" aria-label="Assistant settings" title="Settings"
        onClick={() => { cancelLocal(); setSettings(true) }}><Settings /></IconButton>}
    </header>

    {settings ? <div className="assistant-settings">
      <section className="playful-setting" aria-label="Appearance">
        <div className="playful-setting-copy">
          <strong>Playful edits</strong>
          <span>A small lamp responds to Enhance, suggestions and larger adjustments.</span>
          {canAnimate && <button type="button" className="workshop-demo" onClick={() => playfulDirector.playBalance(undefined, true)}
            disabled={busy}>Preview animation</button>}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={playfulOn}
          aria-label="Playful edits"
          className="playful-switch"
          data-checked={playfulOn || undefined}
          onClick={() => playfulDirector.setEnabled(!playfulOn)}
        >
          <span className="playful-switch-thumb" aria-hidden="true" />
        </button>
      </section>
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
          <strong className="assistant-hello">Let’s make it yours.</strong>
          <p>Ask for an edit, pick a suggested look, or use a quick edit — everything previews first and only Apply saves changes.</p>
          <SuggestedLooks image={image} recipe={recipe} selected={local?.id} disabled={busy || !!selection} onPick={pickLocal} />
          {selection && <p className="assistant-note-line">Suggested looks are unavailable on a selected area.</p>}
          <div className="quick-chips" aria-label="Quick edits">
            <Chip disabled={busy} onPressedChange={balance}><Wand2 aria-hidden="true" />Auto-balance offline</Chip>
            <Chip disabled={busy || !!selection} onPressedChange={() => pickLocal({ id: 'warmer', label: 'Warmer',
              next: editRecipe(recipe, {}, { temp: 6 }) })}>Warmer</Chip>
            <Chip disabled={busy || !!selection} onPressedChange={() => pickLocal({ id: 'brighter', label: 'Brighter',
              next: editRecipe(recipe, {}, { exposure: 0.25 }) })}>Brighten</Chip>
            <Chip disabled={busy || !!selection} onPressedChange={() => pickLocal({ id: 'tealhour', label: 'Teal Hour',
              next: editRecipe(recipe, { tool: { type: 'look', id: 'tealhour', amount: 70 } }, {}) })}>Cinematic</Chip>
          </div>
          {blocked && <p className="assistant-blocked">{blocked}
            {desktop && <Button size="sm" onClick={() => setSettings(true)}><Settings aria-hidden="true" />Open settings</Button>}
          </p>}
          <details className="more-requests">
            <summary>More requests</summary>
            <Suggestions aria-label="Suggested requests">
              {PROMPTS.map(text => <Suggestion key={text} suggestion={text} disabled={busy || !desktop} onClick={next => {
                setPrompt(next)
                void send(next)
              }} />)}
            </Suggestions>
          </details>
        </div>}
        {turns.map(turn => <article key={turn.id} className="chat-turn">
          <div className="chat-user">
            <p>{turn.prompt}</p>
            {turn.selection && <span className="chat-tag"><Crosshair aria-hidden="true" />Selected area</span>}
          </div>
          <div className="chat-reply">
            {turn.run && <RunTrace run={turn.run} name={turn.provider} cards={turn.cards.length} />}
            {turn.note && <p className="chat-note">{turn.note}</p>}
            {turn.cards.map((card, i) => {
              const area = turn.areas?.[i] ?? turn.selection
              return <PhotoSuggestion key={`${turn.rev}:${i}:${card.title}`} card={card}
                applied={turn.applied?.includes(i)}
                streaming={!!turn.run && !turn.run.outcome}
                preview={delta => {
                  if (area && delta && !Object.keys(applicableDelta(delta, area)).length && !card.tool) {
                    onCue?.(undefined)
                    return preview()
                  }
                  const next = delta ? editRecipe(recipe, card, delta, area) : undefined
                  onCue?.(next)
                  preview(next)
                }}
                apply={delta => {
                  const patch = area ? applicableDelta(delta, area) : delta
                  if (area && !card.tool && !Object.keys(patch).length) {
                    setNotice('Vibrance cannot be adjusted on a selected area.')
                    return
                  }
                  const next = editRecipe(recipe, card, patch, area)
                  stop()
                  setLast(next)
                  setNotice('')
                  setTurns(list => list.map(t => t.id !== turn.id || t.applied?.includes(i) ? t
                    : { ...t, applied: [...(t.applied ?? []), i] }))
                  apply(next, `AI: ${card.title}`)
                }} />
            })}
          </div>
        </article>)}
        {last === recipe && <Button size="sm" className="chat-undo" onClick={undo}><Undo2 aria-hidden="true" />Undo suggestion</Button>}
        {local && <div className="local-preview" role="group" aria-label="Local preview">
          <span className="local-badge">Preview</span>
          <span className="truncate">{local.label}</span>
          <Button size="sm" variant="ghost" onClick={cancelLocal}>Cancel</Button>
          <Button size="sm" variant="primary" onClick={applyLocal}>Apply</Button>
        </div>}
      </div>

      <form className="chat-composer" onSubmit={submit}>
        <p className="chat-notice" role="status" aria-live="polite">{notice}</p>
        {(aiming || selection) && <div className="chat-context">
          <Crosshair aria-hidden="true" />
          <span>{selection ? 'Selected area. Only it will change.' : 'Click the photo to select an area.'}</span>
          <IconButton aria-label={selection ? 'Clear selection' : 'Cancel selecting'} disabled={busy}
            onClick={() => { clearSelection(); aim(false) }}><X /></IconButton>
        </div>}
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
            {onImport && <IconButton aria-label="Import photos" title="Import photos" onClick={onImport}><Plus /></IconButton>}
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
                onOutcome?.('stopped')
              }}><Square /></IconButton>
              : <IconButton type="submit" variant="primary" className="chat-send" aria-label={`Send to ${scope.name}`}
                title={`Send to ${scope.name} (Enter)`} disabled={!canSend}><ArrowUp /></IconButton>}
          </div>
          {desktop && <p className="chat-disclosure">Sending shares a {SNAPSHOT_MAX_EDGE} px preview, your adjustment values, this message and earlier ones in this chat with {scope.name}. Your original file stays here. Up to 4 calls per edit, 6 for alternatives; charges may apply.</p>}
        </div>
      </form>
    </>}
  </section>
}
