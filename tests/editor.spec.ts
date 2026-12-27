import { expect, test, type Page } from '@playwright/test'
import { readExif } from '../src/engine/exif'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

function pixels(page: Page) {
  return page.locator('.bench canvas[role=img]').evaluate((canvas: HTMLCanvasElement) => {
    const x = canvas.getContext('2d')!
    const data = x.getImageData(0, 0, canvas.width, canvas.height).data
    let hash = 0
    for (let i = 0; i < data.length; i += 452) hash = Math.imul(hash, 31) + data[i] | 0
    return hash
  })
}

test('a square crop and instant frame persist across mode changes and reset is undoable', async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 690 })
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  const canvas = page.locator('.bench canvas[role=img]')
  const aspect = () => canvas.evaluate((c: HTMLCanvasElement) => c.width / c.height)
  const original = await aspect()
  await button(page, 'Crop (R)').click()
  await button(page, '1:1 Square').click()
  await expect.poll(aspect).toBe(1)
  await page.getByRole('tab', { name: /Finish/ }).click()
  await button(page, 'Frame: Instant').click()
  await expect.poll(aspect).toBeLessThan(0.95)
  const framed = await pixels(page)
  await page.getByRole('tab', { name: /Looks/ }).click()
  await page.getByRole('button', { name: /Three versions/ }).click()
  await page.locator('.insp-version').first().click()
  await expect.poll(() => pixels(page)).not.toBe(framed)
  const version = await pixels(page)
  expect(await aspect()).toBeLessThan(0.95)
  await page.keyboard.down('Space')
  await expect.poll(() => pixels(page)).toBe(framed)
  await page.keyboard.up('Space')
  await expect.poll(() => pixels(page)).toBe(version)
  await button(page, 'Undo').click()
  await expect.poll(() => pixels(page)).toBe(framed)
  await button(page, 'Pro').click()
  await expect(page.getByRole('complementary', { name: 'Edit photo' })).toContainText(/mask/i)
  await button(page, 'Reset').click()
  await expect.poll(aspect).toBe(original)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => pixels(page)).toBe(framed)
})

test('a named snapshot survives closing Pro, resetting and reopening the library', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  const original = await pixels(page)
  await button(page, 'Enhance').click()
  await expect.poll(() => pixels(page)).not.toBe(original)
  const edited = await pixels(page)
  await button(page, 'Pro').click()
  await page.getByRole('tab', { name: 'History' }).click()
  await page.getByLabel('Snapshot name').fill('Beach light')
  await button(page, 'Take').click()
  await button(page, 'Pro').click()
  await button(page, 'Reset').click()
  await expect.poll(() => pixels(page)).toBe(original)
  await button(page, 'Back').click()
  const recent = page.getByRole('button', { name: /Reopen Beach/ })
  await expect(recent).toBeVisible()
  await page.reload()
  await recent.click()
  await button(page, 'Pro').click()
  await page.getByRole('tab', { name: 'History' }).click()
  await button(page, 'Beach light').click()
  await expect.poll(() => pixels(page)).toBe(edited)
})

test('the export sheet retains RAW camera fields only when requested', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').first().setInputFiles('tests/fixtures/ramp.dng')
  await expect(page.locator('.statusbar [role=status]')).toContainText('RAW')
  for (const keep of [true, false]) {
    await button(page, 'Export').click()
    const sheet = page.getByRole('dialog')
    if (!keep) {
      await sheet.getByText('Advanced export options').click()
      await sheet.getByText('Keep EXIF camera data').click()
    }
    const pending = page.waitForEvent('download')
    await sheet.getByRole('button', { name: /save a copy/i }).click()
    const chunks: Buffer[] = []
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk)
    const data = Buffer.concat(chunks)
    const tags = readExif(Uint8Array.from(data).buffer)
    if (keep) expect(tags).toMatchObject({ make: 'Photograph', model: 'Ramp', orientation: 1 })
    else {
      expect(tags.make).toBeUndefined()
      expect(data.includes('Ramp')).toBe(false)
    }
  }
})

