import { expect, test } from 'vitest'
import { parseCards, systemPrompt } from './cards'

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
