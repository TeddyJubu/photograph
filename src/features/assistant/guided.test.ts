import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Source } from '../../engine/gl/engine'
import { lookIds } from '../../engine/model/looks'
import { MAX_MASKS, newMask, newRecipe, type Mask, type Recipe } from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import type { Card } from './cards'
import { editRecipe } from './context'
import { guidedEdit, type Progress as GuidedProgress } from './guided'
import { inspectionPrompt, loadGuidance, proposalPrompt, readRoute, reviewPrompt } from './skill'

const mock = vi.hoisted(() => {
  const state: {
    sessions: { recipe: Recipe; maskCalls: string[] }[]
    masks: boolean
    disposed: number
  } = { sessions: [], masks: true, disposed: 0 }
  const emptyAdj = () => ({
    exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
    temp: 0, tint: 0, hue: 0, saturation: 0, texture: 0, clarity: 0, dehaze: 0,
    sharpen: 0, noise: 0, blur: 0,
  })
  class EngineSession {
    recipe = {} as Recipe
    readonly source: Source
    maskCalls: string[] = []
    constructor(source: Source) {
      this.source = source
      state.sessions.push({ recipe: this.recipe, maskCalls: this.maskCalls })
    }
    renderGL(w: number, h: number) {
      const px = new Uint8Array(w * h * 4)
      px.fill(96)
      return px
    }
    render2D(w: number, h: number) {
      return { before: { width: w, height: h }, after: { width: w, height: h } }
    }
    addAutoMask(target: string) {
      this.maskCalls.push(target)
      if (!state.masks) return null
      const mask: Mask = { type: target === 'background' ? 'subject' : (target as Mask['type']), name: target, on: true, invert: target === 'background', opacity: 100, adj: emptyAdj() }
      return mask
    }
    dispose() {
      state.disposed++
    }
  }
  return { state, EngineSession }
})

vi.mock('../../engine/gl/engine', () => ({ EngineSession: mock.EngineSession }))

function installCanvas() {
  const urls: string[] = []
  vi.stubGlobal('document', {
    createElement: vi.fn(() => {
      const ctx = {
        drawImage: vi.fn(),
        putImageData: vi.fn(),
        fillRect: vi.fn(),
        getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4).fill(42),
          width: w,
          height: h,
        })),
      }
      return {
        width: 0,
        height: 0,
        getContext: vi.fn(() => ctx),
        toDataURL: vi.fn(() => {
          const url = `data:image/jpeg;base64,/9j/${urls.length}Q==`
          urls.push(url)
          return url
        }),
      }
    }),
  })
  return urls
}

function fakeImage(options: { cpu?: boolean } = {}) {
  return {
    session: { recipe: {}, renderGL: vi.fn(), render2D: vi.fn(), dispose: vi.fn() },
    source: { bitmap: {} as CanvasImageSource, w: 2000, h: 1200, origW: 2000, origH: 1200 },
    grid: { px: new Uint8Array(), w: 1, h: 1 },
    cpu: options.cpu ?? false,
    label: 'photo.dng',
    context: {},
    close: vi.fn(),
  } as unknown as OpenPhoto
}

const ROUTE = JSON.stringify({ genre: 'landscape', pass: 2, focus: 'open shadows', mode: 'edit' })
const LIFT = JSON.stringify({ kind: 'AdjustmentSuggestion', title: 'Lift', note: 'Dark foreground', delta: { shadows: 20 } })

type AskArgs = { system: string; prompt: string; jpeg: string }
function askQueue(replies: string[]) {
  const calls: AskArgs[] = []
  const ask = vi.fn(async (args: AskArgs) => {
    calls.push(args)
    return replies[Math.min(calls.length - 1, replies.length - 1)]
  })
  return { ask, calls }
}

function harness(replies: string[], options: { cpu?: boolean; area?: Mask; masks?: number } = {}) {
  const recipe = newRecipe()
  for (let i = 0; i < (options.masks ?? 0); i++) recipe.masks.push(newMask('subject'))
  const progress: GuidedProgress[] = []
  const { ask, calls } = askQueue(replies)
  const run = (active: () => boolean = () => true) =>
    guidedEdit({
      image: fakeImage({ cpu: options.cpu }), recipe, area: options.area,
      spot: options.area ? { u: 0.5, v: 0.6 } : undefined,
      request: 'brighten the shadows', ask, active, progress: p => progress.push(p),
    })
  return { recipe, ask, calls, progress, run }
}

