import { expect, test } from '@playwright/test'
import { bundleIIFE, openLegacy } from './harness'
import type * as Runner from './delivery-runner'

declare const Delivery: typeof Runner

test('offline export layouts, encoded dimensions and EXIF privacy', async ({ page }) => {
  const { blocked } = await openLegacy(page)
  await page.addScriptTag({ content: await bundleIIFE('tests/parity/delivery-runner.ts', 'Delivery') })
  expect(await page.evaluate(() => Delivery.checkDelivery())).toBe(true)
  expect(blocked).toEqual([])
})

test('WebKit can decode a recorded history replay', async ({ page }) => {
  await page.goto('/')
  await page.addScriptTag({ content: await bundleIIFE('tests/parity/delivery-runner.ts', 'Delivery') })
  const result = await page.evaluate(() => Delivery.checkReplay())
  expect(result.type).toMatch(/^video\/mp4/)
  expect([result.width, result.height]).toEqual([192, 128])
})
