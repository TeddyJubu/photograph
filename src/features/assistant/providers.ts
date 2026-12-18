// Cloud providers use an API key; CLI providers run Claude Code or Codex on
// this Mac with the account signed in there. The desktop backend still accepts
// the local endpoints (ollama, studio, mlx); they are just not offered in the UI.
export type Provider = 'anthropic' | 'openai' | 'google' | 'meta' | 'claude-code' | 'codex'

type ProviderInfo = { name: string; model: string; cli?: { bin: string; vendor: string } }

export const providers: Record<Provider, ProviderInfo> = {
  anthropic: { name: 'Anthropic', model: 'claude-sonnet-5-5' },
  openai: { name: 'OpenAI', model: 'gpt-6-luna' },
  google: { name: 'Google Gemini', model: 'gemini-3.8-flash' },
  meta: { name: 'Meta', model: 'muse-ember-1.1' },
  'claude-code': { name: 'Claude Code CLI', model: 'sonnet', cli: { bin: 'claude', vendor: 'Anthropic' } },
  // "default" leaves the model to Codex's own configuration.
  codex: { name: 'Codex CLI', model: 'default', cli: { bin: 'codex', vendor: 'OpenAI' } },
}

export const DEFAULT_PROVIDER: Provider = 'anthropic'
export const PROVIDERS = Object.keys(providers) as Provider[]

export function isProvider(value: string | null): value is Provider {
  return value !== null && Object.prototype.hasOwnProperty.call(providers, value)
}

export function isCliProvider(provider: Provider): boolean {
  return !!providers[provider].cli
}