test('a tight rotated crop exports detail from the original rather than the working preview', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 3200
    canvas.height = 1600
    const ctx = canvas.getContext('2d')!
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = 'white'
    for (let y = 0; y < 1600; y += 2) ctx.fillRect(0, y, 3200, 1)
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!)))
    const data = new DataTransfer()
    data.items.add(new File([blob], 'lines.png', { type: 'image/png' }))
    const input = document.querySelector<HTMLInputElement>('.app > input[type=file]')!
    input.files = data.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await button(page, 'Crop (R)').click()
  await button(page, 'Rotate right').click()
  await button(page, '16:9 Wide').click()
  await button(page, 'Export').click()
  await expect(page.locator('.export-dims')).toHaveText(/1600 × 900/)
  await page.getByRole('dialog').getByText('Advanced export options').click()
  await page.locator('.export-seg').getByText('PNG', { exact: true }).click()
  const download = page.waitForEvent('download', { timeout: 12000 })
  await page.getByRole('dialog').getByRole('button', { name: /save a copy/i }).click()
  const stream = await (await download).createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(chunk)
  const contrast = await page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(bitmap, -700, -400)
    bitmap.close()
    const row = ctx.getImageData(0, 0, 200, 1).data
    let diff = 0
    for (let i = 0; i < row.length; i += 8) diff += row[i] - row[i + 4]
    return Math.abs(diff) / 100
  }, [...Buffer.concat(chunks)])
  expect(contrast).toBeGreaterThan(150)
})

test('enhance, hold compare, undo, reopen and save a copy offline', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.hostname === '127.0.0.1' || url.protocol === 'blob:') return route.continue()
    errors.push(url.hostname)
    return route.abort()
  })
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  const original = await pixels(page)
  await button(page, 'Enhance').click()
  await expect.poll(() => pixels(page)).not.toBe(original)
  const edited = await pixels(page)
  await page.keyboard.down('Space')
  await expect.poll(() => pixels(page)).toBe(original)
  await page.keyboard.up('Space')
  await expect.poll(() => pixels(page)).toBe(edited)
  await button(page, 'Undo').click()
  await expect.poll(() => pixels(page)).toBe(original)
  await button(page, 'Redo').click()
  await expect.poll(() => pixels(page)).toBe(edited)
  await page.keyboard.press('4')
  await button(page, 'Back').click()
  await page.getByRole('button', { name: /Reopen Beach, rated 4/ }).click()
  await expect.poll(() => pixels(page)).toBe(edited)
  await button(page, 'Export').click()
  const download = page.waitForEvent('download')
  await page.getByRole('dialog').getByRole('button', { name: /save a copy/i }).click()
  const copy = await download
  expect(copy.suggestedFilename()).toMatch(/\.jpe?g$/i)
  expect(await copy.failure()).toBeNull()
  expect(errors).toEqual([])
})

test('offline assistant uses a local card, previews without history, then commits once', async ({ page }) => {
  const remote: string[] = []
  page.on('request', req => { if (/^https?:/.test(req.url()) && !req.url().startsWith('http://127.0.0.1:1421/')) remote.push(req.url()) })
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  const before = await pixels(page)
  await button(page, 'Assistant').click()
  await button(page, 'Balance light and color on this device').click()
  await button(page, 'Preview').click()
  await expect.poll(() => pixels(page)).not.toBe(before)
  await expect(button(page, 'Undo')).toBeDisabled()
  await button(page, 'Apply').click()
  await button(page, 'Undo suggestion').click()
  await expect.poll(() => pixels(page)).toBe(before)
  await expect(button(page, 'Undo')).toBeDisabled()
  expect(remote).toEqual([])
})