const accept = JSON.stringify({ verdict: 'accept', note: 'Visible lift, detail retained' })

beforeEach(() => {
  mock.state.sessions.length = 0
  mock.state.masks = true
  mock.state.disposed = 0
  installCanvas()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('skill prompts', () => {
  it('keeps every system prompt under the desktop 32 KiB cap', async () => {
    const plan = readRoute(ROUTE)!
    const caps = { selected: false, canMask: true }
    const { workflow } = await loadGuidance(plan, 'open shadows')
    expect(workflow).toContain('E-005 Open shadows without losing depth')
    expect(workflow).toContain('Landscapes')
    for (const prompt of [
      await inspectionPrompt(),
      proposalPrompt(plan, workflow, caps),
      await reviewPrompt(caps, true),
      await reviewPrompt(caps, false),
    ]) {
      expect(new TextEncoder().encode(prompt).length).toBeLessThan(32 * 1024)
    }
    expect(await inspectionPrompt()).toContain('advice')
  })

  it('loads the matching genre and pass, not another one', async () => {
    const portrait = readRoute(JSON.stringify({ genre: 'portrait', pass: 5, focus: 'skin retouch', mode: 'edit' }))!
    const { workflow, sources } = await loadGuidance(portrait, 'even out the skin')
    expect(workflow).toContain('Portraits')
    expect(workflow).not.toContain('Landscapes')
    expect(sources.every(id => /^E-/.test(id))).toBe(true)
  })

  it('rejects malformed routes', () => {
    expect(readRoute('{"genre":"landscape","pass":2,"focus":"x","mode":"edit"}')).toBeTruthy()
    expect(readRoute('```json\n' + ROUTE + '\n```')).toBeTruthy()
    expect(readRoute('{"genre":"nature","pass":2,"focus":"x","mode":"edit"}')).toBeUndefined()
    expect(readRoute('{"genre":"landscape","pass":2.5,"focus":"x","mode":"edit"}')).toBeUndefined()
    expect(readRoute('not json')).toBeUndefined()
    expect(readRoute('{"genre":"landscape","pass":2,"focus":"","mode":"edit"}')).toBeUndefined()
  })
})

describe('guidedEdit', () => {
  it('reports an error when the route is invalid', async () => {
    const { run, calls } = harness(['nonsense'])
    const result = await run()
    expect(result.cards).toEqual([])
    expect(result.note).toMatch(/classify/)
    expect(calls.length).toBe(1)
  })

  it('loads guidance lazily and completes an accepted edit', async () => {
    const { run, calls, progress } = harness([ROUTE, LIFT, accept])
    const result = await run()
    expect(result.cards.length).toBe(1)
    expect(result.cards[0].delta.shadows).toBe(20)
    expect(result.cards[0].note).toBe('Visible lift, detail retained')
    expect(result.areas).toEqual([undefined])
    expect(calls.length).toBe(3)
    const guide = progress.map(p => p.guide).find(Boolean)
    expect(guide).toMatch(/^landscape · Pass 2 · E-/)
    // The same before jpeg was reused for inspection and proposal.
    expect(calls[1].jpeg).toBe(calls[0].jpeg)
    // Reviews send a comparison image, not the before preview.
    expect(calls[2].jpeg).not.toBe(calls[0].jpeg)
  })

  it('keeps advice text-only and skips review', async () => {
    const advice = JSON.stringify({ genre: 'portrait', pass: 8, focus: 'critique', mode: 'advice' })
    const { run, calls } = harness([advice, LIFT + '\n' + JSON.stringify({ kind: 'CritiqueCard', title: 'Nice', note: 'Good balance.', delta: {} })])
    const result = await run()
    expect(calls.length).toBe(2)
    expect(result.cards.length).toBe(1)
    expect(result.cards[0].kind).toBe('CritiqueCard')
  })

  it('rejects and reports without exposing drafts', async () => {
    const { run } = harness([ROUTE, LIFT, JSON.stringify({ verdict: 'reject', note: 'The lift crushes texture.' })])
    const result = await run()
    expect(result.cards).toEqual([])
    expect(result.note).toBe('The lift crushes texture.')
  })

  it('treats an unverifiable review as no suggestion', async () => {
    const { run } = harness([ROUTE, LIFT, 'sure, looks good'])
    const result = await run()
    expect(result.cards).toEqual([])
    expect(result.note).toMatch(/verified|review/i)
  })

  it('applies one revision, then accepts it', async () => {
    const gentler = JSON.stringify({ kind: 'AdjustmentSuggestion', title: 'Gentler lift', note: 'Keep clouds', delta: { exposure: 0.25 } })
    const revise = JSON.stringify({ verdict: 'revise', note: 'Too bright', replacement: JSON.parse(gentler) })
    const { run, calls } = harness([ROUTE, LIFT, revise, accept])
    const result = await run()
    expect(result.cards.length).toBe(1)
    expect(result.cards[0].title).toBe('Gentler lift')
    expect(result.cards[0].delta.exposure).toBe(0.25)
    expect(calls.length).toBe(4)
  })

  it('spends at most one revision', async () => {
    const other = JSON.stringify({ kind: 'AdjustmentSuggestion', title: 'Again', note: 'retry', delta: { shadows: 10 } })
    const revise = JSON.stringify({ verdict: 'revise', note: 'Not yet', replacement: JSON.parse(other) })
    const { run, calls } = harness([ROUTE, LIFT, revise, revise])
    const result = await run()
    expect(result.cards).toEqual([])
    expect(calls.length).toBe(4) // one revision review only
  })

  it('discards tools on a selected area and out-of-range deltas', async () => {
    const area = newMask('subject')
    const withTool = JSON.stringify({
      kind: 'AdjustmentSuggestion', title: 'Sky', note: 'x', delta: {},
      tool: { type: 'crop', rect: [0, 0, 0.8, 0.8] },
    })
    const { run, calls } = harness([ROUTE, withTool], { area })
    const result = await run()
    expect(result.cards).toEqual([])
    expect(result.note).toMatch(/selected area/i)
    expect(calls.length).toBe(2) // tools are refused before a review call

    const huge = JSON.stringify({ kind: 'AdjustmentSuggestion', title: 'Big', note: 'x', delta: { exposure: 6 } })
    const again = harness([ROUTE, huge])
    const res = await again.run()
    expect(res.cards).toEqual([])
    expect(res.note).toMatch(/range/)
  })

  it('creates a mask for a mask tool and keeps local edits isolated', async () => {
    const maskCard = JSON.stringify({
      kind: 'AdjustmentSuggestion', title: 'Sky lift', note: 'Bright sky', delta: { shadows: 15 },
      tool: { type: 'mask', target: 'sky' },
    })
    const { run } = harness([ROUTE, maskCard, accept])
    const result = await run()
    expect(result.cards.length).toBe(1)
    expect(result.areas[0]?.type).toBe('sky')
    expect(mock.state.sessions.some(s => s.maskCalls.includes('sky'))).toBe(true)
    expect(mock.state.disposed).toBeGreaterThan(0)
  })

  it('reports missing masks and honors the mask budget', async () => {
    const maskCard = JSON.stringify({
      kind: 'AdjustmentSuggestion', title: 'Sky lift', note: 'x', delta: { shadows: 15 },
      tool: { type: 'mask', target: 'sky' },
    })
    mock.state.masks = false
    const noDetector = await harness([ROUTE, maskCard]).run()
    expect(noDetector.cards).toEqual([])
    expect(noDetector.note).toMatch(/sky mask/)

    mock.state.masks = true
    const full = await harness([ROUTE, maskCard], { masks: MAX_MASKS }).run()
    expect(full.cards).toEqual([])
    expect(full.note).toMatch(/unavailable/)

    const cpu = await harness([ROUTE, maskCard], { cpu: true }).run()
    expect(cpu.cards).toEqual([])
    expect(cpu.note).toMatch(/unavailable/)
  })

  it('accepts look and crop tools and applies them relatively', () => {
    const lookId = lookIds.find(id => id !== 'none')!
    const recipe = newRecipe()
    recipe.geo.crop = [0.1, 0.1, 0.8, 0.8]
    const lookCard: Card = {
      kind: 'PresetCard', title: 'Look', note: '', delta: {},
      tool: { type: 'look', id: lookId, amount: 40 },
    }
    const withLook = editRecipe(recipe, lookCard, {}, undefined)
    expect(withLook.look).toBe(lookId)
    expect(withLook.lookAmt).toBe(40)
    expect(withLook.lookMood).toBe(0)

    const cropCard: Card = {
      kind: 'PhotoCard', title: 'Tighter', note: '', delta: {},
      tool: { type: 'crop', rect: [0, 0, 0.5, 1] },
    }
    const withCrop = editRecipe(recipe, cropCard, {}, undefined)
    expect(withCrop.geo.crop).toEqual([0.1, 0.1, 0.4, 0.8])
    expect(withCrop.geo.aspect).toBe('free')
  })

  it('includes preview statistics in the inspect prompt', async () => {
    const { run, calls } = harness([ROUTE, LIFT, accept])
    await run()
    const stats = JSON.parse(calls[0].prompt.match(/Preview statistics: (\{[^\n]+\})/)![1])
    expect(stats.p50).toBeCloseTo(42 / 255, 3)
  })

  it('keeps text-only cards in edit mode without a review', async () => {
    const text = JSON.stringify({ kind: 'CritiqueCard', title: 'No change needed', note: 'The photo is balanced.', delta: {} })
    const { run, calls } = harness([ROUTE, text])
    const result = await run()
    expect(result.cards.length).toBe(1)
    expect(result.cards[0].title).toBe('No change needed')
    expect(calls.length).toBe(2)
  })

  it('rejects a zero-delta mask before spending a review call', async () => {
    const flat = JSON.stringify({
      kind: 'AdjustmentSuggestion', title: 'Sky', note: 'x', delta: { exposure: 0 },
      tool: { type: 'mask', target: 'sky' },
    })
    const { run, calls } = harness([ROUTE, flat])
    const result = await run()
    expect(result.cards).toEqual([])
    expect(result.note).toMatch(/no visible change/i)
    expect(calls.length).toBe(2)
  })

  it('drops invalid tools before review', async () => {
    const invalid = [
      { type: 'look', id: 'not-a-real-look', amount: 40 },
      { type: 'crop', rect: [-0.2, 0, 0.9, 1] },
      { type: 'crop', rect: [0.4, 0, 0.8, 1] },
      { type: 'mask', target: 'clouds' },
    ]
    for (const tool of invalid) {
      const card = JSON.stringify({
        kind: 'AdjustmentSuggestion', title: 'Bad', note: 'x',
        delta: tool.type === 'mask' ? { shadows: 10 } : {}, tool,
      })
      const { run, calls } = harness([ROUTE, card])
      const result = await run()
      expect(result.cards).toEqual([])
      expect(calls.length).toBe(2) // no review call spent on schema failures
    }
  })

  it('reviews three alternatives with one shared revision in six calls', async () => {
    const proposal = [LIFT, LIFT, LIFT].join('\n')
    const gentler = { kind: 'AdjustmentSuggestion', title: 'Gentler lift', note: 'x', delta: { exposure: 0.25 } }
    const revise = JSON.stringify({ verdict: 'revise', note: 'Too bright', replacement: gentler })
    const { run, calls } = harness([ROUTE, proposal, revise, accept, accept, accept])
    const result = await run()
    expect(calls.length).toBe(6)
    expect(result.cards.length).toBe(3)
    expect(result.cards[0].delta.exposure).toBe(0.25)
    expect(result.cards[1].delta.shadows).toBe(20)
    expect(result.cards[2].delta.shadows).toBe(20)
  })

  it('throws when the run goes stale', async () => {
    const { run } = harness([ROUTE, LIFT, accept])
    let live = true
    const pending = run(() => live)
    live = false
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
