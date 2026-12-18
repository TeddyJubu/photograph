import { expect, test } from 'vitest'
import { DEFAULT_PROVIDER, isCliProvider, isProvider, PROVIDERS, providers } from './providers'

test('Meta is offered with Muse Ember 1.1 as its default model', () => {
  expect(providers.meta).toEqual({ name: 'Meta', model: 'muse-ember-1.1' })
  expect(PROVIDERS).toContain('meta')
})

test('Claude Code and Codex CLIs are offered without an API key', () => {
  expect(isCliProvider('claude-code')).toBe(true)
  expect(isCliProvider('codex')).toBe(true)
  expect(providers['claude-code'].cli?.bin).toBe('claude')
  expect(providers.codex.cli?.bin).toBe('codex')
  for (const key of ['anthropic', 'openai', 'google', 'meta'] as const) {
    expect(isCliProvider(key)).toBe(false)
  }
})

test('only cloud and CLI providers are offered, Anthropic first by default', () => {
  expect(PROVIDERS).toEqual(['anthropic', 'openai', 'google', 'meta', 'claude-code', 'codex'])
  expect(DEFAULT_PROVIDER).toBe('anthropic')
  for (const local of ['ollama', 'studio', 'mlx', null, 'toString']) expect(isProvider(local)).toBe(false)
})
