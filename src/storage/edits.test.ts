import { beforeAll, expect, test, vi } from 'vitest'
import { newRecipe, type Recipe } from '../engine/model/recipe'
import { hasStoredOriginal, listEntries, listVersions, originalFor, saveEntry } from './library'
import {
  createVirtualCopy,
  deleteVirtualCopy,
  loadEdits,
  remember,
  reopen,
  sidecarRecipe,
  versionsFor,
} from './edits'

const mocks = vi.hoisted(() => ({
  readSidecar: vi.fn(async (_path: string): Promise<string | null> => null),
  saveSidecar: vi.fn(async (_path: string, _text: string): Promise<void> => undefined),
}))

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: vi.fn() }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: vi.fn(async () => true), readFile: vi.fn() }))
vi.mock('./native', () => ({
  readSidecar: mocks.readSidecar,
  saveSidecar: mocks.saveSidecar,
  pickFolder: vi.fn(async () => []),
}))

beforeAll(() => {
  vi.stubGlobal('window', { dispatchEvent: vi.fn() })
})

test('pathless desktop paste stores its original and can be reopened', async () => {
  const file = new File(['pasted-bytes'], 'pasted.png', { type: 'image/png' })
  const photo = { id: 'paste-desktop-1', name: 'pasted.png', file }
  const edits = { recipe: newRecipe(), rating: 4, flag: 1, label: 'green' }

  await remember(photo, edits, Promise.resolve(new Blob(['thumb'])))
  expect(await (await originalFor(photo.id))?.text()).toBe('pasted-bytes')

  const entry = (await listEntries()).find(item => item.id === photo.id)!
  const reopened = await reopen(entry)
  expect('file' in reopened).toBe(true)
  if ('file' in reopened) expect(await reopened.file.text()).toBe('pasted-bytes')

  // Later edits reuse the stored original without needing the File again.
  await remember(photo, { ...edits, rating: 2 }, Promise.resolve(undefined))
  expect(await (await originalFor(photo.id))?.text()).toBe('pasted-bytes')
  expect((await listEntries()).find(item => item.id === photo.id)?.rating).toBe(2)
})

test('editing a migrated legacy entry preserves safe association info', async () => {
  const id = 'legacy-edit-1'
  await saveEntry({
    id,
    name: 'Legacy',
    updated: 10,
    recipe: newRecipe(),
    rating: 1,
    flag: 0,
    label: '',
    vcOf: 'source-1',
    fsrc: { root: 'folder-1', path: 'nested/a.jpg' },
    albums: ['Trip'],
    snaps: [{ name: 'Snap', P: { look: 'pacific', evil: 'x' } as unknown as Recipe }],
  }, new Blob(['legacy-original']))

  const photo = { id, name: 'Legacy', file: new File(['updated-original'], 'Legacy.jpg', { type: 'image/jpeg' }) }
  await remember(photo, { recipe: { ...newRecipe(), exposure: 1 }, rating: 5, flag: 1, label: 'red' })

  const entry = (await listEntries()).find(item => item.id === id)!
  expect(entry.path).toBeUndefined()
  expect(entry.fsrc).toEqual({ root: 'folder-1', path: 'nested/a.jpg' })
  expect(entry.vcOf).toBe('source-1')
  expect(entry.albums).toEqual(['Trip'])
  expect(entry.snaps?.length).toBe(1)
  expect(entry.snaps?.[0].name).toBe('Snap')
  expect(entry.snaps?.[0].P.look).toBe('pacific')
  expect('evil' in (entry.snaps?.[0].P as unknown as Record<string, unknown>)).toBe(false)
  expect(await (await originalFor(id))?.text()).toBe('updated-original')
})

test('a path ID collision cannot orphan the only stored original', async () => {
  const id = 'path-edit-1'
  await saveEntry({ id, name: 'Path', updated: 1, recipe: newRecipe(), rating: 0, flag: 0, label: '' }, new Blob(['old']))
  expect(await (await originalFor(id))?.text()).toBe('old')

  await expect(saveEntry({
    id,
    name: 'Path',
    path: '/Users/me/Pictures/a.jpg',
    updated: 2,
    recipe: newRecipe(),
    rating: 0,
    flag: 0,
    label: '',
  }, new Blob(['new']))).rejects.toThrow(/original/)
  expect(await (await originalFor(id))?.text()).toBe('old')
})

