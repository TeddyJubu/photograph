import { invoke, isTauri } from '@tauri-apps/api/core'
import { Input } from '@ui-sdk/react/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Check, ChevronDown, Cloud, Terminal } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '../../ui'
import { SNAPSHOT_MAX_EDGE } from './context'
import { DEFAULT_PROVIDER, isProvider, PROVIDERS, providers, type Provider } from './providers'
import './provider.css'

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

export function ProviderSettings({
  provider,
  model,
  onChange,
  onKeyChange,
  disabled,
}: {
  provider: Provider
  model: string
  onChange: (provider: Provider, model: string) => void
  /** Reports whether the selected provider has a saved key, after each check, save or removal. */
  onKeyChange?: (saved: boolean) => void
  disabled: boolean
}) {
  const current: Provider = isProvider(provider) ? provider : DEFAULT_PROVIDER
  const info = providers[current]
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
  // CLI providers: where the command was found; null when missing, undefined while checking.
  const [cliPath, setCliPath] = useState<string | null>()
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
    if (!desktop) {
      setKeyState('unavailable')
      return
    }
    let cancelled = false
    if (info.cli) {
      setKeyState('idle')
      setCliPath(undefined)
      invoke<string | null>('cli_status', { provider: current }).then(
        path => {
          if (cancelled || statusToken.current !== token) return
          setCliPath(path ?? null)
          onKeyChange?.(!!path)
        },
        () => {
          if (!cancelled && statusToken.current === token) setCliPath(null)
        },
      )
      return () => {
        cancelled = true
      }
    }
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

  useEffect(() => {
    if (keyState === 'saved' || keyState === 'missing') onKeyChange?.(keyState === 'saved')
  }, [keyState])

  function chooseProvider(value: Provider | null) {
    if (!isProvider(value) || value === current) return
    onChange(value, providers[value].model)
  }

  async function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked || !desktop || busyRef.current) return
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
    if (locked || !desktop || busyRef.current) return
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

  const statusText = notice?.text ?? KEY_STATE_TEXT[keyState]
  const forgetDisabled = locked || !desktop || keyState === 'checking' || keyState === 'missing'

  return (
    <section className="provider-settings" aria-labelledby={titleId}>
      <header className="prov-head">
        <div className="prov-heading">
          <span className="prov-icon" aria-hidden="true">
            {info.cli ? <Terminal aria-hidden="true" /> : <Cloud aria-hidden="true" />}
          </span>
          <h3 id={titleId}>AI provider</h3>
        </div>
      </header>

      <div className="prov-field">
        <Select<Provider> value={current} disabled={locked} onValueChange={chooseProvider}>
          <SelectLabel className="prov-label">Provider</SelectLabel>
          <SelectTrigger className="prov-select-trigger">
            <SelectValue />
            <ChevronDown aria-hidden="true" />
          </SelectTrigger>
          <SelectContent className="prov-select-content" sideOffset={6} collisionPadding={8}>
            {PROVIDERS.map(key => (
              <SelectItem key={key} value={key} className="prov-select-item">
                <span className="prov-select-name">{providers[key].name}</span>
                <SelectItemIndicator>
                  <Check aria-hidden="true" />
                </SelectItemIndicator>
              </SelectItem>
            ))}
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

      {info.cli ? <>
        <div className="prov-privacy">
          <p>
            <strong>Runs on this Mac.</strong> Your original file never leaves it. Only downscaled
            previews (up to {SNAPSHOT_MAX_EDGE} px), your numeric adjustment values and statistics,
            the matching skill guide excerpts, your prompt and earlier messages in this chat are
            passed to the <code>{info.cli.bin}</code> command, which sends them to {info.cli.vendor}
            with the account you signed in to there. A request can inspect the photo, consult the built-in
            photo-editing guide and compare a rendered suggestion — up to four calls per edit, six
            when comparing alternatives — which may count against your plan. No API key is stored,
            and it runs with no tools in an empty folder. Use the model <code>default</code> for the
            CLI's own choice. Nothing is applied until you Apply.
          </p>
        </div>
        <p className="prov-status" role="status" aria-live="polite" aria-atomic="true"
          data-tone={desktop && cliPath === null ? 'error' : 'info'}>
          {!desktop ? 'CLI providers need the desktop app.'
            : cliPath === undefined ? `Looking for ${info.name}…`
            : cliPath ? `Found at ${cliPath}.`
            : `Not found. Install ${info.name}, then run ${info.cli.bin} once in Terminal to sign in.`}
        </p>
      </> : <>
      <div className="prov-privacy">
        <p>
          <strong>External provider.</strong> Your original file never leaves this device. Only
          downscaled previews (up to {SNAPSHOT_MAX_EDGE} px), your numeric adjustment values and
          statistics, the matching skill guide excerpts, your prompt and earlier messages in this
          chat are sent directly to {info.name} when you ask. A request can inspect the photo, consult the
          built-in photo-editing guide and compare a rendered suggestion — up to four calls per
          edit, six when comparing alternatives — which your provider may charge for. Nothing is
          applied until you Apply.{' '}
          {desktop
            ? 'Your API key is stored in the macOS Keychain, never in this app.'
            : 'API key storage is available in the desktop app.'}
        </p>
      </div>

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
      </>}
    </section>
  )
}
