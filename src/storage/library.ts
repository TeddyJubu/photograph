import { trimHistory, type HistoryStep } from '../engine/model/history'
import type { Recipe } from '../engine/model/recipe'
import { sanitizeRecipe } from './sidecar'

/**
 * Local photo library.
 *
 * Browser fallback: IndexedDB `photograph-library` (stores `photos` + `blobs`),
 * same-origin non-destructive migration from `safelight-library` and
 * `lumens-library` (the old databases are left untouched), and localStorage
 * preference migration `safelight.*` / `lumens.*` -> `photograph.*`.
 *
 * Desktop records carry `path`; originals stay on disk and are never copied
 * into IndexedDB. Pathless records (browser imports and pasted desktop images)
 * may keep the original Blob in the `blobs` store. Legacy `fsrc` folder
 * references stay relative associations and never become desktop paths.
 * Every recipe and snapshot is run through `sanitizeRecipe` on write and on
 * read, and only known Entry fields are persisted.
 */

export type Snapshot = { name: string; P: Recipe }
export type { HistoryStep }
export type FolderSource = { root: string; path: string }

export type Entry = {
  id: string
  name: string
  path?: string
  url?: string
  thumb?: Blob
  updated: number
  recipe: Recipe
  rating: number
  flag: number
  label: string
  vcOf?: string
  snaps?: Snapshot[]
  history?: HistoryStep[]
  historyCursor?: number
  fsrc?: FolderSource
  albums?: string[]
}

const DB_NAME = 'photograph-library'
const DB_VERSION = 1
// Older names, oldest first: later databases win ties on the same id.
const LEGACY_DBS = ['safelight-library', 'lumens-library'] as const
const PHOTOS = 'photos'
const BLOBS = 'blobs'
const LABELS = ['', 'red', 'amber', 'green', 'blue', 'purple']

// Known legacy preference keys only. API keys, secrets and unknown settings
// (e.g. `force`, `apiKey`, `token`, arbitrary keys) are never imported.
const PREFERENCE_KEYS = [
  'theme', 'sound', 'mode', 'libSort', 'libFilter', 'libSize', 'libSizeM',
  'cullAdvance', 'export2', 'presets', 'nudged', 'lastPhoto', 'steerHint',
  'ovMode', 'ltab', 'inviteOff', 'expSeq', 'drawer', 'clipGroups', 'claudeOpen',
  'brushSnap', 'syncGroups',
] as const

type RawRecord = Record<string, unknown>

// WebKit private data stores reject Blob values in IndexedDB transactions.
async function pack(blob?: Blob) {
  return blob && { bytes: await blob.arrayBuffer(), type: blob.type }
}

function unpack(raw: unknown): Blob | undefined {
  if (raw instanceof Blob) return raw
  if (raw instanceof ArrayBuffer) return new Blob([raw])
  if (!raw || typeof raw !== 'object') return
  const { bytes, type } = raw as RawRecord
  if (bytes instanceof ArrayBuffer && typeof type === 'string') return new Blob([bytes], { type })
}

const memPhotos = new Map<string, Entry>()
const memBlobs = new Map<string, Blob>()
let current: IDBDatabase | null = null
let ready: Promise<void> | null = null

function sanitize(raw: unknown): Recipe {
  const run = sanitizeRecipe as (value: unknown) => Recipe
  try {
    return run(raw)
  } catch {
    return run({})
  }
}

function clampInt(value: unknown, lo: number, hi: number): number {
  const n = Math.trunc(Number(value))
  if (!Number.isFinite(n)) return lo > 0 ? lo : 0
  return Math.min(hi, Math.max(lo, n))
}

function normalizeLabel(value: unknown): string {
  return typeof value === 'string' && LABELS.includes(value) ? value : ''
}

const MAX_SNAPSHOTS = 20
const MAX_ALBUMS = 20

// Legacy ids (photo ids, folder root ids, virtual-copy targets) are opaque
// keys, never filesystem paths. App-generated keys embed a location behind an
// opaque `path:` / `sample:` / `folder:` scheme (photoKey and linked-folder
// ids), so separators are legal there: dropping them would unlink virtual
// copies from their master. Bare separators stay rejected.
function cleanIdRef(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const id = String(value).trim()
  if (!id || id.length > 200 || id === '.' || id === '..') return undefined
  if (/[\0-\x1f\x7f]/.test(id)) return undefined
  if (/^(path|sample|folder):/.test(id)) return id
  if (/[\\/]/.test(id)) return undefined
  return id
}