test('loadEdits keeps the library before an adjacent sidecar', async () => {
  const id = 'sidecar-priority-1'
  await saveEntry({
    id,
    name: 'Path',
    path: '/Users/me/Pictures/p.jpg',
    updated: 1,
    recipe: { ...newRecipe(), exposure: 2 },
    rating: 3,
    flag: 1,
    label: 'blue',
  })
  mocks.readSidecar.mockClear()
  const cached = await loadEdits({ id, name: 'Path', path: '/Users/me/Pictures/p.jpg' })
  expect(cached.rating).toBe(3)
  expect(cached.recipe.exposure).toBe(2)
  expect(mocks.readSidecar).not.toHaveBeenCalled()

  const photo = { id, name: 'Path', path: '/Users/me/Pictures/p.jpg' }
  mocks.readSidecar.mockResolvedValueOnce('{"app":"Photograph","v":2,"recipe":{"exposure":-2}}')
  expect((await sidecarRecipe(photo)).exposure).toBe(-2)
  mocks.readSidecar.mockResolvedValueOnce('{"app":"NotPhotograph","recipe":{}}')
  await expect(sidecarRecipe(photo)).rejects.toThrow(/unchanged/)
  expect((await loadEdits(photo)).recipe.exposure).toBe(2)
  mocks.readSidecar.mockClear()

  mocks.readSidecar.mockResolvedValueOnce(JSON.stringify({
    app: 'Photograph', v: 1, recipe: { exposure: -1 }, rating: 5, flag: -1, label: 'red',
  }))
  const fromSidecar = await loadEdits({ id: 'sidecar-priority-2', name: 'Other', path: '/Users/me/Pictures/q.jpg' })
  expect(fromSidecar.rating).toBe(5)
  expect(fromSidecar.recipe.exposure).toBe(-1)
  expect(mocks.readSidecar).toHaveBeenCalledTimes(1)
})

test('persistent edit history round-trips, sanitizes and survives saves without history', async () => {
  const photo = { id: 'history-1', name: 'History', path: '/Users/me/Pictures/history.jpg' }
  const base = newRecipe()
  const edits = {
    recipe: { ...base, exposure: 2 },
    rating: 3,
    flag: 1,
    label: 'red',
    history: [
      { label: 'Original', P: base },
      { label: '  Exposure  ', P: { ...base, exposure: 1.5, evil: 'x' } as unknown as Recipe },
      { label: '', P: { ...base, exposure: 2 } },
    ],
    historyCursor: 1,
  }
  await remember(photo, edits, Promise.resolve(undefined))
  const loaded = await loadEdits(photo)
  expect(loaded.history?.length).toBe(3)
  expect(loaded.history?.[0].label).toBe('Original')
  expect(loaded.history?.[1].label).toBe('Exposure')
  expect(loaded.history?.[1].P.exposure).toBe(1.5)
  expect('evil' in (loaded.history?.[1].P as unknown as Record<string, unknown>)).toBe(false)
  expect(loaded.history?.[2].label).toBe('Edit')
  expect(loaded.historyCursor).toBe(1)

  // Saving without a history array keeps the persisted history and cursor.
  await remember(photo, { recipe: { ...base, exposure: 2 }, rating: 3, flag: 1, label: 'red' }, Promise.resolve(undefined))
  const kept = await loadEdits(photo)
  expect(kept.history?.length).toBe(3)
  expect(kept.historyCursor).toBe(1)

  // A new history array replaces it and clamps the cursor.
  await remember(photo, {
    recipe: { ...base, exposure: 2 },
    rating: 3,
    flag: 1,
    label: 'red',
    history: [{ label: 'Only', P: base }],
    historyCursor: 5,
  }, Promise.resolve(undefined))
  const replaced = await loadEdits(photo)
  expect(replaced.history?.length).toBe(1)
  expect(replaced.history?.[0].label).toBe('Only')
  expect(replaced.historyCursor).toBe(0)
})

test('persisted history is capped at 60 steps keeping Original and the newest edits, and clamps its cursor', async () => {
  const id = 'history-cap-1'
  const steps = Array.from({ length: 65 }, (_, i) => ({
    label: `Step ${i}`,
    P: { ...newRecipe(), exposure: i % 5 },
  }))
  await saveEntry({
    id,
    name: 'Cap',
    updated: 1,
    recipe: newRecipe(),
    rating: 0,
    flag: 0,
    label: '',
    history: steps,
    historyCursor: 999,
  })
  const entry = (await listEntries()).find(item => item.id === id)!
  expect(entry.history?.length).toBe(60)
  expect(entry.historyCursor).toBe(59)
  expect(entry.history?.[0].label).toBe('Step 0')
  expect(entry.history?.[1].label).toBe('Step 6')
  expect(entry.history?.[59].label).toBe('Step 64')
})

test('listVersions puts the master first and virtual copies oldest first', async () => {
  const base = { recipe: newRecipe(), rating: 0, flag: 0, label: '' }
  await saveEntry({ ...base, id: 'lv-master', name: 'Master', updated: 500 })
  await saveEntry({ ...base, id: 'lv-copy-new', name: 'New', vcOf: 'lv-master', updated: 300 })
  await saveEntry({ ...base, id: 'lv-copy-old', name: 'Old', vcOf: 'lv-master', updated: 100 })
  await saveEntry({ ...base, id: 'lv-other', name: 'Other', updated: 50 })
  const versions = await listVersions('lv-master')
  expect(versions.map(version => version.id)).toEqual(['lv-master', 'lv-copy-old', 'lv-copy-new'])
})

