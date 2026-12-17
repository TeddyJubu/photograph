import { beforeAll, expect, test, vi } from 'vitest'
import { newRecipe, type Recipe } from '../engine/model/recipe'
import { listEntries, originalFor, saveEntry } from './library'
import { loadEdits, remember, reopen, sidecarRecipe } from './edits'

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
