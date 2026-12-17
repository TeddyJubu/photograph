import { expect, test } from '@playwright/test'
import { newRecipe, type Recipe } from '../src/engine/model/recipe'
import type { Entry } from '../src/storage/library'
import { bundleIIFE } from './parity/harness'

declare const Library: {
  listEntries(): Promise<Entry[]>
  saveEntry(entry: Entry, original?: Blob): Promise<void>
  originalFor(id: string): Promise<Blob | undefined>
  migratePreferences(): void
}

type SeedReport = {
  ids: string[]
  sharedName: string | undefined
  oldShared: { name: string | undefined; rating: number | undefined; flag: number | undefined; label: string | undefined; look: string | undefined }
  fromOld: { name: string | undefined; rating: number | undefined }
  fromNew: { name: string | undefined; rating: number | undefined; label: string | undefined; hasThumb: boolean }
  pathLegacy: string | undefined
  currentName: string | undefined
  originals: Record<string, string | null>
  legacyCounts: { safelight: number; lumens: number }
  sorted: boolean
  migratedPrefs: Record<string, string | null>
}

test('migrates legacy libraries non-destructively and stays idempotent', async ({ page }) => {
  const recipe = newRecipe()
  const bundle = await bundleIIFE('src/storage/library.ts', 'Library')
  await page.goto('/icon.png')

  await page.evaluate(async ({ recipe }: { recipe: Recipe }) => {
    const open = (name: string, version: number | undefined, upgrade: (db: IDBDatabase) => void) =>
      new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open(name, version)
        r.onupgradeneeded = () => upgrade(r.result)
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
    const put = (db: IDBDatabase, store: string, value: unknown, key?: IDBValidKey) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite')
        const request = tx.objectStore(store).put(value, key)
        request.onerror = () => reject(new Error(`${store} ${key}: ${request.error}`))
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
    const legacyUpgrade = (db: IDBDatabase) => {
      for (const name of ['photos', 'blobs', 'looks', 'folders']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, name === 'blobs' ? undefined : { keyPath: 'id' })
      }
    }

    // Oldest database: safelight.
    const old = await open('safelight-library', 3, legacyUpgrade)
    await put(old, 'photos', { id: 'shared', name: 'Safelight shared', added: 100, P: { look: 'old' }, rating: 1, flag: 0, label: 'red', w: 10, h: 10 })
    await put(old, 'photos', { id: 'from-old', name: 'Safelight only', added: 50, P: {}, rating: 2, flag: 1, label: 'blue', w: 10, h: 10 })
    await put(old, 'photos', { id: 'old-shared', name: 'Old version', added: 10, P: {}, w: 10, h: 10 })
    const bytes = (s: string) => new TextEncoder().encode(s).buffer
    await put(old, 'blobs', bytes('safelight-original'), 'from-old')
    await put(old, 'blobs', bytes('safelight-shared'), 'shared')
    old.close()

    // Newer legacy database: lumens.
    const lum = await open('lumens-library', 3, legacyUpgrade)
    await put(lum, 'photos', { id: 'old-shared', name: 'Lumens newer', added: 20, P: { look: 'pacific' }, rating: 4, flag: -1, label: 'green', w: 10, h: 10 })
    await put(lum, 'photos', { id: 'shared', name: 'Lumens shared', added: 200, P: {}, w: 10, h: 10 })
    await put(lum, 'photos', { id: 'from-new', name: 'Lumens only', added: 300, P: {}, rating: 5, flag: 0, label: 'purple', thumb0: bytes('thumb'), w: 10, h: 10 })
    await put(lum, 'photos', { id: 'path-legacy', name: 'Path photo', added: 400, fsrc: { root: '/photos', path: 'a.dng' }, P: {} })
    await put(lum, 'blobs', bytes('lumens-original'), 'from-new')
    await put(lum, 'blobs', bytes('lumens-shared'), 'shared')
    lum.close()

    // Current database already holds two records that must never be overwritten.
    const cur = await open('photograph-library', 1, db => {
      db.createObjectStore('photos', { keyPath: 'id' })
      db.createObjectStore('blobs')
    })
    await put(cur, 'photos', { id: 'current', name: 'Current', updated: 150, recipe, rating: 3, flag: 0, label: 'amber' })
    await put(cur, 'photos', { id: 'shared', name: 'Current shared', updated: 100, recipe, rating: 5, flag: 1, label: 'red' })
    await put(cur, 'blobs', bytes('current-shared-blob'), 'shared')
    cur.close()

    // Legacy preferences, a secret and an unknown setting.
    localStorage.setItem('lumens.theme', JSON.stringify('dark'))
    localStorage.setItem('lumens.lastPhoto', JSON.stringify('from-new'))
    localStorage.setItem('safelight.sound', 'true')
    localStorage.setItem('lumens.apiKey', '"sk-secret"')
    localStorage.setItem('lumens.mystery', '1')
    localStorage.setItem('lumens.force', '"2d"')
  }, { recipe })

  await page.addScriptTag({ content: bundle })

  const report = await page.evaluate(async (): Promise<SeedReport> => {
    const entries = await Library.listEntries()
    const byId: Record<string, Entry> = Object.fromEntries(entries.map(e => [e.id, e] as const))
    const orig = async (id: string) => {
      const blob = await Library.originalFor(id)
      return blob ? await blob.text() : null
    }
    const count = (name: string) => new Promise<number>((resolve, reject) => {
      const r = indexedDB.open(name)
      r.onsuccess = () => {
        const db = r.result
        const tx = db.transaction('photos', 'readonly')
        const all = tx.objectStore('photos').getAll()
        all.onsuccess = () => {
          const n = all.result.length
          db.close()
          resolve(n)
        }
        all.onerror = () => reject(all.error)
      }
      r.onerror = () => reject(r.error)
    })
    return {
      ids: entries.map(e => e.id).sort(),
      sharedName: byId['shared']?.name,
      oldShared: {
        name: byId['old-shared']?.name,
        rating: byId['old-shared']?.rating,
        flag: byId['old-shared']?.flag,
        label: byId['old-shared']?.label,
        look: byId['old-shared']?.recipe?.look,
      },
      fromOld: { name: byId['from-old']?.name, rating: byId['from-old']?.rating },
      fromNew: {
        name: byId['from-new']?.name,
        rating: byId['from-new']?.rating,
        label: byId['from-new']?.label,
        hasThumb: byId['from-new']?.thumb instanceof Blob,
      },
      pathLegacy: byId['path-legacy']?.path,
      currentName: byId['current']?.name,
      originals: {
        shared: await orig('shared'),
        fromOld: await orig('from-old'),
        fromNew: await orig('from-new'),
        current: await orig('current'),
        pathLegacy: await orig('path-legacy'),
      },
      legacyCounts: { safelight: await count('safelight-library'), lumens: await count('lumens-library') },
      sorted: entries.every((e, i) => i === 0 || entries[i - 1].updated >= e.updated),
      migratedPrefs: {
        theme: localStorage.getItem('photograph.theme'),
        lastPhoto: localStorage.getItem('photograph.lastPhoto'),
        sound: localStorage.getItem('photograph.sound'),
        apiKey: localStorage.getItem('photograph.apiKey'),
        mystery: localStorage.getItem('photograph.mystery'),
        force: localStorage.getItem('photograph.force'),
      },
    }
  })

  expect(report.ids).toEqual(['current', 'from-new', 'from-old', 'old-shared', 'path-legacy', 'shared'])
  expect(report.sharedName).toBe('Current shared')
  expect(report.currentName).toBe('Current')
  expect(report.oldShared).toEqual({ name: 'Lumens newer', rating: 4, flag: -1, label: 'green', look: 'pacific' })
  expect(report.fromOld).toEqual({ name: 'Safelight only', rating: 2 })
  expect(report.fromNew).toEqual({ name: 'Lumens only', rating: 5, label: 'purple', hasThumb: true })
  expect(report.pathLegacy).toBe('a.dng')
  expect(report.originals).toEqual({
    shared: 'current-shared-blob',
    fromOld: 'safelight-original',
    fromNew: 'lumens-original',
    current: null,
    pathLegacy: null,
  })
  expect(report.legacyCounts).toEqual({ safelight: 3, lumens: 4 })
  expect(report.sorted).toBe(true)
  expect(report.migratedPrefs).toEqual({
    theme: 'dark',
    lastPhoto: '"from-new"',
    sound: 'true',
    apiKey: null,
    mystery: null,
    force: null,
  })

  // A fresh page (new module instance) re-runs migration: nothing duplicates or changes.
  await page.reload()
  await page.addScriptTag({ content: bundle })
  const second = await page.evaluate(async () => {
    const entries = await Library.listEntries()
    const again = await Library.listEntries()
    return {
      ids: entries.map(e => e.id).sort(),
      stable: again.length === entries.length,
      shared: entries.find(e => e.id === 'shared')?.name,
      oldShared: entries.find(e => e.id === 'old-shared')?.name,
      original: await (await Library.originalFor('from-new'))?.text(),
    }
  })
  expect(second).toEqual({
    ids: ['current', 'from-new', 'from-old', 'old-shared', 'path-legacy', 'shared'],
    stable: true,
    shared: 'Current shared',
    oldShared: 'Lumens newer',
    original: 'lumens-original',
  })
})

