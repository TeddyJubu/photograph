import { expect, test } from 'vitest'
import { buildHistory, type Turn } from './Assistant'

const done = (started: number) => ({ started, stage: 'write' as const, detail: '', steps: [], outcome: 'done' as const, finished: 1 })

test('buildHistory summarizes cards, tags applied ones, skips failed turns, and bounds size', () => {
  const turns: Turn[] = [
    {
      id: 1, prompt: 'Why does this look flat?', provider: 'OpenAI', rev: 0, run: done(1),
      cards: [{ kind: 'CritiqueCard', title: 'Narrow midtones', note: 'Shadows are lifted.', delta: {} }],
    },
    {
      id: 2, prompt: 'Fix the sky', provider: 'OpenAI', rev: 0, run: done(2), applied: [0],
      cards: [{ kind: 'AdjustmentSuggestion', title: 'Hold back sky', note: 'Reduce glare.', delta: { exposure: -0.4 }, tool: { type: 'mask', target: 'sky' } }],
    },
    {
      id: 3, prompt: 'Failed turn', provider: 'OpenAI', rev: 0, cards: [], note: 'Request failed.',
      run: { ...done(3), outcome: 'error' },
    },
  ]

  const history = buildHistory(turns)
  expect(history).toHaveLength(4)
  expect(history[0]).toEqual({ role: 'user', content: 'Why does this look flat?' })
  expect(history[1]).toEqual({ role: 'assistant', content: 'Narrow midtones — Shadows are lifted.' })
  expect(history[3].content).toBe('Hold back sky — Reduce glare. — [exposure −0.40, Mask · sky] [applied]')

  const many = Array.from({ length: 10 }, (_, i): Turn => ({ ...turns[0], id: 10 + i, prompt: `ask ${i}` }))
  const bounded = buildHistory(many)
  expect(bounded).toHaveLength(12)
  expect(bounded.at(-2)?.content).toBe('ask 9') // keeps the most recent turns
})