test('pathless virtual copies share the master original without duplicating bytes', async () => {
  const file = new File(['master-bytes'], 'master.png', { type: 'image/png' })
  const photo = { id: 'vc-master-1', name: 'Master.png', file }
  const base = newRecipe()
  const edits = { recipe: { ...base, exposure: 1.25 }, rating: 4, flag: 1, label: 'green' }
  const thumb = new Blob(['copy-thumb'])
  const { photo: copyPhoto, entry: copy } = await createVirtualCopy(photo, edits, thumb)

  expect(copy.id.startsWith('vc:')).toBe(true)
  expect(copy.vcOf).toBe('vc-master-1')
  expect(copy.name).toBe('Master.png · Copy 1')
  expect(copy.recipe.exposure).toBe(1.25)
  expect(copy.rating).toBe(4)
  expect(copy.flag).toBe(1)
  expect(copy.label).toBe('green')
  expect(copy.history?.map(step => step.label)).toEqual(['Original', 'Virtual copy'])
  expect(copy.historyCursor).toBe(1)
  expect(copy.thumb).toBe(thumb)
  expect('file' in copyPhoto && copyPhoto.file).toBe(file)
  expect(copyPhoto.id).toBe(copy.id)

  // The master stores the original once; the copy resolves through vcOf.
  expect(await hasStoredOriginal('vc-master-1')).toBe(true)
  expect(await hasStoredOriginal(copy.id)).toBe(false)
  expect(await (await originalFor('vc-master-1'))?.text()).toBe('master-bytes')
  expect(await (await originalFor(copy.id))?.text()).toBe('master-bytes')
  const reopened = await reopen(copy)
  expect('file' in reopened).toBe(true)
  if ('file' in reopened) expect(await reopened.file.text()).toBe('master-bytes')

  // Editing the copy keeps vcOf and does not create its own original blob.
  await remember(copyPhoto, { ...edits, rating: 2 }, Promise.resolve(undefined))
  expect(await hasStoredOriginal(copy.id)).toBe(false)
  const editedCopy = await loadEdits(copyPhoto)
  expect(editedCopy.vcOf).toBe('vc-master-1')
  expect(editedCopy.rating).toBe(2)

  const versions = await versionsFor(photo)
  expect(versions.masterId).toBe('vc-master-1')
  expect(versions.currentId).toBe('vc-master-1')
  expect(versions.versions.map(version => version.id)).toEqual(['vc-master-1', copy.id])
  const fromCopy = await versionsFor(copyPhoto)
  expect(fromCopy.masterId).toBe('vc-master-1')
  expect(fromCopy.currentId).toBe(copy.id)

  const { entry: copy2 } = await createVirtualCopy(photo, edits)
  expect(copy2.name).toBe('Master.png · Copy 2')
  expect(copy2.vcOf).toBe('vc-master-1')
  expect(await hasStoredOriginal(copy2.id)).toBe(false)
  const { entry: copy3 } = await createVirtualCopy(copyPhoto, edits, undefined, 'Custom name')
  expect(copy3.name).toBe('Custom name')
  expect(copy3.vcOf).toBe('vc-master-1')

  const neutral = await createVirtualCopy(photo, { recipe: newRecipe(), rating: 0, flag: 0, label: '' })
  expect(neutral.entry.history?.map(step => step.label)).toEqual(['Original'])
  expect(neutral.entry.historyCursor).toBe(0)

  await expect(deleteVirtualCopy('vc-master-1')).rejects.toThrow(/virtual copies/i)
  await deleteVirtualCopy(copy.id)
  expect((await listEntries()).some(entry => entry.id === copy.id)).toBe(false)
  expect((await listEntries()).some(entry => entry.id === 'vc-master-1')).toBe(true)
  expect(await (await originalFor('vc-master-1'))?.text()).toBe('master-bytes')
})

test('path-backed virtual copies share the path and reopen without a blob', async () => {
  const path = '/Users/me/Pictures/desk-vc.dng'
  const photo = { id: 'vc-desk-1', name: 'Desk.dng', path }
  const edits = { recipe: { ...newRecipe(), exposure: 0.75 }, rating: 2, flag: 0, label: 'blue' }
  const { photo: copyPhoto, entry: copy } = await createVirtualCopy(photo, edits)

  expect(copy.path).toBe(path)
  expect(copy.vcOf).toBe('vc-desk-1')
  expect(copy.name).toBe('Desk.dng · Copy 1')
  expect('path' in copyPhoto && copyPhoto.path).toBe(path)
  expect(await hasStoredOriginal(copy.id)).toBe(false)
  expect(await originalFor(copy.id)).toBeUndefined()
  const reopened = await reopen(copy)
  expect('path' in reopened && reopened.path).toBe(path)

  const { versions, masterId } = await versionsFor(copyPhoto)
  expect(masterId).toBe('vc-desk-1')
  expect(versions.map(version => version.id)).toEqual(['vc-desk-1', copy.id])

  await deleteVirtualCopy(copy.id)
  expect((await listEntries()).some(entry => entry.id === copy.id)).toBe(false)
  await expect(deleteVirtualCopy(copy.id)).rejects.toThrow(/virtual copies/i)
})