test('saveEntry round-trips, sanitizes and keeps originals only for browser records', async ({ page }) => {
  const recipe = newRecipe()
  const bundle = await bundleIIFE('src/storage/library.ts', 'Library')
  await page.goto('/icon.png')
  await page.addScriptTag({ content: bundle })

  const report = await page.evaluate(async (recipe: Recipe) => {
    const poisoned = { ...recipe, evil: 'nope' } as Recipe
    const browserEntry = {
      id: 'browser-1',
      name: 'Browser photo',
      updated: 42,
      recipe: poisoned,
      rating: 9,
      flag: -5,
      label: 'chartreuse',
      apiKey: 'must-not-be-stored',
      thumb: new Blob(['thumb-bytes'], { type: 'image/jpeg' }),
    } as unknown as Entry
    await Library.saveEntry(browserEntry, new Blob(['original-v1'], { type: 'image/jpeg' }))
    // Saving again without an original keeps the stored original and does not duplicate.
    await Library.saveEntry({ ...browserEntry, rating: 4, flag: 1, label: 'red' })
    const afterSecond = await Library.listEntries()
    const keptOriginal = await (await Library.originalFor('browser-1'))?.text()
    // Saving with a new original replaces it.
    await Library.saveEntry({ ...browserEntry, rating: 4, flag: 1, label: 'red' }, new Blob(['original-v2']))
    const replacedOriginal = await (await Library.originalFor('browser-1'))?.text()

    const desktopEntry = {
      id: 'desk-1',
      name: 'Desktop photo',
      path: '/Users/me/Pictures/a.dng',
      updated: 43,
      recipe,
      rating: 2,
      flag: 0,
      label: 'blue',
    } as Entry
    await Library.saveEntry(desktopEntry, new Blob(['must-not-store']))
    const desktopOriginal = await Library.originalFor('desk-1')

    const entries = await Library.listEntries()
    const browser = entries.find(e => e.id === 'browser-1') as (Entry & Record<string, unknown>) | undefined
    const desktop = entries.find(e => e.id === 'desk-1')
    return {
      ids: entries.map(e => e.id).sort(),
      browserCount: entries.filter(e => e.id === 'browser-1').length,
      browserRating: browser?.rating,
      browserFlag: browser?.flag,
      browserLabel: browser?.label,
      browserThumb: browser?.thumb instanceof Blob,
      browserThumbText: browser?.thumb ? await browser.thumb.text() : null,
      hasExtraField: browser ? 'apiKey' in browser : true,
      recipeEvil: browser ? 'evil' in (browser.recipe as unknown as Record<string, unknown>) : true,
      recipeLook: browser?.recipe.look,
      keptOriginal,
      replacedOriginal,
      afterSecondCount: afterSecond.length,
      desktopPath: desktop?.path,
      desktopHasOriginal: desktopOriginal !== undefined,
      desktopStoredBlob: await Library.originalFor('desk-1'),
    }
  }, recipe)

  expect(report.ids).toEqual(['browser-1', 'desk-1'])
  expect(report.browserCount).toBe(1)
  expect(report.afterSecondCount).toBe(1)
  expect(report.browserRating).toBe(4)
  expect(report.browserFlag).toBe(1)
  expect(report.browserLabel).toBe('red')
  expect(report.browserThumb).toBe(true)
  expect(report.browserThumbText).toBe('thumb-bytes')
  expect(report.hasExtraField).toBe(false)
  expect(report.recipeEvil).toBe(false)
  expect(report.recipeLook).toBe(recipe.look)
  expect(report.keptOriginal).toBe('original-v1')
  expect(report.replacedOriginal).toBe('original-v2')
  expect(report.desktopPath).toBe('/Users/me/Pictures/a.dng')
  expect(report.desktopHasOriginal).toBe(false)
  expect(report.desktopStoredBlob).toBeUndefined()
})

