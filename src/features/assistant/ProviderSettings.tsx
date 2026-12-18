import { invoke, isTauri } from '@tauri-apps/api/core'
import { Input } from '@ui-sdk/react/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectItemIndicator,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Check, ChevronDown, Cloud, HardDrive } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '../../ui'
import './provider.css'

export type Provider = 'ollama' | 'studio' | 'mlx' | 'openai' | 'anthropic' | 'google'

// Local providers come first so the default selection stays on this Mac.
export const providers: Record<Provider, { name: string; model: string; local: boolean }> = {
  ollama: { name: 'Ollama', model: 'llama3.2-vision:11b', local: true },
  studio: { name: 'LM Studio', model: 'qwen2.5-vl-7b-instruct', local: true },
  mlx: { name: 'Apple MLX', model: 'mlx-community/Qwen2.5-VL-7B-Instruct-4bit', local: true },
  openai: { name: 'OpenAI', model: 'gpt-4o-mini', local: false },
  anthropic: { name: 'Anthropic', model: 'claude-sonnet-4-5', local: false },
  google: { name: 'Google Gemini', model: 'gemini-2.5-flash', local: false },
}

const DEFAULT_PROVIDER: Provider = 'ollama'
const LOCAL_PROVIDERS: readonly Provider[] = ['ollama', 'studio', 'mlx']
const CLOUD_PROVIDERS: readonly Provider[] = ['openai', 'anthropic', 'google']
const LOCAL_ENDPOINTS: Partial<Record<Provider, string>> = {
  ollama: 'localhost:11434',
  studio: 'localhost:1234',
  mlx: 'localhost:8080',
}

type KeyState = 'idle' | 'checking' | 'saved' | 'missing' | 'unavailable' | 'error'
type Busy = 'save' | 'forget' | null
type Notice = { tone: 'ok' | 'error'; text: string }

const KEY_STATE_TEXT: Record<KeyState, string> = {
  idle: '',
  checking: 'Checking for a saved API key…',
  saved: 'API key saved in the macOS Keychain.',
  missing: 'No API key saved yet.',
  unavailable: 'API keys can only be saved in the desktop app.',
  error: 'Could not check for a saved API key.',
}

function isProvider(value: string | null): value is Provider {
  return value !== null && Object.prototype.hasOwnProperty.call(providers, value)
}

