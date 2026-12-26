import { expect, test, type Page } from '@playwright/test'
import {
  makeSyntheticDng,
  STRESS_FILENAME,
  STRESS_HEIGHT,
  STRESS_WIDTH,
} from './fixtures/sensor'

const stressEnabled = process.env.PHOTOGRAPH_STRESS === '1'
const OPEN_TIMEOUT = 120_000

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

function photoCanvas(page: Page) {
  return page.locator('.bench canvas[role=img]')
}

function canvasHash(page: Page) {
  return photoCanvas(page).evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Photo canvas has no 2D context.')
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data
    let hash = 2166136261
    for (let i = 0; i < data.length; i += 97) hash = Math.imul(hash ^ data[i], 16777619)
    return hash >>> 0
  })
}

function canvasStats(page: Page) {
  return photoCanvas(page).evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Photo canvas has no 2D context.')
    const { width, height } = canvas
    const data = context.getImageData(0, 0, width, height).data
    const step = Math.max(1, Math.floor(Math.min(width, height) / 160))
    let count = 0
    let sum = 0
    let sumSq = 0
    let min = 255
    let max = 0
    let alphaMin = 255
    let leftSum = 0
    let leftCount = 0
    let rightSum = 0
    let rightCount = 0
    const levels = new Set<number>()
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const i = (y * width + x) * 4
        const luma = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])
        count++
        sum += luma
        sumSq += luma * luma
        if (luma < min) min = luma
        if (luma > max) max = luma
        if (data[i + 3] < alphaMin) alphaMin = data[i + 3]
        levels.add(luma)
        if (x < width / 4) {
          leftSum += luma
          leftCount++
        } else if (x >= width * 3 / 4) {
          rightSum += luma
          rightCount++
        }
      }
    }
    const mean = sum / Math.max(1, count)
    return {
      width,
      height,
      count,
      min,
      max,
      mean,
      alphaMin,
      levels: levels.size,
      deviation: Math.sqrt(Math.max(0, sumSq / Math.max(1, count) - mean * mean)),
      left: leftSum / Math.max(1, leftCount),
      right: rightSum / Math.max(1, rightCount),
    }
  })
}

test.describe('full-size synthetic RAW stress', () => {
  test.skip(!stressEnabled, 'Set PHOTOGRAPH_STRESS=1 to run the 6000 x 4000 RAW stress test.')

  test('opens a 6000x4000 synthetic DNG as RAW, edits it, and returns home', async ({ page, browserName }) => {
    test.skip(browserName !== 'webkit', 'The full-size RAW stress test runs only in WebKit.')
    test.setTimeout(180_000)

    const wasm: string[] = []
    const external: string[] = []
    const pageErrors: string[] = []
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.pathname.endsWith('.wasm')) wasm.push(url.pathname)
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '127.0.0.1') {
        external.push(url.href)
      }
    })
    page.on('pageerror', error => pageErrors.push(error.message))

    const dng = makeSyntheticDng(STRESS_WIDTH, STRESS_HEIGHT)
    await page.goto('/')
    await expect(button(page, 'Open photos')).toBeVisible()

    await page.locator('.app > input[type=file]').first().setInputFiles({
      name: STRESS_FILENAME,
      mimeType: 'image/x-adobe-dng',
      buffer: dng,
    })

    const status = page.locator('.statusbar [role=status]')
    await expect(status).toContainText(`${STRESS_WIDTH} × ${STRESS_HEIGHT} · RAW`, { timeout: OPEN_TIMEOUT })
    await expect(status).not.toContainText('Camera preview only')
    expect(wasm).toContain('/lib/flashraw/flashraw_simd.wasm')

    const canvas = photoCanvas(page)
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('aria-label', STRESS_FILENAME)

    const initial = await canvasStats(page)
    expect(initial.width).toBeGreaterThan(200)
    expect(initial.height).toBeGreaterThan(200)
    expect(initial.width / initial.height).toBeCloseTo(STRESS_WIDTH / STRESS_HEIGHT, 2)
    expect(initial.alphaMin).toBe(255)
    expect(initial.levels).toBeGreaterThan(32)
    expect(initial.max - initial.min).toBeGreaterThan(64)
    expect(initial.deviation).toBeGreaterThan(20)
    expect(initial.right - initial.left).toBeGreaterThan(30)

    const before = await canvasHash(page)
    await button(page, 'Enhance').click()
    await expect(button(page, 'Undo')).toBeEnabled()
    await expect(page.locator('.studio-file .studio-badge')).toBeVisible()
    await expect.poll(() => canvasHash(page), { timeout: 60_000 }).not.toBe(before)
    await expect(status).toContainText(`${STRESS_WIDTH} × ${STRESS_HEIGHT} · RAW`)
    await expect(status).not.toContainText('Camera preview only')

    await button(page, 'Back').click()
    await expect(page.locator('.welcome')).toBeVisible()
    await expect(button(page, 'Open photos')).toBeVisible()
    await expect(page.locator('.bench canvas[role=img]')).toHaveCount(0)
    expect(external).toEqual([])
    expect(pageErrors).toEqual([])
  })
})
