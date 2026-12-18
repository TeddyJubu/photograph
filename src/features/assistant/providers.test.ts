import { expect, test } from 'vitest'
import { DEFAULT_PROVIDER, isProvider, PROVIDERS, providers } from './providers'

test('Meta is offered with Muse Ember 1.1 as its default model', () => {
  expect(providers.meta).toEqual({ name: 'Meta', model: 'muse-ember-1.1' })
  expect(PROVIDERS).toContain('meta')
})

test('only cloud providers are offered, Anthropic first by default', () => {
  expect(PROVIDERS).toEqual(['anthropic', 'openai', 'google', 'meta'])
  expect(DEFAULT_PROVIDER).toBe('anthropic')
  for (const local of ['ollama', 'studio', 'mlx', null, 'toString']) expect(isProvider(local)).toBe(false)
})
