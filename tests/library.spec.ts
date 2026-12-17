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
  pathLegacySource: Entry['fsrc']
  fsrcBlob: { path: string | undefined; fsrc: Entry['fsrc'] }
  fsrcInvalid: { path: string | undefined; fsrc: Entry['fsrc'] }
  untrustedPath: { path: string | undefined; url: string | undefined }
  vcCopy: { vcOf: string | undefined; snaps: { name: string; look: string | undefined; exposure: number | undefined; hasEvil: boolean }[] }
  vcRefVcOf: string | undefined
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
    await put(lum, 'photos', { id: 'path-legacy', name: 'Path photo', added: 400, fsrc: { root: 'folder-1', path: 'sub/a.dng' }, P: {} })
    await put(lum, 'photos', { id: 'fsrc-blob', name: 'Folder with stored original', added: 410, fsrc: { root: 'folder-2', path: 'nested/b.jpg' }, blob: 'fsrc-blob-key', P: {}, rating: 3 })
    await put(lum, 'photos', { id: 'fsrc-invalid', name: 'Invalid folder path', added: 420, fsrc: { root: 'folder-3', path: '../escape.jpg' }, P: {}, rating: 1 })
    await put(lum, 'photos', { id: 'untrusted-path', name: 'Legacy arbitrary path', added: 430, path: '/etc/passwd', url: 'https://example.com/x.jpg', P: {} })
    await put(lum, 'photos', {
      id: 'vc-copy', name: 'Virtual copy', added: 440, vcOf: 'from-new', blob: 'from-new', P: {}, rating: 4, label: 'green',
      snaps: [
        { name: 'A'.repeat(60), P: { look: 'pacific', evil: 'nope' } },
        { name: 'Clamp', P: { exposure: 99 } },
        null,
      ],
    })
    await put(lum, 'photos', { id: 'vc-ref', name: 'Virtual copy by ref', added: 450, vcOf: 'from-new', P: {}, rating: 2 })
    await put(lum, 'blobs', bytes('lumens-original'), 'from-new')
    await put(lum, 'blobs', bytes('fsrc-original'), 'fsrc-blob-key')
    await put(lum, 'blobs', bytes('invalid-fsrc-original'), 'fsrc-invalid')
    await put(lum, 'blobs', bytes('untrusted-original'), 'untrusted-path')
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
      pathLegacySource: byId['path-legacy']?.fsrc,
      fsrcBlob: { path: byId['fsrc-blob']?.path, fsrc: byId['fsrc-blob']?.fsrc },
      fsrcInvalid: { path: byId['fsrc-invalid']?.path, fsrc: byId['fsrc-invalid']?.fsrc },
      untrustedPath: { path: byId['untrusted-path']?.path, url: byId['untrusted-path']?.url },
      vcCopy: {
        vcOf: byId['vc-copy']?.vcOf,
        snaps: (byId['vc-copy']?.snaps ?? []).map(s => ({
          name: s.name,
          look: s.P.look,
          exposure: s.P.exposure,
          hasEvil: 'evil' in (s.P as unknown as Record<string, unknown>),
        })),
      },
      vcRefVcOf: byId['vc-ref']?.vcOf,
      currentName: byId['current']?.name,
      originals: {
        shared: await orig('shared'),
        fromOld: await orig('from-old'),
        fromNew: await orig('from-new'),
        current: await orig('current'),
        pathLegacy: await orig('path-legacy'),
        fsrcBlob: await orig('fsrc-blob'),
        fsrcInvalid: await orig('fsrc-invalid'),
        untrusted: await orig('untrusted-path'),
        vcCopy: await orig('vc-copy'),
        vcRef: await orig('vc-ref'),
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

  expect(report.ids).toEqual([
    'current', 'from-new', 'from-old', 'fsrc-blob', 'fsrc-invalid', 'old-shared',
    'path-legacy', 'shared', 'untrusted-path', 'vc-copy', 'vc-ref',
  ])
  expect(report.sharedName).toBe('Current shared')
  expect(report.currentName).toBe('Current')
  expect(report.oldShared).toEqual({ name: 'Lumens newer', rating: 4, flag: -1, label: 'green', look: 'pacific' })
  expect(report.fromOld).toEqual({ name: 'Safelight only', rating: 2 })
  expect(report.fromNew).toEqual({ name: 'Lumens only', rating: 5, label: 'purple', hasThumb: true })
  expect(report.pathLegacy).toBeUndefined()
  expect(report.pathLegacySource).toEqual({ root: 'folder-1', path: 'sub/a.dng' })
  expect(report.fsrcBlob).toEqual({ path: undefined, fsrc: { root: 'folder-2', path: 'nested/b.jpg' } })
  expect(report.fsrcInvalid).toEqual({ path: undefined, fsrc: undefined })
  expect(report.untrustedPath).toEqual({ path: undefined, url: undefined })
  expect(report.vcCopy).toEqual({
    vcOf: 'from-new',
    snaps: [
      { name: 'A'.repeat(40), look: 'pacific', exposure: 0, hasEvil: false },
      { name: 'Clamp', look: 'none', exposure: 5, hasEvil: false },
    ],
  })
  expect(report.vcRefVcOf).toBe('from-new')
  expect(report.originals).toEqual({
    shared: 'current-shared-blob',
    fromOld: 'safelight-original',
    fromNew: 'lumens-original',
    current: null,
    pathLegacy: null,
    fsrcBlob: 'fsrc-original',
    fsrcInvalid: 'invalid-fsrc-original',
    untrusted: 'untrusted-original',
    vcCopy: 'lumens-original',
    vcRef: 'lumens-original',
  })
  expect(report.legacyCounts).toEqual({ safelight: 3, lumens: 9 })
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
    ids: [
      'current', 'from-new', 'from-old', 'fsrc-blob', 'fsrc-invalid', 'old-shared',
      'path-legacy', 'shared', 'untrusted-path', 'vc-copy', 'vc-ref',
    ],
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

    const assocEntry = {
      id: 'assoc-1',
      name: 'Associated',
      updated: 44,
      recipe,
      rating: 1,
      flag: 0,
      label: '',
      vcOf: 'browser-1',
      fsrc: { root: 'folder-9', path: 'album/photo.jpg' },
      albums: ['Trip', 'Trip', ' ', 'x'.repeat(120)],
      snaps: [
        { name: 'S'.repeat(80), P: { ...poisoned, exposure: 99 } },
        { name: 'Second', P: { look: 'pacific', evil: 'nope' } },
        ...Array.from({ length: 25 }, (_, i) => ({ name: `Extra ${i}`, P: {} })),
      ],
      secret: 'drop-me',
    } as unknown as Entry
    await Library.saveEntry(assocEntry, new Blob(['assoc-original']))
    const assocOriginal = await (await Library.originalFor('assoc-1'))?.text()

    // A pathless virtual copy without its own bytes resolves through vcOf.
    await Library.saveEntry({
      id: 'copy-1', name: 'Copy', updated: 45, recipe, rating: 0, flag: 0, label: '', vcOf: 'browser-1',
    } as Entry)
    const copyOriginal = await (await Library.originalFor('copy-1'))?.text()

    // A path-backed record cannot orphan a stored original with the same id.
    await Library.saveEntry({
      id: 'switch-1', name: 'Switch', updated: 46, recipe, rating: 0, flag: 0, label: '',
    } as Entry, new Blob(['switch-original']))
    const switchBefore = await (await Library.originalFor('switch-1'))?.text()
    const collision = await Library.saveEntry({
      id: 'switch-1', name: 'Switch', path: '/Users/me/Pictures/switch.jpg', updated: 47, recipe, rating: 0, flag: 0, label: '',
    } as Entry, new Blob(['must-not-replace'])).then(() => false, () => true)
    const switchAfter = await (await Library.originalFor('switch-1'))?.text()

    const blobKeys = await new Promise<string[]>((resolve, reject) => {
      const req = indexedDB.open('photograph-library')
      req.onsuccess = () => {
        const db = req.result
        const rq = db.transaction('blobs', 'readonly').objectStore('blobs').getAllKeys()
        rq.onsuccess = () => { db.close(); resolve(rq.result.map(String)) }
        rq.onerror = () => reject(rq.error)
      }
      req.onerror = () => reject(req.error)
    })

    const entries = await Library.listEntries()
    const browser = entries.find(e => e.id === 'browser-1') as (Entry & Record<string, unknown>) | undefined
    const desktop = entries.find(e => e.id === 'desk-1')
    const assoc = entries.find(e => e.id === 'assoc-1') as (Entry & Record<string, unknown>) | undefined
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
      assoc: {
        path: assoc?.path,
        fsrc: assoc?.fsrc,
        vcOf: assoc?.vcOf,
        albums: assoc?.albums,
        hasSecret: assoc ? 'secret' in assoc : true,
        snapCount: assoc?.snaps?.length,
        firstSnapName: assoc?.snaps?.[0]?.name,
        firstSnapExposure: assoc?.snaps?.[0]?.P.exposure,
        firstSnapEvil: assoc?.snaps?.[0] ? 'evil' in (assoc.snaps[0].P as unknown as Record<string, unknown>) : true,
        secondSnapLook: assoc?.snaps?.[1]?.P.look,
        secondSnapEvil: assoc?.snaps?.[1] ? 'evil' in (assoc.snaps[1].P as unknown as Record<string, unknown>) : true,
      },
      assocOriginal,
      copyOriginal,
      switchBefore,
      collision,
      switchAfter,
      blobKeys: blobKeys.sort(),
    }
  }, recipe)

  expect(report.ids).toEqual(['assoc-1', 'browser-1', 'copy-1', 'desk-1', 'switch-1'])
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
  expect(report.assoc).toEqual({
    path: undefined,
    fsrc: { root: 'folder-9', path: 'album/photo.jpg' },
    vcOf: 'browser-1',
    albums: ['Trip', 'x'.repeat(80)],
    hasSecret: false,
    snapCount: 20,
    firstSnapName: 'S'.repeat(40),
    firstSnapExposure: 5,
    firstSnapEvil: false,
    secondSnapLook: 'pacific',
    secondSnapEvil: false,
  })
  expect(report.assocOriginal).toBe('assoc-original')
  expect(report.copyOriginal).toBe('original-v2')
  expect(report.switchBefore).toBe('switch-original')
  expect(report.collision).toBe(true)
  expect(report.switchAfter).toBe('switch-original')
  expect(report.blobKeys).toEqual(['assoc-1', 'browser-1', 'switch-1'])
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
