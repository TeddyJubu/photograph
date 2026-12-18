export type Provider = 'ollama' | 'studio' | 'mlx' | 'meta' | 'openai' | 'anthropic' | 'google'

// Local providers come first so the default selection stays on this Mac.
export const providers: Record<Provider, { name: string; model: string; local: boolean }> = {
  ollama: { name: 'Ollama', model: 'llama3.2-vision:11b', local: true },
  studio: { name: 'LM Studio', model: 'qwen2.5-vl-7b-instruct', local: true },
  mlx: { name: 'Apple MLX', model: 'mlx-community/Qwen2.5-VL-7B-Instruct-4bit', local: true },
  meta: { name: 'Meta', model: 'muse-ember-1.1', local: false },
  openai: { name: 'OpenAI', model: 'gpt-4o-mini', local: false },
  anthropic: { name: 'Anthropic', model: 'claude-sonnet-4-5', local: false },
  google: { name: 'Google Gemini', model: 'gemini-2.5-flash', local: false },
}

export const DEFAULT_PROVIDER: Provider = 'ollama'
export const LOCAL_PROVIDERS: readonly Provider[] = ['ollama', 'studio', 'mlx']
export const CLOUD_PROVIDERS: readonly Provider[] = ['meta', 'openai', 'anthropic', 'google']
export const LOCAL_ENDPOINTS: Partial<Record<Provider, string>> = {
  ollama: 'localhost:11434',
  studio: 'localhost:1234',
  mlx: 'localhost:8080',
}