test('guided assistant inspects the photo, revises once and applies only the accepted edit', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  await page.evaluate(() => {
    const replies = [
      '{"genre":"landscape","pass":2,"focus":"open shadows","mode":"edit"}',
      '{"kind":"AdjustmentSuggestion","title":"Lift","note":"Dark foreground","delta":{"exposure":0.6}}',
      '{"verdict":"revise","note":"Too bright","replacement":{"kind":"AdjustmentSuggestion","title":"Gentler lift","note":"Keep the clouds","delta":{"exposure":0.25}}}',
      '{"verdict":"accept","note":"Clouds retain detail"}',
    ]
    const jpegs: string[] = []
    const win = window as typeof window & {
      isTauri: boolean
      __assistJpegs: string[]
      __TAURI_INTERNALS__: Record<string, unknown>
    }
    win.isTauri = true
    win.__assistJpegs = jpegs
    win.__TAURI_INTERNALS__ = {
      transformCallback: () => 0,
      unregisterCallback: () => {},
      invoke: (cmd: string, args: { jpeg?: string; stream?: { onmessage: (chunk: string) => void } }) => {
        if (cmd === 'key_status' || cmd === 'cli_status') return Promise.resolve(true)
        if (cmd === 'assist') {
          jpegs.push(args.jpeg ?? '')
          const reply = replies[Math.min(jpegs.length - 1, replies.length - 1)]
          const release = jpegs.length === replies.length
            ? new Promise<void>(resolve => window.addEventListener('assist-release', () => resolve(), { once: true }))
            : Promise.resolve()
          return release.then(() => {
            args.stream?.onmessage(reply)
            return null
          })
        }
        return Promise.resolve(null)
      },
    }
  })
  const baseline = await pixels(page)
  await button(page, 'Assistant').click()
  await page.locator('.assistant textarea').fill('Brighten the shadows')
  await page.getByRole('button', { name: /Send to/ }).click()
  // While the final review is still in flight, no candidate may be previewed,
  // applied or even shown.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __assistJpegs: string[] }).__assistJpegs.length)).toBe(4)
  await expect(page.locator('.assistant')).toContainText('Checking a revision')
  await expect(page.locator('.assistant')).toContainText('landscape · Pass 2')
  await expect(page.locator('.assistant')).not.toContainText('Gentler lift')
  await expect(page.getByRole('button', { name: 'Preview' })).toBeHidden()
  await expect(button(page, 'Apply')).toBeHidden()
  await expect(button(page, 'Undo')).toBeDisabled()
  await expect.poll(() => pixels(page)).toBe(baseline)
  await page.evaluate(() => window.dispatchEvent(new Event('assist-release')))
  await expect(page.getByRole('button', { name: 'Preview' })).toBeVisible()
  await expect(page.locator('.assistant')).toContainText('Gentler lift')
  await expect(page.locator('.assistant')).toContainText('0.25')
  const jpegs = await page.evaluate(() => (window as unknown as { __assistJpegs: string[] }).__assistJpegs)
  expect(jpegs.length).toBe(4)
  // Inspection and proposal reuse the same preview; the two reviews send
  // distinct before/after comparisons.
  expect(jpegs[1]).toBe(jpegs[0])
  expect(jpegs[2]).not.toBe(jpegs[0])
  expect(jpegs[3]).not.toBe(jpegs[2])
  // The assistant panel fits its column without horizontal overflow.
  const overflow = await page.locator('.assistant').evaluate(el => el.scrollWidth - el.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  // Nothing was previewed or committed while the model was working.
  await expect.poll(() => pixels(page)).toBe(baseline)
  await expect(button(page, 'Undo')).toBeDisabled()
  await button(page, 'Preview').click()
  await expect.poll(() => pixels(page)).not.toBe(baseline)
  const previewed = await pixels(page)
  await expect(button(page, 'Undo')).toBeDisabled()
  await button(page, 'Apply').click()
  await expect.poll(() => pixels(page)).toBe(previewed)
  await button(page, 'Undo suggestion').click()
  await expect.poll(() => pixels(page)).toBe(baseline)
  await expect(button(page, 'Undo')).toBeDisabled()
})

test('edits stay with their photo across batch navigation and a reload', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').first().setInputFiles(['tests/fixtures/thumb.png', 'tests/fixtures/ramp.dng'])
  await expect(page.locator('.statusbar [role=status]')).toContainText('1200')
  await button(page, 'Enhance').click()
  await expect(button(page, 'Undo')).toBeEnabled()
  await button(page, 'Next photo').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('192')
  await expect(button(page, 'Undo')).toBeDisabled()
  await button(page, 'Previous photo').click()
  await expect(button(page, 'Undo')).toBeEnabled()
  await button(page, 'Back').click()
  await expect(page.getByRole('button', { name: /Reopen thumb.png/ })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /Reopen thumb.png/ }).click()
  await expect(button(page, 'Undo')).toBeEnabled()
})

test('the image and inspector remain reachable on a narrow screen and at the minimum window size', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Open Camera sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  for (const [width, height] of [[390, 844], [680, 520], [1180, 780]]) {
    await page.setViewportSize({ width, height })
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      photo: document.querySelector('.bench canvas')!.getBoundingClientRect().height,
      panel: document.querySelector('.inspector')!.getBoundingClientRect().height,
    }))
    expect(layout.overflow).toBeLessThanOrEqual(1)
    expect(layout.photo).toBeGreaterThan(80)
    expect(layout.panel).toBeGreaterThan(150)
    await button(page, 'Adjust').click()
    await page.getByRole('tab', { name: /Light/ }).click()
    await expect(page.getByRole('tab', { name: /Light/ })).toHaveAttribute('aria-selected', 'true')
  }
})