// Legacy fsrc.path is relative to a linked folder handle. Reject absolute
// paths, drive paths and traversal so it can never be mistaken for a desktop
// original path.
function cleanRelativePath(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value || value.length > 1024) return undefined
  if (/[\0-\x1f\x7f]/.test(value)) return undefined
  if (value.startsWith('/') || value.startsWith('\\') || /^[A-Za-z]:/.test(value)) return undefined
  const parts = value.split(/[\\/]/)
  if (parts.some(part => !part || part === '.' || part === '..')) return undefined
  return value
}

function cleanFolderSource(value: unknown): FolderSource | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as RawRecord
  const root = cleanIdRef(raw.root)
  const path = cleanRelativePath(raw.path)
  return root && path ? { root, path } : undefined
}

function cleanSnapshots(value: unknown): Snapshot[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: Snapshot[] = []
  for (const item of value.slice(0, MAX_SNAPSHOTS)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const snap = item as RawRecord
    out.push({
      name: String(snap.name ?? 'Snapshot').slice(0, 40),
      P: sanitize(snap.P ?? snap.recipe),
    })
  }
  return out.length ? out : undefined
}

function cleanAlbums(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: string[] = []
  for (const item of value.slice(0, MAX_ALBUMS)) {
    const name = String(item ?? '').trim().slice(0, 80)
    if (name && !out.includes(name)) out.push(name)
  }
  return out.length ? out : undefined
}

export function cleanHistory(value: unknown): HistoryStep[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: HistoryStep[] = []
  for (const item of trimHistory(value)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const step = item as RawRecord
    const label = String(step.label ?? 'Edit').trim().slice(0, 80) || 'Edit'
    out.push({ label, P: sanitize(step.P ?? step.recipe) })
  }
  return out.length ? out : undefined
}

function withAssociations(out: Entry, raw: RawRecord): Entry {
  const vcOf = cleanIdRef(raw.vcOf)
  if (vcOf && vcOf !== out.id) out.vcOf = vcOf
  const fsrc = cleanFolderSource(raw.fsrc)
  if (fsrc) out.fsrc = fsrc
  const snaps = cleanSnapshots(raw.snaps)
  if (snaps) out.snaps = snaps
  const albums = cleanAlbums(raw.albums)
  if (albums) out.albums = albums
  const history = cleanHistory(raw.history)
  if (history) {
    out.history = history
    out.historyCursor = clampInt(raw.historyCursor ?? history.length - 1, 0, history.length - 1)
  }
  return out
}

function cleanEntry(input: Entry): Entry {
  const id = typeof input?.id === 'string' ? input.id.trim() : ''
  if (!id) throw new Error('Library entry id is required')
  const updated = Number(input.updated)
  const out: Entry = {
    id,
    name: String(input.name ?? 'Photo').slice(0, 200),
    updated: Number.isFinite(updated) ? updated : Date.now(),
    recipe: sanitize(input.recipe),
    rating: clampInt(input.rating, 0, 5),
    flag: clampInt(input.flag, -1, 1),
    label: normalizeLabel(input.label),
  }
  if (typeof input.path === 'string' && input.path) out.path = input.path
  if (typeof input.url === 'string' && input.url) out.url = input.url
  if (typeof Blob !== 'undefined' && input.thumb instanceof Blob) out.thumb = input.thumb
  return withAssociations(out, input as unknown as RawRecord)
}

function rowToEntry(raw: unknown): Entry | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as RawRecord
  const id = typeof r.id === 'string' || typeof r.id === 'number' ? String(r.id).trim() : ''
  if (!id) return null
  const updated = Number(r.updated)
  const out: Entry = {
    id,
    name: String(r.name ?? 'Photo').slice(0, 200),
    updated: Number.isFinite(updated) ? updated : 0,
    recipe: sanitize(r.recipe ?? r.P ?? {}),
    rating: clampInt(r.rating, 0, 5),
    flag: clampInt(r.flag, -1, 1),
    label: normalizeLabel(r.label),
  }
  if (typeof r.path === 'string' && r.path) out.path = r.path
  if (typeof r.url === 'string' && r.url) out.url = r.url
  out.thumb = unpack(r.thumb) ?? unpack(r.thumb0)
  return withAssociations(out, r)
}

