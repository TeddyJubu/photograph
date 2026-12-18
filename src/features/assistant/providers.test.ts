import { expect, test } from 'vitest'
import { CLOUD_PROVIDERS, LOCAL_PROVIDERS, providers } from './providers'

test('Meta is a cloud provider with Muse Ember 1.1 as its default model', () => {
  expect(providers.meta).toEqual({ name: 'Meta', model: 'muse-ember-1.1', local: false })
  expect(CLOUD_PROVIDERS).toContain('meta')
  expect(LOCAL_PROVIDERS).not.toContain('meta')
  expect(CLOUD_PROVIDERS.every(id => !providers[id].local)).toBe(true)
  expect(LOCAL_PROVIDERS.every(id => providers[id].local)).toBe(true)
})
