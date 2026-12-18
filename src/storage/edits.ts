import { isTauri } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { exists } from '@tauri-apps/plugin-fs'
import { recipesEqual } from '../engine/model/equal'
import { newRecipe } from '../engine/model/recipe'
import { cloneRecipe } from '../engine/replay'
import type { Photo } from '../photos'
import {
  deleteEntry,
  entryFor,
  hasStoredOriginal,
  listVersions,
  originalFor,
  saveEntry,
  type Entry,
  type HistoryStep,
  type Snapshot,
} from './library'
import { readSidecar, saveSidecar } from './native'
import { parseSidecar, serializeSidecar, tryParseSidecar, type Edits } from './sidecar'

const writes = new Map<string, Promise<void>>()
const stored = new WeakSet<File>()

export async function reopen(entry: Entry): Promise<Photo> {
  const { id, name, path, url } = entry
  if (path) {
    if (isTauri() && !await exists(path).catch(() => false)) {
      const granted = await open({ title: `Reopen ${name}`, defaultPath: path, multiple: false })
      if (granted !== path) throw new Error('Choose the original photo to reconnect these edits.')
    }
    return { id, name, path }
  }
  if (url && /^\/samples\/[\w-]+\.webp$/.test(url)) return { id, name, url }
  const original = await originalFor(id)
  if (!original) throw new Error('Open the original photo to reconnect these edits.')
  const file = new File([original], name, { type: original.type })
  stored.add(file)
  return { id, name, file }
}

export function photoKey(photo: Photo) {
  if (photo.id) return photo.id
  if ('path' in photo) return `path:${photo.path}`
  if ('url' in photo) return `sample:${photo.url}`
  // Files from a browser picker have no stable path. Never bind edits by basename.
  return photo.id = crypto.randomUUID()
}

export type LocalEdits = Edits & {
  snaps?: Snapshot[]
  history?: HistoryStep[]
  historyCursor?: number
  vcOf?: string
}

export async function loadEdits(photo: Photo): Promise<LocalEdits> {
  const id = photoKey(photo)
  await writes.get(id)
  const cached = await entryFor(id)
  if (cached) return cached
  if ('path' in photo) {
    const text = await readSidecar(photo.path)
    if (text) return parseSidecar(text)
  }
  return { recipe: newRecipe(), rating: 0, flag: 0, label: '' }
}

export async function sidecarRecipe(photo: Photo) {
  if (!('path' in photo)) throw new Error('Open a local file before loading a sidecar.')
  const text = await readSidecar(photo.path)
  if (!text) throw new Error('No sidecar found beside this photo.')
  const edits = tryParseSidecar(text)
  if (!edits) throw new Error('Cannot read this sidecar. Your edits are unchanged.')
  return edits.recipe
}

export function writeSidecar(photo: Photo, edits: Edits) {
  if (!('path' in photo)) throw new Error('Open a local file before writing a sidecar.')
  return saveSidecar(photo.path, serializeSidecar(edits))
}

function emitStored() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('photograph:stored'))
}

export function remember(photo: Photo, edits: LocalEdits, thumb?: Promise<Blob | undefined>) {
  const id = photoKey(photo)
  const previous = writes.get(id)
  const write = (async () => {
    await previous?.catch(() => undefined)
    await store(photo, edits, await thumb)
    emitStored()
  })().finally(() => { if (writes.get(id) === write) writes.delete(id) })
  writes.set(id, write)
  return write
}

function locationOf(photo: Photo): Pick<Entry, 'path' | 'url'> {
  return 'path' in photo ? { path: photo.path } : 'url' in photo ? { url: photo.url } : {}
}

function copyPhotoFor(entry: Entry, source: Photo): Photo {
  if ('path' in source) return { id: entry.id, name: entry.name, path: source.path }
  if ('url' in source) return { id: entry.id, name: entry.name, url: source.url }
  return { id: entry.id, name: entry.name, file: source.file }
}

