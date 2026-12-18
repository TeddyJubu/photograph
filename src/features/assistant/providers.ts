// Cloud providers only for now. The desktop backend still accepts the local
// endpoints (ollama, studio, mlx); they are just not offered in the UI.
export type Provider = 'anthropic' | 'openai' | 'google' | 'meta'

export const providers: Record<Provider, { name: string; model: string }> = {
  anthropic: { name: 'Anthropic', model: 'claude-sonnet-5-5' },
  openai: { name: 'OpenAI', model: 'gpt-6-luna' },
  google: { name: 'Google Gemini', model: 'gemini-3.8-flash' },
  meta: { name: 'Meta', model: 'muse-ember-1.1' },
}

export const DEFAULT_PROVIDER: Provider = 'anthropic'
export const PROVIDERS = Object.keys(providers) as Provider[]

export function isProvider(value: string | null): value is Provider {
  return value !== null && Object.prototype.hasOwnProperty.call(providers, value)
}
