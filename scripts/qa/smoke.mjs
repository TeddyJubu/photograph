// Smoke check: home screen at desktop + mobile, then open the editor.
import { withBrowser, writeReport } from './lib.mjs'

const base = process.env.QA_URL
if (!base) {
  console.error('Set QA_URL to the public app URL (e.g. the cloudflared tunnel).')
  process.exit(1)
}

const results = []
for (const size of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
  await withBrowser({ ...size, prefix: `smoke-${size.name}` }, async ({ page, shot, consoleErrors }) => {
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await page.getByRole('button', { name: 'Open Photos' }).waitFor()
    await shot('home', { fullPage: true })
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    await page.getByRole('button', { name: 'Open Beach sample' }).click()
    await page.locator('.bench canvas[role=img]').waitFor({ timeout: 20000 })
    await shot('editor')
    results.push({ size: size.name, overflow, consoleErrors, ok: true })
  })
}
console.log(JSON.stringify(await writeReport('smoke.json', results), null, 2))