async function store(photo: Photo, edits: LocalEdits, thumb?: Blob) {
  const id = photoKey(photo)
  const existing = await entryFor(id)
  const entry: Entry = {
    ...locationOf(photo), id, name: photo.name, updated: Date.now(),
    recipe: edits.recipe, rating: edits.rating, label: edits.label, flag: edits.flag,
    thumb: thumb ?? existing?.thumb,
    snaps: edits.snaps ?? existing?.snaps,
    history: edits.history ?? existing?.history,
    historyCursor: edits.history ? edits.historyCursor : existing?.historyCursor,
  }
  // Editing a migrated legacy entry must not discard its association info.
  if (existing) {
    if (existing.fsrc) entry.fsrc = existing.fsrc
    if (existing.albums) entry.albums = existing.albums
  }
  const vcOf = edits.vcOf ?? existing?.vcOf
  if (vcOf) entry.vcOf = vcOf
  // Pathless files (including pasted desktop images) keep their original in
  // IndexedDB; path-backed photos are saved without a blob by saveEntry.
  // Virtual copies resolve their original through vcOf, so they must not
  // duplicate the master's bytes. A legacy entry that already owns its own
  // blob may still replace it.
  const ownOriginal = entry.vcOf ? await hasStoredOriginal(id) : false
  const original = 'file' in photo && !stored.has(photo.file) && (!entry.vcOf || ownOriginal)
    ? photo.file
    : undefined
  await saveEntry(entry, original)
  if (original) stored.add(original)
}

export async function versionsFor(photo: Photo): Promise<{
  masterId: string
  currentId: string
  versions: Entry[]
}> {
  const currentId = photoKey(photo)
  const existing = await entryFor(currentId)
  const masterId = existing?.vcOf ?? currentId
  const versions = await listVersions(masterId)
  return { masterId, currentId, versions }
}

export async function createVirtualCopy(
  photo: Photo,
  edits: LocalEdits,
  thumb?: Blob,
  customName?: string,
): Promise<{ photo: Photo; entry: Entry }> {
  const currentId = photoKey(photo)
  let existing = await entryFor(currentId)
  if (!existing) {
    await remember(photo, edits, Promise.resolve(thumb))
    existing = await entryFor(currentId)
  }
  const masterId = existing?.vcOf ?? currentId
  const versions = await listVersions(masterId)
  const copyNum = versions.filter(v => v.vcOf === masterId).length + 1
  const masterName = existing?.name ?? photo.name
  const baseName = masterName.replace(/ · Copy \d+$/, '').trim() || photo.name
  const defaultName = `${baseName} · Copy ${copyNum}`
  const neutral = recipesEqual(edits.recipe, newRecipe())
  const history: HistoryStep[] = neutral
    ? [{ label: 'Original', P: newRecipe() }]
    : [
      { label: 'Original', P: newRecipe() },
      { label: 'Virtual copy', P: cloneRecipe(edits.recipe) },
    ]
  const copyEntry: Entry = {
    ...locationOf(photo),
    id: 'vc:' + crypto.randomUUID(),
    name: (customName?.trim() || defaultName).slice(0, 200),
    vcOf: masterId,
    updated: Date.now(),
    recipe: cloneRecipe(edits.recipe),
    rating: edits.rating,
    flag: edits.flag,
    label: edits.label,
    thumb: thumb ?? existing?.thumb,
    history,
    historyCursor: history.length - 1,
  }
  await saveEntry(copyEntry)
  emitStored()
  return { photo: copyPhotoFor(copyEntry, photo), entry: copyEntry }
}

export async function deleteVirtualCopy(id: string): Promise<void> {
  const entry = await entryFor(id)
  if (!entry?.vcOf) throw new Error('Only virtual copies can be deleted here.')
  await writes.get(id)?.catch(() => undefined)
  await deleteEntry(id)
  emitStored()
}
