import { createLibrary, defineAction, defineComponent, Renderer, useTriggerAction } from '@openuidev/react-lang'
import { createContext, useContext, useRef, useState } from 'react'
import { z } from 'zod'
import { lookById, lookIds } from '../../engine/model/looks'
import { Button } from '../../ui'
import { limits, type Delta } from './context'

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

// The renderer receives trusted component names and a numeric index only.
// Provider prose is React text, never executable OpenUI expressions or URLs.
export function parseCards(text: string, streaming: boolean) {
  const lines = text.slice(0, 32768).split('\n')
  if (streaming) lines.pop()
  const cards: Card[] = []
  for (const line of lines) {
    if (!line.trim().startsWith('{') || line.length > 4096) continue
    try {
      const result = cardSchema.safeParse(JSON.parse(line))
      if (result.success) cards.push(result.data)
    } catch { /* Invalid provider output is not an edit. */ }
    if (cards.length === 6) break
  }
  return cards
}

// Reads the title and note out of the unfinished last line so the panel can
// show a suggestion being written. Display text only: never an edit.
export function draftCard(text: string): { title: string; note: string } | undefined {
  const line = text.slice(0, 32768).split('\n').pop() ?? ''
  if (!line.trim().startsWith('{') || line.length > 4096) return undefined
  const field = (key: string) => {
    const match = line.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`))
    if (!match) return ''
    return match[1].replace(/\\u[0-9a-fA-F]{0,3}$|\\$/, '').replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, c: string) =>
      c[0] === 'u' ? String.fromCharCode(parseInt(c.slice(1), 16)) : c === 'n' || c === 't' ? ' ' : c)
  }
  const draft = { title: field('title').slice(0, 80), note: field('note').slice(0, 800) }
  return draft.title || draft.note ? draft : undefined
}

// The streamed reply as plain text: card lines become "Title — note", other
// prose passes through, and half-written JSON is hidden until it has text.
export function replyText(text: string) {
  return text.slice(0, 32768).split('\n').map(line => {
    if (!line.trim().startsWith('{')) return line.trim()
    const card = draftCard(line)
    return card ? [card.title, card.note].filter(Boolean).join(' — ') : ''
  }).filter(Boolean).join('\n')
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
  clarity: 'Clarity',
  dehaze: 'Dehaze',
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

const Apply = defineAction({ name: 'ApplyEdit', description: 'Commit one reviewed adjustment.', params: z.object({ delta: patch }) })
type Controls = { card: Card; preview: (delta?: Delta) => void; apply: (delta: Delta) => void }
const Actions = createContext<Controls | null>(null)

function Suggestion() {
  const { card, preview } = useContext(Actions)!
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
    <strong>{card.title}</strong>
    <p>{card.note}</p>
    {card.tool && <p>{toolLine(card.tool)}</p>}
    {keys.map(key => <label key={key} className="suggestion-range">
      {LABELS[key]} <span>{readout(key, delta[key] ?? 0)}</span>
      <input type="range" min={limits[key][0]} max={limits[key][1]} step={key === 'exposure' ? 0.05 : 1}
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
      })}>Apply</Button>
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