test('migratePreferences copies known keys only, keeps current values and legacy keys', async ({ page }) => {
  const bundle = await bundleIIFE('src/storage/library.ts', 'Library')
  await page.goto('/icon.png')
  await page.evaluate(() => {
    localStorage.clear()
    localStorage.setItem('photograph.theme', 'light')
    localStorage.setItem('lumens.theme', JSON.stringify('dark'))
    localStorage.setItem('lumens.lastPhoto', JSON.stringify('photo-1'))
    localStorage.setItem('lumens.sound', 'false')
    localStorage.setItem('safelight.sound', 'true')
    localStorage.setItem('safelight.steerHint', 'false')
    localStorage.setItem('lumens.apiKey', '"sk-secret"')
    localStorage.setItem('safelight.token', '"secret-token"')
    localStorage.setItem('lumens.mystery', '1')
    localStorage.setItem('lumens.force', '"2d"')
    localStorage.setItem('unrelated.key', 'x')
  })
  await page.addScriptTag({ content: bundle })

  const report = await page.evaluate(() => {
    Library.migratePreferences()
    Library.migratePreferences()
    const snapshot = () => {
      const out: Record<string, string | null> = {}
      for (const key of [
        'photograph.theme', 'photograph.lastPhoto', 'photograph.sound', 'photograph.steerHint',
        'photograph.apiKey', 'photograph.token', 'photograph.mystery', 'photograph.force',
        'photograph.unrelated.key', 'lumens.lastPhoto', 'safelight.sound', 'lumens.apiKey',
      ]) out[key] = localStorage.getItem(key)
      return out
    }
    const first = snapshot()
    // With no current theme, the newer legacy value (lumens) is copied as a raw theme value.
    localStorage.removeItem('photograph.theme')
    Library.migratePreferences()
    const theme = localStorage.getItem('photograph.theme')
    return { first, theme }
  })

  expect(report.first).toEqual({
    'photograph.theme': 'light',
    'photograph.lastPhoto': '"photo-1"',
    'photograph.sound': 'false',
    'photograph.steerHint': 'false',
    'photograph.apiKey': null,
    'photograph.token': null,
    'photograph.mystery': null,
    'photograph.force': null,
    'photograph.unrelated.key': null,
    'lumens.lastPhoto': '"photo-1"',
    'safelight.sound': 'true',
    'lumens.apiKey': '"sk-secret"',
  })
  expect(report.theme).toBe('dark')
})