function legacyToEntry(raw: unknown): Entry | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as RawRecord
  const id = typeof r.id === 'string' || typeof r.id === 'number' ? String(r.id).trim() : ''
  if (!id) return null
  const added = Number(r.updated ?? r.added)
  const out: Entry = {
    id,
    name: String(r.name ?? 'Photo').slice(0, 200),
    updated: Number.isFinite(added) ? added : 0,
    recipe: sanitize(r.recipe ?? r.P ?? {}),
    rating: clampInt(r.rating, 0, 5),
    flag: clampInt(r.flag, -1, 1),
    label: normalizeLabel(r.label),
  }
  // Legacy index.html records have no desktop path: browser originals live in
  // `blobs`, while folder photos carry only a relative `fsrc` association.
  // Do not promote arbitrary legacy path/url fields into filesystem paths.
  out.thumb = unpack(r.thumb) ?? unpack(r.thumb0)
  return withAssociations(out, r)
}

function openCurrent(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    let settled = false
    const finish = (db: IDBDatabase | null) => {
      if (settled) {
        db?.close()
        return
      }
      settled = true
      resolve(db)
    }
    let req: IDBOpenDBRequest
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION)
    } catch {
      finish(null)
      return
    }
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(PHOTOS)) db.createObjectStore(PHOTOS, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS)
    }
    req.onsuccess = () => finish(req.result)
    req.onerror = () => finish(null)
    req.onblocked = () => finish(null)
    setTimeout(() => finish(null), 8000)
  })
}

// Open a legacy database without creating it: an upgrade attempt is aborted.
function openLegacy(name: string): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    let settled = false
    const finish = (db: IDBDatabase | null) => {
      if (settled) {
        db?.close()
        return
      }
      settled = true
      resolve(db)
    }
    let req: IDBOpenDBRequest
    try {
      req = indexedDB.open(name)
    } catch {
      finish(null)
      return
    }
    req.onupgradeneeded = () => {
      try {
        req.transaction?.abort()
      } catch {
        /* ignore */
      }
      finish(null)
    }
    req.onsuccess = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(PHOTOS)) finish(null)
      else finish(db)
    }
    req.onerror = () => finish(null)
    req.onblocked = () => finish(null)
  })
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// Migrate metadata once per id. Keep references to old originals instead of
// loading an entire RAW library into memory or duplicating it on disk.
async function migrateLegacy(db: IDBDatabase) {
  const existing = new Set(await read(db.transaction(PHOTOS).objectStore(PHOTOS).getAllKeys()))
  const staged = new Map<string, { entry: Entry; origin: string; key: string }>()
  for (const origin of LEGACY_DBS) {
    const legacy = await openLegacy(origin)
    if (!legacy) continue
    try {
      if (!legacy.objectStoreNames.contains(PHOTOS)) continue
      const rows: RawRecord[] = await read(legacy.transaction(PHOTOS).objectStore(PHOTOS).getAll())
      for (const row of rows) {
        if (existing.has(String(row.id))) continue
        const entry = legacyToEntry(row)
        if (!entry || entry.updated < (staged.get(entry.id)?.entry.updated ?? -Infinity)) continue
        const blob = typeof row.blob === 'string' && row.blob ? row.blob
          : typeof row.blob === 'number' && Number.isFinite(row.blob) ? String(row.blob) : entry.id
        staged.set(entry.id, { entry, origin, key: blob })
      }
    } finally { legacy.close() }
  }
  for (const { entry, origin, key } of staged.values()) {
    const thumb = await pack(entry.thumb)
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([PHOTOS, BLOBS], 'readwrite')
      const photos = tx.objectStore(PHOTOS), blobs = tx.objectStore(BLOBS)
      const check = photos.getKey(entry.id)
      check.onsuccess = () => {
        if (check.result !== undefined) return
        photos.add({ ...entry, thumb })
        if (entry.path) return
        const prior = blobs.getKey(entry.id)
        prior.onsuccess = () => {
          if (prior.result === undefined) blobs.add({ origin, key }, entry.id)
        }
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  }
}

function ensure(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      migratePreferences()
      const db = await openCurrent()
      if (db) {
        try {
          await migrateLegacy(db)
        } catch {
          /* migration is best-effort; the current library still opens */
        }
      }
      current = db
    })()
  }
  return ready
}

