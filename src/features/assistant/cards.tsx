import { createLibrary, defineAction, defineComponent, Renderer, useTriggerAction } from '@openuidev/react-lang'
import { createContext, useContext, useRef, useState } from 'react'
import { z } from 'zod'
import { lookById, lookIds } from '../../engine/model/looks'
import { Button } from '../../ui'
import { deltaRange, limits, type Delta } from './context'

const kinds = ['PhotoCard', 'CritiqueCard', 'AdjustmentSuggestion', 'PresetCard', 'CullBadge'] as const
const slider = z.enum(Object.keys(limits) as [keyof Delta, ...(keyof Delta)[]])
const patch = z.partialRecord(slider, z.number().min(-100).max(100))

// Bounded optional tool: one targeted mask edit, a look, or a relative crop.
const unit = z.number().min(0).max(1)
const side = z.number().min(.5).max(1)
const tool = z.discriminatedUnion('type', [
  z.object({ type: z.literal('mask'), target: z.enum(['sky', 'subject', 'skin', 'background']) }).strict(),
  z.object({ type: z.literal('look'), id: z.string().refine(id => id !== 'none' && lookIds.includes(id)), amount: z.number().int().min(1).max(100) }).strict(),
  z.object({ type: z.literal('crop'), rect: z.tuple([unit, unit, side, side]).refine(([x, y, w, h]) => x + w <= 1 && y + h <= 1 && (w < 1 || h < 1)) }).strict(),
])

export const cardSchema = z.object({
  kind: z.enum(kinds), title: z.string().trim().min(1).max(80),
  note: z.string().max(800), delta: patch.optional().default({}),
  tool: tool.optional(),
}).strict()
  .refine(c => !c.tool || (c.tool.type === 'mask' ? Object.keys(c.delta).length > 0 : !Object.keys(c.delta).length))

export type Card = z.infer<typeof cardSchema>

const MAX_INPUT = 32768
const MAX_CARDS = 6

type Segment =
  | { type: 'text'; text: string; end: number }
  | { type: 'json'; text: string; closed: boolean; end: number }

// Scan top-level JSON objects and arrays that start a line, respecting quoted
// strings and escapes. Accepts single-line JSONL, pretty-printed multi-line
// objects, JSON arrays and fenced ```json blocks.
function scanSegments(input: string, streaming: boolean): Segment[] {
  const text = input.slice(0, MAX_INPUT)
  const out: Segment[] = []
  let i = 0
  let textStart = 0
  const flushText = (end: number) => {
    if (end > textStart) out.push({ type: 'text', text: text.slice(textStart, end), end })
  }
  while (i < text.length) {
    const ch = text[i]
    if ((ch !== '{' && ch !== '[') || text.slice(text.lastIndexOf('\n', i - 1) + 1, i).trim() !== '') {
      i++
      continue
    }
    const start = i
    const stack: string[] = [ch === '{' ? '}' : ']']
    let inStr = false
    let esc = false
    i++
    while (i < text.length && stack.length > 0) {
      const c = text[i]
      if (inStr) {
        if (esc) esc = false
        else if (c === '\\') esc = true
        else if (c === '"') inStr = false
      } else if (c === '"') inStr = true
      else if (c === '{') stack.push('}')
      else if (c === '[') stack.push(']')
      else if (c === stack[stack.length - 1]) stack.pop()
      i++
    }
    const closed = stack.length === 0
    if (closed || streaming) {
      flushText(start)
      out.push({ type: 'json', text: text.slice(start, i), closed, end: i })
      textStart = i
    } else {
      i = start + 1
    }
  }
  flushText(text.length)
  return out
}

// Strict: a card that fails the schema is dropped, never repaired.
function parseJsonValue(slice: string): Card[] {
  if (slice.length > 16384) return []
  try {
    const parsed: unknown = JSON.parse(slice)
    const cards: Card[] = []
    for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
      const result = cardSchema.safeParse(item)
      if (result.success) cards.push(result.data)
      if (cards.length === MAX_CARDS) break
    }
    return cards
  } catch { return [] /* Invalid provider output is not an edit. */ }
}

function cleanProse(raw: string): string {
  return raw.split('\n').filter(line => !/^```[\w-]*$/.test(line.trim()) && !/^root\s*=/.test(line.trim())).join('\n').trim()
}

// The renderer receives trusted component names and a numeric index only.
// Provider prose is React text, never executable OpenUI expressions or URLs.
export function parseCards(text: string, streaming: boolean): Card[] {
  const sliced = text.slice(0, MAX_INPUT)
  const cards: Card[] = []
  for (const seg of scanSegments(sliced, streaming)) {
    if (seg.type !== 'json' || !seg.closed) continue
    // Hold the very last block back while streaming until something follows it.
    if (streaming && seg.end === sliced.length) continue
    for (const card of parseJsonValue(seg.text)) {
      cards.push(card)
      if (cards.length === MAX_CARDS) return cards
    }
  }
  return cards
}

// Reads the title and note out of an unfinished JSON object (single-line,
// multi-line or fenced) so the panel can show a suggestion being written.
// Display text only: never an edit.
export function draftCard(text: string): { title: string; note: string } | undefined {
  const last = [...scanSegments(text, true)].reverse().find(seg => seg.type === 'json' && !seg.closed)
  if (!last || last.text.length > 16384) return undefined
  const field = (key: string) => {
    const match = last.text.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`))
    if (!match) return ''
    return match[1].replace(/\\u[0-9a-fA-F]{0,3}$|\\$/, '').replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, c: string) =>
      c[0] === 'u' ? String.fromCharCode(parseInt(c.slice(1), 16)) : c === 'n' || c === 't' ? ' ' : c)
  }
  const draft = { title: field('title').slice(0, 80), note: field('note').slice(0, 800) }
  return draft.title || draft.note ? draft : undefined
}

