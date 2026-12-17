import { expect, test, type Page } from '@playwright/test'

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
  await expect(page.locator('.details [role=status]')).toContainText('×')
  const canvas = page.locator('.bench canvas[role=img]')
  const aspect = () => canvas.evaluate((c: HTMLCanvasElement) => c.width / c.height)
  const original = await aspect()
  await page.getByRole('tab', { name: /Crop/ }).click()
  await button(page, 'Square').click()
  await expect.poll(aspect).toBe(1)
  await page.getByRole('tab', { name: /Finish/ }).click()
  await button(page, 'Frame: Instant').click()
  await expect.poll(aspect).toBeLessThan(0.95)
  const framed = await pixels(page)
  await button(page, 'Pro').click()
  await expect(page.getByRole('complementary', { name: 'Edit photo' })).toContainText(/mask/i)
  await button(page, 'Reset').click()
  await expect.poll(aspect).toBe(original)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => pixels(page)).toBe(framed)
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
  await expect(page.locator('.details [role=status]')).toContainText('×')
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
  await expect(page.locator('.details [role=status]')).toContainText('×')
  const before = await pixels(page)
  await button(page, 'Assistant').click()
  await button(page, 'Suggest adjustments offline').click()
  await button(page, 'Preview').click()
  await expect.poll(() => pixels(page)).not.toBe(before)
  await expect(button(page, 'Undo')).toBeDisabled()
  await button(page, 'Apply').click()
  await button(page, 'Undo suggestion').click()
  await expect.poll(() => pixels(page)).toBe(before)
  await expect(button(page, 'Undo')).toBeDisabled()
  expect(remote).toEqual([])
})

test('edits stay with their photo across batch navigation and a reload', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').first().setInputFiles(['thumb.png', 'tests/fixtures/ramp.dng'])
  await expect(page.locator('.details [role=status]')).toContainText('1200')
  await button(page, 'Enhance').click()
  await expect(button(page, 'Undo')).toBeEnabled()
  await button(page, 'Next photo').click()
  await expect(page.locator('.details [role=status]')).toContainText('192')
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
  await expect(page.locator('.details [role=status]')).toContainText('×')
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
    await page.getByRole('tab', { name: /Light/ }).click()
    await expect(page.getByRole('tab', { name: /Light/ })).toHaveAttribute('aria-selected', 'true')
  }
})
