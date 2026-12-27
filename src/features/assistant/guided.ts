import { z } from 'zod'
import { EngineSession } from '../../engine/gl/engine'
import { recipesEqual } from '../../engine/model/equal'
import { MAX_MASKS, type Mask, type Recipe } from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import { cloneRecipe } from '../../engine/replay'
import { cardSchema, parseCards, type Card } from './cards'
import {
  applicableDelta, comparison, describePoint, editRecipe, limits, snapshot, summarizeSelection, withSelection, type Delta,
} from './context'
import {
  inspectionPrompt, loadGuidance, proposalPrompt, readRoute, reviewPrompt, type Capabilities,
} from './skill'

type History = { role: 'user' | 'assistant'; content: string }[]
type Ask = (args: { system: string; prompt: string; jpeg: string; history?: History }) => Promise<string>
export type Progress = { stage: 'wait' | 'write'; detail: string; guide?: string }
export type Result = { cards: Card[]; areas: (Mask | undefined)[]; note?: string }

// Only the verdict fields are read; drafts must never expose unreviewed output.
const verdictSchema = z.discriminatedUnion('verdict', [
  z.object({ verdict: z.literal('accept'), note: z.string().trim().min(1).max(400) }).strict(),
  z.object({ verdict: z.literal('reject'), note: z.string().trim().min(1).max(400) }).strict(),
  z.object({ verdict: z.literal('revise'), note: z.string().trim().min(1).max(400), replacement: cardSchema }).strict(),
])
type Verdict = z.infer<typeof verdictSchema>

function readJson<T>(text: string, schema: z.ZodType<T>): T | undefined {
  try {
    return schema.safeParse(JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))).data
  } catch { return undefined }
}

function boundedDelta(delta: Delta): boolean {
  return Object.entries(delta).every(([key, value]) => {
    const range = limits[key as keyof typeof limits]
    return !!range && typeof value === 'number' && Number.isFinite(value) && value >= range[0] && value <= range[1]
  })
}

// Keep only deltas a card can honestly claim: bounded sliders, and never a
// global change standing in for a targeted one.
function checkedDelta(card: Card, area?: Mask): Delta | undefined {
  // Bounds are checked on the model's raw numbers: applicableDelta clamps, and
  // an out-of-range suggestion must be rejected, not silently repaired.
  if (!boundedDelta(card.delta)) return undefined
  const delta = applicableDelta(card.delta, area)
  if (card.tool?.type === 'mask' && !Object.keys(delta).length) return undefined
  if (area && Object.keys(card.delta).length > 0 && !Object.keys(delta).length && !card.tool) return undefined
  return delta
}

// A targeted mask comes from a private session so the live recipe is untouched.
// Returns null when the detector cannot produce one for this photo.
function autoMask(image: OpenPhoto, recipe: Recipe, target: 'sky' | 'subject' | 'skin' | 'background'): Mask | null {
  const session = new EngineSession(image.source)
  try {
    Object.assign(session.recipe, cloneRecipe(recipe))
    const mask = session.addAutoMask(target, { refine: true })
    if (mask && target === 'background') {
      mask.adj.blur = 0
      mask.name = 'Background'
    }
    return mask ?? null
  } finally {
    try {
      session.dispose()
    } catch { /* Cleanup is best effort. */ }
  }
}