// The streamed reply as plain text: card blocks become "Title — note", other
// prose passes through, and half-written JSON is hidden until it has text.
export function replyText(text: string): string {
  const lines: string[] = []
  for (const seg of scanSegments(text, true)) {
    if (seg.type === 'text') {
      const prose = cleanProse(seg.text)
      if (prose) lines.push(prose)
      continue
    }
    const cards = seg.closed ? parseJsonValue(seg.text) : []
    const shown = cards.length ? cards : seg.closed ? [] : [draftCard(seg.text)].filter(c => !!c)
    for (const card of shown) lines.push([card.title, card.note].filter(Boolean).join(' — '))
  }
  return lines.join('\n')
}

const LABELS: Record<keyof Delta, string> = {
  exposure: 'Exposure',
  contrast: 'Contrast',
  temp: 'Temperature',
  tint: 'Tint',
  highlights: 'Highlights',
  shadows: 'Shadows',
  whites: 'Whites',
  blacks: 'Blacks',
  vibrance: 'Vibrance',
  saturation: 'Saturation',
  texture: 'Texture',
  clarity: 'Clarity',
  dehaze: 'Dehaze',
  sharpen: 'Sharpen',
  nr: 'Noise reduction',
  nrColor: 'Color NR',
  vignette: 'Vignette',
  grain: 'Grain',
  lookAmt: 'Look amount',
  lookMood: 'Look mood',
}

function readout(key: keyof Delta, value: number) {
  const text = key === 'exposure' ? Math.abs(value).toFixed(2) : String(Math.round(Math.abs(value)))
  return `${value < 0 ? '−' : value > 0 ? '+' : ''}${text}`
}

// A short factual summary of the card's bounded tool, when it has one.
function toolLine(t: NonNullable<Card['tool']>): string {
  if (t.type === 'mask') return `Mask · ${t.target}`
  if (t.type === 'look') return `Look · ${lookById(t.id).name} · ${t.amount}%`
  const [x, y, w, h] = t.rect
  return `Crop · ${Math.round(w * 100)}% × ${Math.round(h * 100)}% from ${Math.round(x * 100)}%, ${Math.round(y * 100)}%`
}

// One line per card for the multi-turn history: title, note and its edits.
export function summarizeCard(card: Card): string {
  const ops = Object.entries(card.delta).map(([key, value]) => `${key} ${readout(key as keyof Delta, value)}`)
  if (card.tool) ops.push(toolLine(card.tool))
  return [card.title, card.note, ops.length ? `[${ops.join(', ')}]` : ''].filter(Boolean).join(' — ')
}

const Apply = defineAction({ name: 'ApplyEdit', description: 'Commit one reviewed adjustment.', params: z.object({ delta: patch }) })
type Controls = { card: Card; applied?: boolean; preview: (delta?: Delta) => void; apply: (delta: Delta) => void }
const Actions = createContext<Controls | null>(null)

function Suggestion() {
  const { card, applied, preview } = useContext(Actions)!
  const [delta, setDelta] = useState<Delta>(card.delta)
  const hovered = useRef(false)
  const trigger = useTriggerAction()
  const keys = Object.keys(delta) as (keyof Delta)[]
  const actionable = keys.length > 0 || !!card.tool
  return <article className="suggestion" onMouseMove={event => {
    // A card can scroll into place underneath the Auto-balance click.
    if (hovered.current || !actionable || (!event.movementX && !event.movementY)) return
    hovered.current = true
    preview(delta)
  }} onMouseLeave={() => {
    hovered.current = false
    preview()
  }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) preview()
    }}>
    <div className="suggestion-head">
      <strong>{card.title}</strong>
      {applied && <span className="suggestion-badge suggestion-badge-applied">Applied</span>}
    </div>
    <p>{card.note}</p>
    {card.tool && <p>{toolLine(card.tool)}</p>}
    {keys.map(key => <label key={key} className="suggestion-range">
      {LABELS[key]} <span>{readout(key, delta[key] ?? 0)}</span>
      <input type="range" min={Math.max(-100, deltaRange(limits[key])[0])} max={Math.min(100, limits[key][1])} step={key === 'exposure' ? 0.05 : 1}
        value={delta[key]} onChange={event => {
          const next = { ...delta, [key]: event.target.valueAsNumber }
          setDelta(next)
          preview(next)
        }} />
    </label>)}
    {actionable && <div className="assistant-row">
      <Button size="sm" onClick={() => preview(delta)}>Preview</Button>
      <Button size="sm" variant="primary" onClick={() => void trigger('Apply', undefined, {
        steps: [{ type: 'custom_action', name: Apply.name, params: { delta } }],
      })}>{applied ? 'Apply again' : 'Apply'}</Button>
    </div>}
  </article>
}

export const photographLibrary = createLibrary({
  root: 'PhotoCard', actions: [Apply],
  components: kinds.map(name => defineComponent({
    name, description: `Show one ${name} by index`, props: z.object({ index: z.number() }),
    component: Suggestion,
  })),
})

export function PhotoSuggestion(props: Controls & { streaming: boolean }) {
  return <Actions.Provider value={props}>
    <Renderer library={photographLibrary} response={`root = ${props.card.kind}(0)`} isStreaming={props.streaming}
      onAction={action => {
        if (action.type !== 'ApplyEdit') return
        const parsed = patch.safeParse(action.params.delta)
        if (parsed.success) props.apply(parsed.data)
      }} />
  </Actions.Provider>
}
