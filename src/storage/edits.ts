import { isTauri } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { exists } from '@tauri-apps/plugin-fs'
import { newRecipe } from '../engine/model/recipe'
import type { Photo } from '../photos'
import { entryFor, originalFor, saveEntry, type Entry } from './library'
import { readSidecar, saveSidecar } from './native'
import { parseSidecar, serializeSidecar, type Edits } from './sidecar'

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

export async function loadEdits(photo: Photo): Promise<Edits> {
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

export function writeSidecar(photo: Photo, edits: Edits) {
  if (!('path' in photo)) throw new Error('Open a local file before writing a sidecar.')
  return saveSidecar(photo.path, serializeSidecar(edits))
}

export function remember(photo: Photo, edits: Edits, thumb?: Promise<Blob | undefined>) {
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

async function store(photo: Photo, edits: Edits, thumb?: Blob) {
  const location = 'path' in photo ? { path: photo.path } : 'url' in photo ? { url: photo.url } : {}
  const entry: Entry = {
    ...location, id: photoKey(photo), name: photo.name, updated: Date.now(),
    recipe: edits.recipe, rating: edits.rating, label: edits.label, flag: edits.flag, thumb,
  }
  if ('file' in photo && isTauri() && !stored.has(photo.file)) {
    throw new Error('Export pasted images before closing.')
  }
  const original = 'file' in photo && !stored.has(photo.file) ? photo.file : undefined
  await saveEntry(entry, original)
  if (original) stored.add(original)
}