function byUpdatedDesc(a: Entry, b: Entry): number {
  return b.updated - a.updated
}

export async function entryFor(id: string) {
  await ensure()
  if (!current) return memPhotos.get(id)
  return rowToEntry(await read(current.transaction(PHOTOS).objectStore(PHOTOS).get(id)))
}

/** Lists every library entry, newest update first. */
export async function listEntries(): Promise<Entry[]> {
  await ensure()
  const db = current
  if (!db) return [...memPhotos.values()].map(entry => ({ ...entry })).sort(byUpdatedDesc)
  const rows = await new Promise<unknown[]>(resolve => {
    let out: unknown[] = []
    try {
      const tx = db.transaction(PHOTOS, 'readonly')
      const rq = tx.objectStore(PHOTOS).getAll()
      rq.onsuccess = () => {
        if (Array.isArray(rq.result)) out = rq.result as unknown[]
      }
      tx.oncomplete = () => resolve(out)
      tx.onerror = tx.onabort = () => resolve(out)
    } catch {
      resolve(out)
    }
  })
  const entries: Entry[] = []
  for (const row of rows) {
    const entry = rowToEntry(row)
    if (entry) entries.push(entry)
  }
  return entries.sort(byUpdatedDesc)
}

/**
 * Saves (or replaces) one entry. Recipes and snapshots are sanitized and only
 * known fields are stored. `original` is kept in the `blobs` store only when
 * the entry has no desktop `path`; path records never store originals and any
 * collision with an existing pathless original is rejected, not deleted.
 */
export async function saveEntry(entry: Entry, original?: Blob): Promise<void> {
  const clean = cleanEntry(entry)
  await ensure()
  const keepOriginal = !clean.path && typeof Blob !== 'undefined' && original instanceof Blob
  const db = current
  const collision = 'This ID already belongs to an imported original.'
  if (!db) {
    if (clean.path && memBlobs.has(clean.id)) throw new Error(collision)
    memPhotos.set(clean.id, clean)
    if (keepOriginal) memBlobs.set(clean.id, original as Blob)
    return
  }
  const thumb = await pack(clean.thumb)
  const bytes = keepOriginal ? await pack(original) : undefined
  await new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction
    try {
      tx = db.transaction([PHOTOS, BLOBS], 'readwrite')
    } catch (error) {
      reject(error)
      return
    }
    const photos = tx.objectStore(PHOTOS), blobs = tx.objectStore(BLOBS)
    if (clean.path) {
      const check = blobs.getKey(clean.id)
      check.onsuccess = () => {
        if (check.result !== undefined) {
          reject(new Error(collision))
          tx.abort()
        } else photos.put({ ...clean, thumb })
      }
    } else {
      photos.put({ ...clean, thumb })
      if (bytes) blobs.put(bytes, clean.id)
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error || new Error('Library write aborted'))
  })
}

/**
 * Deletes one library entry. A master's original blob is kept while any
 * virtual copy still references it through `vcOf`.
 */
export async function deleteEntry(id: string): Promise<void> {
  await ensure()
  const db = current
  if (!db) {
    memPhotos.delete(id)
    const referenced = [...memPhotos.values()].some(entry => entry.vcOf === id)
    if (!referenced) memBlobs.delete(id)
    return
  }
  await new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction
    try {
      tx = db.transaction([PHOTOS, BLOBS], 'readwrite')
    } catch (error) {
      reject(error)
      return
    }
    const photos = tx.objectStore(PHOTOS), blobs = tx.objectStore(BLOBS)
    photos.delete(id)
    const all = photos.getAll()
    all.onsuccess = () => {
      const rows = Array.isArray(all.result) ? all.result as unknown[] : []
      const referenced = rows.some(row =>
        !!row && typeof row === 'object' && (row as RawRecord).vcOf === id,
      )
      if (!referenced) blobs.delete(id)
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error || new Error('Library delete aborted'))
  })
}

