import { expect, test } from 'vitest'
import { draftCard, parseCards, replyText } from './cards'

test('draftCard previews single-line, multi-line, and fenced JSON cards being streamed', () => {
  const done = JSON.stringify({ kind: 'CritiqueCard', title: 'Done', note: 'x' })
  expect(draftCard('')).toBeUndefined()
  expect(draftCard(`${done}\n`)).toBeUndefined()
  expect(draftCard('Sure! Here are')).toBeUndefined()
  expect(draftCard(`${done}\n{"kind":"AdjustmentSuggestion","title":"Open the sha`)).toEqual({ title: 'Open the sha', note: '' })
  expect(draftCard('{"title":"Lift \\"shadows\\"","note":"Keep\\nthe sky \\u00e9 bri')).toEqual({ title: 'Lift "shadows"', note: 'Keep the sky é bri' })
  expect(draftCard('{"title":"Cut mid escape\\')).toEqual({ title: 'Cut mid escape', note: '' })
  expect(draftCard('{"title":"Cut mid unicode\\u00')).toEqual({ title: 'Cut mid unicode', note: '' })
  expect(draftCard('```json\n{\n  "kind": "PresetCard",\n  "title": "Warm film')).toEqual({ title: 'Warm film', note: '' })
})

test('parseCards handles multi-line, fenced, and array JSON while clamping and stripping unknowns', () => {
  const card = { kind: 'CritiqueCard', title: 'Lift', note: 'Use soft light.', delta: { exposure: 0.2 } }
  const line = JSON.stringify(card)
  expect(parseCards(line, true)).toEqual([])
  expect(parseCards(`${line}\n${line.slice(0, 24)}`, true)).toEqual([card])
  expect(parseCards(`root = OpenUrl("https://example.invalid")\n${line}`, false)).toEqual([card])
  for (const delta of [{ path: 'file' }, { exposure: null }, { masks: [] }, { saturation: 101 }]) {
    expect(parseCards(JSON.stringify({ ...card, delta }), false)).toEqual([])
  }

  // Multi-line fenced JSON and arrays parse; strict schema still applies per item.
  const fenced = ['Here is a targeted edit:', '```json', '{', '  "kind": "AdjustmentSuggestion",',
    '  "title": "Recover sky",', '  "note": "Hold highlights back.",',
    '  "delta": { "exposure": -0.4 },', '  "tool": { "type": "mask", "target": "sky" }', '}', '```'].join('\n')
  expect(parseCards(fenced, false)).toEqual([{ kind: 'AdjustmentSuggestion', title: 'Recover sky',
    note: 'Hold highlights back.', delta: { exposure: -0.4 }, tool: { type: 'mask', target: 'sky' } }])
  const arr = JSON.stringify([card, { ...card, title: 'Bad', delta: { saturation: 101 } }, { ...card, title: 'Two' }])
  expect(parseCards(arr, false).map(c => c.title)).toEqual(['Lift', 'Two'])
  expect(parseCards('This is a backlit harbor scene at dusk.', false)).toEqual([])
})

test('replyText turns the streamed reply into readable lines', () => {
  const card = JSON.stringify({ kind: 'CritiqueCard', title: 'Lift', note: 'Use soft light.' })
  expect(replyText(`${card}\nAlso try a crop.\n{"kind":"Adj`)).toBe('Lift — Use soft light.\nAlso try a crop.')
  expect(replyText(`${card}\n{"title":"Warm`)).toBe('Lift — Use soft light.\nWarm')
})
