import { expect, test } from '@playwright/test'

test('offline startup, appearance, and sample preview', async ({ page }) => {
  const external: string[] = []
  await page.route('**/*', route => {
    if (new URL(route.request().url()).hostname === '127.0.0.1') return route.continue()
    external.push(route.request().url())
    return route.abort()
  })
  await page.goto('/')
  await page.getByRole('radio', { name: 'Dark' }).click()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.getByRole('button', { name: 'Open photos' })).toBeVisible()
  await page.getByRole('button', { name: 'Open Beach sample' }).click()
  await expect(page.getByRole('img', { name: 'Beach' })).toBeVisible()
  await page.keyboard.press('d')
  await expect(page.getByRole('button', { name: 'Darkroom Mat' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Open photos' })).toBeVisible()
  expect(external).toEqual([])
})

test('opens a batch on demand, develops a synthetic DNG and recovers from a bad file', async ({ page }) => {
  const wasm: string[] = []
  page.on('request', request => {
    if (request.url().endsWith('.wasm')) wasm.push(new URL(request.url()).pathname)
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Open photos' })).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('ControlOrMeta+o')
  await (await chooser).setFiles(['tests/fixtures/thumb.png', 'tests/fixtures/ramp.dng'])
  await expect(page.locator('.statusbar [role=status]')).toContainText('1200')
  expect(wasm).toEqual([])
  await page.getByRole('button', { name: 'Next photo' }).click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('192', { timeout: 15000 })
  expect(wasm).toEqual(['/lib/flashraw/flashraw_simd.wasm'])
  const [left, right] = await page.evaluate(() => {
    const context = document.querySelector<HTMLCanvasElement>('.bench canvas[role=img]')!.getContext('2d')!
    return [20, 170].map(x => context.getImageData(x, 64, 1, 1).data[1])
  })
  expect(right).toBeGreaterThan(left)
  await page.locator('.app > input[type=file]').first().setInputFiles({
    name: 'broken.nef', mimeType: 'application/octet-stream', buffer: Buffer.from('invalid'),
  })
  await expect(page.getByRole('alert')).toContainText('RAW')
  await page.locator('.app > input[type=file]').first().setInputFiles('tests/fixtures/thumb.png')
  await expect(page.locator('.statusbar [role=status]')).toContainText('1200')
  await expect(page.getByRole('alert')).toHaveCount(0)
})