export async function guidedEdit({ image, recipe, area, spot, request, history, ask, active, progress }: {
  image: OpenPhoto
  recipe: Recipe
  area?: Mask
  spot?: { u: number; v: number }
  request: string
  /** Earlier turns; only the classify and propose calls see them. */
  history?: History
  ask: Ask
  active: () => boolean
  progress: (p: Progress) => void
}): Promise<Result> {
  const caps: Capabilities = { selected: !!area, canMask: !image.cpu && recipe.masks.length < MAX_MASKS }
  const check = () => {
    if (!active()) throw new DOMException('The request was stopped.', 'AbortError')
  }
  // The provider only ever receives the prompt trio, never app internals.
  const call = async (system: string, prompt: string, jpeg: string, past?: History) => {
    check()
    const reply = await ask({ system, prompt, jpeg, ...(past?.length ? { history: past } : {}) })
    check()
    return reply
  }

  check()
  const before = await snapshot(image, withSelection(recipe, area))
  check()
  const prompt = `${request}\nCurrent adjustments: ${before.context}\nPreview statistics: ${JSON.stringify(before.stats)}${area ? `\nTarget: selected object only. ${describePoint(spot, summarizeSelection(image, recipe, area))}` : ''}`

  progress({ stage: 'wait', detail: 'Identifying the scene' })
  const plan = readRoute(await call(await inspectionPrompt(), prompt, before.jpeg, history))
  if (!plan) return { cards: [], areas: [], note: 'The assistant could not classify that request. Try rephrasing it.' }

  progress({ stage: 'wait', detail: 'Consulting the photo guide' })
  const { workflow, sources } = await loadGuidance(plan, request)
  check()
  const guide = `${plan.genre} · Pass ${plan.pass} · ${sources.join(', ')}`

  progress({ stage: 'write', detail: 'Preparing a suggestion', guide })
  const proposed = parseCards(
    await call(proposalPrompt(plan, workflow, caps), `${prompt}\nVisual goal: ${JSON.stringify(plan.focus)}`, before.jpeg, history),
    false,
  ).slice(0, 3)

  if (plan.mode === 'advice') {
    // Text-only answers skip review entirely; nothing actionable is offered.
    const cards = proposed.filter(card => !Object.keys(card.delta).length && !card.tool)
    return { cards, areas: cards.map(() => undefined), note: cards.length ? undefined : 'No answer came back. Try rephrasing.' }
  }

  const cards: Card[] = [], areas: (Mask | undefined)[] = [], reasons: string[] = []
  let canRevise = true
  for (const candidate of proposed) {
    check()
    if (!candidate.tool && !Object.keys(candidate.delta).length) {
      cards.push(candidate); areas.push(undefined); continue
    }
    if (area && candidate.tool) { reasons.push('Tools are unavailable on a selected area.'); continue }
    let target = area
    if (candidate.tool?.type === 'mask') {
      if (!caps.canMask) { reasons.push('Masks are unavailable for this photo.'); continue }
      target = autoMask(image, recipe, candidate.tool.target) ?? undefined
      if (!target) { reasons.push(`No ${candidate.tool.target} mask could be detected in this photo.`); continue }
    }
    const base = withSelection(recipe, target)
    // Up to three candidates, with just one additional review shared across them.
    let current = candidate
    for (let attempt = 0; attempt < 2; attempt++) {
      const delta = checkedDelta(current, target)
      if (!delta) { reasons.push('The suggested adjustment was out of range.'); break }
      const prepared = { ...current, delta }
      const next = editRecipe(base, prepared, delta, target)
      if (recipesEqual(base, next)) { reasons.push('The suggestion made no visible change.'); break }
      progress({ stage: 'write', detail: attempt ? 'Checking a revision' : 'Comparing before and after', guide })
      const after = await snapshot(image, next)
      check()
      const verdict = readJson<Verdict>(await call(await reviewPrompt(caps, canRevise), reviewText(prompt, before, prepared, after, workflow), comparison(before.canvas, after.canvas)), verdictSchema)
      if (!verdict) { reasons.push('The review could not be verified.'); break }
      if (verdict.verdict === 'accept') { cards.push({ ...prepared, note: verdict.note }); areas.push(target); break }
      if (verdict.verdict === 'reject' || !canRevise) { reasons.push(verdict.note); break }
      canRevise = false
      const tool = verdict.replacement.tool
      if (candidate.tool?.type !== tool?.type || (candidate.tool?.type === 'mask' && (tool?.type !== 'mask' || tool.target !== candidate.tool.target))) {
        reasons.push('The revision no longer matched the original target.'); break
      }
      current = verdict.replacement
    }
  }
  return { cards, areas, note: cards.length ? undefined : reasons[0] ?? 'No usable suggestion came back. Try rephrasing, or another model in settings.' }
}

function reviewText(
  prompt: string,
  before: { stats: unknown; canvas: HTMLCanvasElement },
  card: Card,
  after: { stats: unknown },
  workflow: string,
): string {
  const layout = before.canvas.width >= before.canvas.height ? 'Before: top. After: bottom.' : 'Before: left. After: right.'
  return `${prompt}\n${layout}\nCandidate: ${JSON.stringify(card)}\nAfter statistics: ${JSON.stringify(after.stats)}\nGenre and pass guidance:\n${workflow}`
}
