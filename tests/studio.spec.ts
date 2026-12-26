import { mkdir } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function openStudio(page: Page) {
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  await page.getByRole('tab', { name: 'Assistant' }).click()
}

function photoPixels(page: Page) {
  return page.locator('.bench canvas[role=img]').evaluate((canvas: HTMLCanvasElement) => {
    const { width, height } = canvas
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
    let hash = 0
    for (let i = 0; i < pixels.length; i += 452) hash = Math.imul(hash, 31) + pixels[i] | 0
    return hash
  })
}

async function renderedThumbs(rows: Locator) {
  const images = rows.locator('img')
  await expect(images).toHaveCount(3)
  await expect.poll(() => images.evaluateAll(nodes => nodes.every(node => {
    const image = node as HTMLImageElement
    return image.complete && image.naturalWidth > 0 && image.src.startsWith('data:image/jpeg')
  }))).toBe(true)
  return images.evaluateAll(nodes => nodes.map(node => (node as HTMLImageElement).src))
}

test('real local looks refresh, preview without committing, and apply exactly one undoable edit', async ({ page }) => {
  const blocked: string[] = []
  await page.route('**/*', route => {
    const req = route.request()
    if (new URL(req.url()).hostname === '127.0.0.1' && req.method() === 'GET') return route.continue()
    blocked.push(`${req.method()} ${req.url()}`)
    return route.abort()
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await openStudio(page)
  const rows = page.getByRole('group', { name: 'Look previews' })
  const originalThumbs = await renderedThumbs(rows)
  expect(new Set(originalThumbs).size).toBe(3)
  await button(page, 'Show different looks').click()
  await expect(rows.getByRole('button', { name: /Pacific 160/ })).toHaveCount(0)
  const refreshedThumbs = await renderedThumbs(rows)
  expect(refreshedThumbs.every(thumb => !originalThumbs.includes(thumb))).toBe(true)
  const look = rows.getByRole('button', { name: /Ashgrove 100/ })
  const preview = page.getByRole('group', { name: 'Local preview' })
  const undo = button(page, 'Undo')
  const original = await photoPixels(page)

  await look.click()
  await expect(look).toHaveAttribute('aria-pressed', 'true')
  await expect(preview).toContainText('Ashgrove 100')
  await expect(undo).toBeDisabled()
  await expect.poll(() => photoPixels(page)).not.toBe(original)
  const edited = await photoPixels(page)

  await preview.getByRole('button', { name: 'Cancel' }).click()
  await expect(preview).toHaveCount(0)
  await expect(look).toHaveAttribute('aria-pressed', 'false')
  await expect(undo).toBeDisabled()
  await expect.poll(() => photoPixels(page)).toBe(original)

  await look.click()
  await expect.poll(() => photoPixels(page)).toBe(edited)
  await preview.getByRole('button', { name: 'Apply' }).click()
  await expect(preview).toHaveCount(0)
  await expect(undo).toBeEnabled()
  await expect.poll(() => photoPixels(page)).toBe(edited)
  await undo.click()
  await expect(undo).toBeDisabled()
  await expect(button(page, 'Redo')).toBeEnabled()
  await expect.poll(() => photoPixels(page)).toBe(original)
  expect(blocked).toEqual([])
})

for (const [width, height] of [[390, 844], [680, 520], [1280, 900]]) {
  test(`Studio actions and photo remain reachable at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openStudio(page)
    const header = page.locator('.studio-header')
    const rail = page.getByRole('navigation', { name: 'Editing tools' })
    const thread = page.locator('.assistant-thread')
    await expect(header.getByRole('button', { name: 'Export' })).toBeInViewport({ ratio: 1 })
    await header.getByRole('button', { name: 'Compare' }).click()
    await expect(header.getByRole('button', { name: 'Compare' })).toHaveAttribute('aria-pressed', 'true')
    await header.getByRole('button', { name: 'Compare' }).click()

    await rail.getByRole('button', { name: 'Focus mode' }).click()
    await expect(page.getByRole('complementary', { name: 'Edit photo' })).toBeHidden()
    await rail.getByRole('button', { name: 'Focus mode' }).click()
    await button(page, 'Assistant settings').click()
    await expect(page.getByRole('switch', { name: 'Playful edits' })).toBeVisible()
    await button(page, 'Back to chat').click()
    await expect(page.getByRole('textbox', { name: 'Message the assistant' })).toBeInViewport({ ratio: 1 })

    const look = page.getByRole('group', { name: 'Look previews' }).getByRole('button', { name: /Teal Hour/ })
    await look.click()
    const cancel = page.getByRole('group', { name: 'Local preview' }).getByRole('button', { name: 'Cancel' })
    await expect(cancel).toBeInViewport({ ratio: 1 })
    await cancel.click()

    const status = page.getByRole('toolbar', { name: 'Photo status' })
    const rating = status.getByRole('button', { name: '5 stars', exact: true })
    await rating.click()
    await expect(rating).toHaveAttribute('aria-pressed', 'true')
    const filmstrip = button(page, 'Toggle filmstrip')
    if (await filmstrip.getAttribute('aria-pressed') !== 'true') await filmstrip.click()
    await expect(page.getByRole('region', { name: 'Photos and culling' })).toBeInViewport()
    await expect.poll(async () => (await page.locator('.bench canvas[role=img]').boundingBox())?.height ?? 0).toBeGreaterThan(70)

    await expect.poll(() => thread.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    const frame = await page.evaluate(() => ({
      horizontal: document.documentElement.scrollWidth - innerWidth,
      inspectorBottom: document.querySelector('.inspector')!.getBoundingClientRect().bottom,
    }))
    expect(frame.horizontal).toBeLessThanOrEqual(1)
    expect(frame.inspectorBottom).toBeLessThanOrEqual(height + 1)

    for (const theme of ['Light', 'Dark']) {
      await header.getByRole('radio', { name: theme }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      if (process.env.PHOTOGRAPH_STUDIO_SCREENSHOTS === '1') {
        await mkdir('qa-artifacts/studio', { recursive: true })
        await page.getByText('Suggested looks', { exact: true }).scrollIntoViewIfNeeded()
        await page.screenshot({ path: `qa-artifacts/studio/${width}x${height}-${theme.toLowerCase()}.png` })
      }
    }
  })
}
