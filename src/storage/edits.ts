import { isTauri } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { exists } from '@tauri-apps/plugin-fs'
import { newRecipe } from '../engine/model/recipe'
import type { Photo } from '../photos'
import { entryFor, originalFor, saveEntry, type Entry, type Snapshot } from './library'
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

export type LocalEdits = Edits & { snaps?: Snapshot[] }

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

export function remember(photo: Photo, edits: LocalEdits, thumb?: Promise<Blob | undefined>) {
  const id = photoKey(photo)
  const previous = writes.get(id)
  const write = (async () => {
    await previous?.catch(() => undefined)
    await store(photo, edits, await thumb)
    window.dispatchEvent(new Event('photograph:stored'))
  })().finally(() => { if (writes.get(id) === write) writes.delete(id) })
  writes.set(id, write)
  return write
}

async function store(photo: Photo, edits: LocalEdits, thumb?: Blob) {
  const id = photoKey(photo)
  const existing = await entryFor(id)
  const location = 'path' in photo ? { path: photo.path } : 'url' in photo ? { url: photo.url } : {}
  const entry: Entry = {
    ...location, id, name: photo.name, updated: Date.now(),
    recipe: edits.recipe, rating: edits.rating, label: edits.label, flag: edits.flag,
    thumb: thumb ?? existing?.thumb,
    snaps: edits.snaps ?? existing?.snaps,
  }
  // Editing a migrated legacy entry must not discard its association info.
  if (existing) {
    if (existing.fsrc) entry.fsrc = existing.fsrc
    if (existing.vcOf) entry.vcOf = existing.vcOf
    if (existing.albums) entry.albums = existing.albums
  }
  // Pathless files (including pasted desktop images) keep their original in
  // IndexedDB; path-backed photos are saved without a blob by saveEntry.
  const original = 'file' in photo && !stored.has(photo.file) ? photo.file : undefined
  await saveEntry(entry, original)
  if (original) stored.add(original)
}