export function ProviderSettings({
  provider,
  model,
  onChange,
  disabled,
}: {
  provider: Provider
  model: string
  onChange: (provider: Provider, model: string) => void
  disabled: boolean
}) {
  const current: Provider = isProvider(provider) ? provider : DEFAULT_PROVIDER
  const info = providers[current]
  const local = info.local
  const endpoint = LOCAL_ENDPOINTS[current]
  const desktop = isTauri()
  const uid = useId()
  const titleId = `${uid}-title`
  const keyId = `${uid}-key`
  const modelId = `${uid}-model`
  const statusId = `${uid}-status`

  // The API key is never put in React state. The password field is uncontrolled
  // and cleared synchronously as soon as it is read for an explicit save.
  const keyRef = useRef<HTMLInputElement>(null)
  const activeRef = useRef(current)
  activeRef.current = current
  const busyRef = useRef<Busy>(null)
  const statusToken = useRef(0)
  const mountedRef = useRef(true)

  const [keyState, setKeyState] = useState<KeyState>('idle')
  const [busy, setBusy] = useState<Busy>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const locked = disabled || busy !== null

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (keyRef.current) keyRef.current.value = ''
    setNotice(null)
    const token = ++statusToken.current
    if (providers[current].local) {
      setKeyState('idle')
      return
    }
    if (!desktop) {
      setKeyState('unavailable')
      return
    }
    let cancelled = false
    setKeyState('checking')
    invoke<boolean>('key_status', { provider: current }).then(
      present => {
        if (!cancelled && statusToken.current === token) setKeyState(present ? 'saved' : 'missing')
      },
      () => {
        if (!cancelled && statusToken.current === token) setKeyState('error')
      },
    )
    return () => {
      cancelled = true
    }
  }, [current, desktop])

  function chooseProvider(value: Provider | null) {
    if (!isProvider(value) || value === current) return
    onChange(value, providers[value].model)
  }

  async function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked || local || !desktop || busyRef.current) return
    const input = keyRef.current
    const key = input?.value.trim() ?? ''
    if (input) input.value = ''
    if (!key) {
      setNotice({ tone: 'error', text: 'Enter an API key first.' })
      return
    }
    const target = current
    const wasChecking = keyState === 'checking'
    // Invalidate any in-flight key_status check so a late "missing" result
    // cannot overwrite the save result and disable Forget.
    statusToken.current++
    busyRef.current = 'save'
    setBusy('save')
    if (wasChecking) setKeyState('idle')
    setNotice(null)
    try {
      await invoke('store_key', { provider: target, key })
      if (mountedRef.current && activeRef.current === target) {
        setKeyState('saved')
        setNotice({ tone: 'ok', text: 'API key saved in the macOS Keychain.' })
      }
    } catch {
      if (mountedRef.current && activeRef.current === target) {
        if (wasChecking) setKeyState('error')
        setNotice({ tone: 'error', text: 'The API key could not be saved. Check the key and try again.' })
      }
    } finally {
      if (input) input.value = ''
      if (busyRef.current === 'save') busyRef.current = null
      if (mountedRef.current) setBusy(null)
    }
  }

  async function forgetKey() {
    if (locked || local || !desktop || busyRef.current) return
    const input = keyRef.current
    if (input) input.value = ''
    const target = current
    statusToken.current++
    busyRef.current = 'forget'
    setBusy('forget')
    setNotice(null)
    try {
      await invoke('remove_key', { provider: target })
      if (mountedRef.current && activeRef.current === target) {
        setKeyState('missing')
        setNotice({ tone: 'ok', text: 'API key removed from this Mac.' })
      }
    } catch {
      if (mountedRef.current && activeRef.current === target) {
        setNotice({ tone: 'error', text: 'The saved API key could not be removed. Try again.' })
      }
    } finally {
      if (input) input.value = ''
      if (busyRef.current === 'forget') busyRef.current = null
      if (mountedRef.current) setBusy(null)
    }
  }

  const statusText = local ? '' : notice?.text ?? KEY_STATE_TEXT[keyState]
  const forgetDisabled = locked || !desktop || keyState === 'checking' || keyState === 'missing'

  return (
    <section className="provider-settings" aria-labelledby={titleId}>
      <header className="prov-head">
        <div className="prov-heading">
          <span className="prov-icon" aria-hidden="true">
            {local ? <HardDrive aria-hidden="true" /> : <Cloud aria-hidden="true" />}
          </span>
          <h3 id={titleId}>AI provider</h3>
        </div>
        <span className="prov-badge" data-local={local || undefined}>
          {local ? 'Local' : 'Cloud'}
        </span>
      </header>

      <div className="prov-field">
        <Select<Provider> value={current} disabled={locked} onValueChange={chooseProvider}>
          <SelectLabel className="prov-label">Provider</SelectLabel>
          <SelectTrigger className="prov-select-trigger">
            <SelectValue />
            <ChevronDown aria-hidden="true" />
          </SelectTrigger>
          <SelectContent className="prov-select-content" sideOffset={6} collisionPadding={8}>
            <SelectGroup>
              <SelectGroupLabel>On this Mac</SelectGroupLabel>
              {LOCAL_PROVIDERS.map(key => (
                <SelectItem key={key} value={key} className="prov-select-item">
                  <span className="prov-select-name">{providers[key].name}</span>
                  <SelectItemIndicator>
                    <Check aria-hidden="true" />
                  </SelectItemIndicator>
                </SelectItem>
              ))}
            </SelectGroup>
            <SelectSeparator />
            <SelectGroup>
              <SelectGroupLabel>Cloud</SelectGroupLabel>
              {CLOUD_PROVIDERS.map(key => (
                <SelectItem key={key} value={key} className="prov-select-item">
                  <span className="prov-select-name">{providers[key].name}</span>
                  <SelectItemIndicator>
                    <Check aria-hidden="true" />
                  </SelectItemIndicator>
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      <div className="prov-field">
        <label className="prov-label" htmlFor={modelId}>
          Model
        </label>
        <div className="prov-model-row">
          <Input
            id={modelId}
            className="ui-input"
            value={model}
            disabled={locked}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            onValueChange={value => onChange(current, value)}
          />
          {model !== info.model && (
            <Button
              type="button"
              size="sm"
              className="prov-btn-small"
              disabled={locked}
              aria-label={`Use default model for ${info.name}`}
              onClick={() => onChange(current, info.model)}
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {local ? (
        <div className="prov-privacy">
          <p>
            <strong>Local model — stays on your Mac.</strong> No account or key needed; photos and
            prompts go only to <code>{endpoint}</code>.
          </p>
        </div>
      ) : (
        <div className="prov-privacy">
          <p>
            <strong>External provider.</strong> Only the downscaled preview and prompt are sent
            directly to {info.name} when you ask.{' '}
            {desktop
              ? 'Your API key is stored in the macOS Keychain, never in this app.'
              : 'API key storage is available in the desktop app.'}
          </p>
        </div>
      )}

      {!local && (
        <form key={current} className="prov-key" onSubmit={event => { void saveKey(event) }} noValidate>
          <div className="prov-field">
            <label className="prov-label" htmlFor={keyId}>
              API key
            </label>
            <Input
              id={keyId}
              ref={keyRef}
              className="ui-input"
              type="password"
              name="provider-api-key"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby={statusId}
              placeholder={keyState === 'saved' ? 'Enter a new key to replace' : `Paste ${info.name} API key`}
              disabled={locked || !desktop}
            />
          </div>
          <div className="prov-actions">
            <Button
              type="submit"
              variant="primary"
              className="prov-btn-primary"
              disabled={locked || !desktop}
            >
              {busy === 'save' ? 'Saving…' : 'Save key'}
            </Button>
            <Button
              type="button"
              className="prov-btn"
              disabled={forgetDisabled}
              aria-label={`Forget saved API key for ${info.name}`}
              onClick={() => { void forgetKey() }}
            >
              {busy === 'forget' ? 'Removing…' : 'Forget'}
            </Button>
          </div>
        </form>
      )}

      <p
        id={statusId}
        className="prov-status"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-tone={notice?.tone ?? 'info'}
      >
        {statusText}
      </p>
    </section>
  )
}
