// Non-destructive workflow panel: persistent edit history, virtual copies,
// selective copy & paste of settings, and snapshots.
import { Input } from '@ui-sdk/react/input'
import { RotateCcw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { Recipe } from '../../engine/model/recipe'
import { cloneRecipe } from '../../engine/replay'
import { Button, Chip, IconButton, Note, SectionTitle } from '../../ui'
import type { HistoryState, SnapshotState, VersionControls } from './contract'
import {
  cloneRecipeDeep, detectEditedGroups, getCopiedSettings, pasteSettings, setCopiedSettings,
  SETTINGS_GROUPS, type CopiedSettings, type SettingsGroup,
} from './settings-clipboard'
import './history.css'

function defaultCopyGroups(recipe: Recipe): SettingsGroup[] {
  const edited = detectEditedGroups(recipe)
  return edited.length ? edited : SETTINGS_GROUPS.map(group => group.id)
}

export type HistoryPanelProps = {
  recipe: Recipe
  photoName: string
  emit: (next: Recipe, label: string, preview?: boolean) => void
  notify: (message: string) => void
  history: HistoryState
  snapshots: SnapshotState
  versions: VersionControls
}

export function HistoryPanel({
  recipe, photoName, emit, notify, history, snapshots, versions,
}: HistoryPanelProps) {
  const { steps, cursor, onJump } = history
  const { snaps, setSnaps } = snapshots
  const [snapName, setSnapName] = useState('')
  const [copyGroups, setCopyGroups] = useState<SettingsGroup[]>(() => defaultCopyGroups(recipe))
  const [copied, setCopied] = useState<CopiedSettings | null>(() => getCopiedSettings())

  function takeSnapshot() {
    if (snaps.length >= 20) return notify('Delete a snapshot before adding another. Each photo can have 20.')
    const name = snapName.trim() || `Snapshot ${snaps.length + 1}`
    setSnaps([...snaps, { name, P: cloneRecipe(recipe) }])
    setSnapName('')
    notify(`Snapshot taken: ${name}`)
  }

  function restoreSnapshot(snap: { name: string; P: Recipe }) {
    emit(cloneRecipe(snap.P), `Snapshot: ${snap.name}`)
    notify(`Restored snapshot: ${snap.name}`)
  }

  function deleteSnapshot(i: number) {
    const name = snaps[i]?.name
    setSnaps(snaps.filter((_, k) => k !== i))
    if (name) notify(`Snapshot deleted: ${name}`)
  }

  function copySettings() {
    const groups = copyGroups.length ? copyGroups : SETTINGS_GROUPS.map(group => group.id)
    const entry: CopiedSettings = {
      sourceName: photoName || 'this photo',
      recipe: cloneRecipeDeep(recipe),
      groups,
      copiedAt: Date.now(),
    }
    setCopiedSettings(entry)
    setCopied(entry)
    notify(`Copied ${groups.length} setting group${groups.length === 1 ? '' : 's'}`)
  }

  function pasteCopiedSettings() {
    const entry = copied ?? getCopiedSettings()
    if (!entry) return
    emit(pasteSettings(recipe, entry.recipe, entry.groups), 'Paste settings')
    notify(`Pasted settings from ${entry.sourceName}`)
  }

  return (
    <div className="pro-section pro-stack">
      <div className="pro-section">
        <SectionTitle aside={<span className="ui-count">{steps.length} {steps.length === 1 ? 'step' : 'steps'}</span>}>History</SectionTitle>
        <div className="pro-list pro-scroll" role="list" aria-label="Edit history">
          {steps.map((step, i) => ({ step, i })).reverse().map(({ step, i }) => (
            <div key={i} role="listitem">
              <button type="button" className="pro-list-row"
                data-current={i === cursor || undefined}
                aria-current={i === cursor ? 'step' : undefined}
                data-undone={i > cursor || undefined}
                disabled={i === cursor}
                onClick={() => { if (i !== cursor) onJump(i) }}>
                <span className="pro-list-nm">{step.label}</span>
                <span className="pro-list-idx">{i}</span>
              </button>
            </div>
          ))}
        </div>
        <Note>Pick any step to jump back to it. Steps after the current one stay available, so looking back never loses your redo. Undo and Redo live in the top bar.</Note>
      </div>

      <div className="pro-section">
        <SectionTitle aside={
          <span className="pro-title-aside">
            <span className="ui-count">{versions.items.length}</span>
            <Button size="sm" variant="ghost" onClick={() => void versions.onCreate()}>+ Virtual copy</Button>
          </span>
        }>Virtual copies</SectionTitle>
        <Note>Independent non-destructive edits sharing one original file.</Note>
        {versions.items.length > 0 && (
          <div className="pro-list pro-scroll" role="list" aria-label="Virtual copies">
            {versions.items.map(entry => (
              <div key={entry.id} className="pro-row" role="listitem" data-active={entry.id === versions.currentId || undefined}>
                <button type="button" className="pro-row-main" onClick={() => void versions.onSwitch(entry)}
                  title={`Open ${entry.name}`} aria-pressed={entry.id === versions.currentId}>
                  <span className={entry.vcOf ? 'pro-version-badge copy' : 'pro-version-badge'}>
                    {entry.vcOf ? 'Copy' : 'Original'}
                  </span>
                  <span className="pro-row-name">{entry.name}</span>
                </button>
                {entry.vcOf && (
                  <IconButton aria-label={`Delete virtual copy ${entry.name}`} title="Delete virtual copy"
                    onClick={() => void versions.onDelete(entry.id)}>
                    <Trash2 aria-hidden="true" />
                  </IconButton>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="pro-section">
        <SectionTitle>Copy & paste settings</SectionTitle>
        <div className="pro-copy-grid" role="group" aria-label="Setting groups to copy">
          {SETTINGS_GROUPS.map(group => {
            const on = copyGroups.includes(group.id)
            return (
              <Chip key={group.id} pressed={on}
                onPressedChange={() => setCopyGroups(groups => (on ? groups.filter(id => id !== group.id) : [...groups, group.id]))}>
                {group.label}
              </Chip>
            )
          })}
        </div>
        <div className="pro-copy-actions">
          <Button size="sm" onClick={copySettings}>Copy settings</Button>
          <Button size="sm" variant="primary" disabled={!copied} onClick={pasteCopiedSettings}>Paste settings</Button>
        </div>
        {copied && (
          <Note>Holding {copied.groups.length} group{copied.groups.length === 1 ? '' : 's'} from {copied.sourceName}.</Note>
        )}
      </div>

      <div className="pro-section">
        <SectionTitle aside={<span className="ui-count">{snaps.length}</span>}>Snapshots</SectionTitle>
        <div className="ui-field-row">
          <Input className="ui-input" value={snapName} onValueChange={v => setSnapName(v)}
            placeholder="Name this state" maxLength={40} aria-label="Snapshot name"
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); takeSnapshot() } }} />
          <Button variant="primary" onClick={takeSnapshot}>Take</Button>
        </div>
        {snaps.length === 0
          ? <Note>No snapshots of this photo yet. A snapshot keeps the whole edit, masks included, so you can compare versions.</Note>
          : (
            <div className="pro-list pro-scroll" role="list" aria-label="Snapshots">
              {snaps.map((snap, i) => (
                <div key={i} className="pro-row" role="listitem">
                  <button type="button" className="pro-row-main" onClick={() => restoreSnapshot(snap)} title="Restore this snapshot">
                    <span className="pro-row-ic"><RotateCcw aria-hidden="true" /></span>
                    <span className="pro-row-name">{snap.name}</span>
                  </button>
                  <IconButton aria-label={`Delete snapshot ${snap.name}`} title="Delete snapshot"
                    onClick={() => deleteSnapshot(i)}>
                    <Trash2 aria-hidden="true" />
                  </IconButton>
                </div>
              ))}
            </div>
          )}
      </div>
    </div>
  )
}
