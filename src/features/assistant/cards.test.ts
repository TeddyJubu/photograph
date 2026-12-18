import { expect, test } from 'vitest'
import { draftCard, parseCards, replyText, systemPrompt } from './cards'

test('draftCard previews the card being streamed without waiting for valid JSON', () => {
  const done = JSON.stringify({ kind: 'CritiqueCard', title: 'Done', note: 'x' })
  expect(draftCard('')).toBeUndefined()
  expect(draftCard(`${done}\n`)).toBeUndefined()
  expect(draftCard('Sure! Here are')).toBeUndefined()
  expect(draftCard(`${done}\n{"kind":"AdjustmentSuggestion","title":"Open the sha`)).toEqual({ title: 'Open the sha', note: '' })
  expect(draftCard('{"title":"Lift \\"shadows\\"","note":"Keep\\nthe sky \\u00e9 bri')).toEqual({ title: 'Lift "shadows"', note: 'Keep the sky é bri' })
  expect(draftCard('{"title":"Cut mid escape\\')).toEqual({ title: 'Cut mid escape', note: '' })
  expect(draftCard('{"title":"Cut mid unicode\\u00')).toEqual({ title: 'Cut mid unicode', note: '' })
})

test('streaming only exposes complete, validated cards and never evaluates model expressions', () => {
  const card = { kind: 'CritiqueCard', title: 'Lift', note: 'Use soft light.', delta: { exposure: 0.2 } }
  const line = JSON.stringify(card)
  expect(parseCards(line, true)).toEqual([])
  expect(parseCards(`${line}\n${line.slice(0, 24)}`, true)).toEqual([card])
  expect(parseCards(`root = OpenUrl("https://example.invalid")\n${line}`, false)).toEqual([card])
  for (const delta of [{ path: 'file' }, { exposure: null }, { masks: [] }, { saturation: 101 }]) {
    expect(parseCards(JSON.stringify({ ...card, delta }), false)).toEqual([])
  }
  expect(systemPrompt()).toContain('CritiqueCard')
  expect(systemPrompt()).toContain('photo-editor skill')
  expect(new TextEncoder().encode(systemPrompt()).length).toBeLessThan(32 * 1024) // MAX_SYSTEM_BYTES in assistant.rs
})

test('replyText turns the streamed reply into readable lines', () => {
  const card = JSON.stringify({ kind: 'CritiqueCard', title: 'Lift', note: 'Use soft light.' })
  expect(replyText(`${card}\nAlso try a crop.\n{"kind":"Adj`)).toBe('Lift — Use soft light.\nAlso try a crop.')
  expect(replyText(`${card}\n{"title":"Warm`)).toBe('Lift — Use soft light.\nWarm')
})