/** Lists a master and all of its virtual copies: master first, then oldest copy first. */
export async function listVersions(masterId: string): Promise<Entry[]> {
  const entries = (await listEntries()).filter(entry => entry.id === masterId || entry.vcOf === masterId)
  return entries.sort((a, b) => {
    if (a.id === masterId) return b.id === masterId ? 0 : -1
    if (b.id === masterId) return 1
    return a.updated - b.updated
  })
}

/** True when this exact id owns an original blob (without following `vcOf`). */
export async function hasStoredOriginal(id: string): Promise<boolean> {
  await ensure()
  if (!current) return memBlobs.has(id)
  const stored = await read(current.transaction(BLOBS).objectStore(BLOBS).get(id))
  return stored !== undefined
}

function legacyLink(raw: unknown): { origin: (typeof LEGACY_DBS)[number]; key: string } | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  if (typeof Blob !== 'undefined' && raw instanceof Blob) return undefined
  if (raw instanceof ArrayBuffer) return undefined
  const record = raw as RawRecord
  if (typeof record.origin !== 'string' || !(LEGACY_DBS as readonly string[]).includes(record.origin)) return undefined
  if (typeof record.key !== 'string' || !record.key) return undefined
  return { origin: record.origin as (typeof LEGACY_DBS)[number], key: record.key }
}

async function originalFromLegacy(origin: (typeof LEGACY_DBS)[number], key: string): Promise<Blob | undefined> {
  const legacy = await openLegacy(origin)
  if (!legacy) return undefined
  try {
    if (!legacy.objectStoreNames.contains(BLOBS)) return undefined
    return unpack(await read(legacy.transaction(BLOBS).objectStore(BLOBS).get(key)))
  } finally { legacy.close() }
}

async function resolveOriginal(key: string, seen: Set<string>): Promise<Blob | undefined> {
  if (!key || seen.has(key) || seen.size > 20) return undefined
  seen.add(key)
  const db = current
  if (!db) {
    const entry = memPhotos.get(key)
    if (entry?.path) return undefined
    const blob = memBlobs.get(key)
    if (blob) return blob
    return entry?.vcOf ? resolveOriginal(entry.vcOf, seen) : undefined
  }
  const raw = await read(db.transaction(PHOTOS).objectStore(PHOTOS).get(key))
  const row = raw && typeof raw === 'object' ? raw as RawRecord : undefined
  if (typeof row?.path === 'string' && row.path) return undefined
  const stored = await read(db.transaction(BLOBS).objectStore(BLOBS).get(key))
  const link = legacyLink(stored)
  const blob = link ? await originalFromLegacy(link.origin, link.key) : unpack(stored)
  if (blob) return blob
  const vcOf = cleanIdRef(row?.vcOf)
  return vcOf ? resolveOriginal(vcOf, seen) : undefined
}

/**
 * Returns the stored original Blob for a pathless record, if one exists.
 * Legacy virtual copies fall back to their source photo's original.
 */
export async function originalFor(id: string): Promise<Blob | undefined> {
  await ensure()
  return resolveOriginal(String(id), new Set())
}

/**
 * Copies known preference keys from `safelight.*` / `lumens.*` to
 * `photograph.*` without overwriting current values or deleting legacy keys.
 * Only allow-listed preferences are copied; secrets and unknown keys are not.
 */
export function migratePreferences(): void {
  try {
    const ls = globalThis.localStorage
    if (!ls) return
    for (const key of PREFERENCE_KEYS) {
      const dst = 'photograph.' + key
      if (ls.getItem(dst) != null) continue
      const src = ls.getItem('lumens.' + key) ?? ls.getItem('safelight.' + key)
      if (src == null) continue
      if (key === 'theme') {
        // Legacy stored JSON (`"dark"`); current Appearance reads raw `dark`.
        let value = src
        try {
          const parsed = JSON.parse(src)
          if (typeof parsed === 'string') value = parsed
        } catch {
          /* already raw */
        }
        if (value === 'light' || value === 'dark') ls.setItem(dst, value)
      } else {
        ls.setItem(dst, src)
      }
    }
  } catch {
    /* storage unavailable or full: preferences simply stay unmigrated */
  }
}
