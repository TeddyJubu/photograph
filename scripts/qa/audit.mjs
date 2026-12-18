// Scenario + viewport audit through Browserbase.
//
//   QA_URL=https://<tunnel> node scripts/qa/audit.mjs
//
// Optional env:
//   QA_SIZES="phone:390x844,tablet:768x1024,desktop:1440x900"
//   QA_SCENARIOS="home,editor,pro,assistant,export"
//   QA_THEMES="light,dark"
//   QA_PREFIX="audit"
import { withBrowser, writeReport } from './lib.mjs'

const base = process.env.QA_URL
if (!base) {
  console.error('Set QA_URL to the public app URL.')
  process.exit(1)
}

const sizes = (process.env.QA_SIZES || 'phone:390x844,tablet:768x1024,desktop:1440x900')
  .split(',').map(part => {
    const [name, dims] = part.split(':')
    const [width, height] = dims.split('x').map(Number)
    return { name, width, height }
  })
const scenarios = (process.env.QA_SCENARIOS || 'home,editor,pro,assistant,export').split(',')
const themes = (process.env.QA_THEMES || 'light,dark').split(',')
const prefix = process.env.QA_PREFIX || 'audit'

const inspect = () => {
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    const s = getComputedStyle(el)
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05
  }
  const name = (el) => {
    const aria = el.getAttribute('aria-label') || ''
    const labelled = el.getAttribute('aria-labelledby')
    const byId = labelled ? labelled.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ') : ''
    const text = (el.innerText || el.textContent || '').trim()
    return (aria || byId || text || el.getAttribute('title') || '').trim()
  }
  const scrollableAncestor = (el) => {
    let node = el.parentElement
    while (node && node !== document.body && node !== document.documentElement) {
      const s = getComputedStyle(node)
      if (/(auto|scroll)/.test(s.overflowX + s.overflowY)) return node
      node = node.parentElement
    }
    return null
  }
  const all = Array.from(document.querySelectorAll('body *')).filter(visible)
  const overflowX = document.documentElement.scrollWidth - window.innerWidth
  const outside = []
  const clippedText = []
  const tinyTargets = []
  const unlabeled = []
  for (const el of all) {
    const r = el.getBoundingClientRect()
    if ((r.right > window.innerWidth + 1 || r.left < -1) && !scrollableAncestor(el)) {
      outside.push({ tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 60), left: Math.round(r.left), right: Math.round(r.right) })
    }
    const s = getComputedStyle(el)
    if (el.children.length === 0 && (el.textContent || '').trim().length > 2
      && el.scrollWidth > el.clientWidth + 1 && s.overflow !== 'visible' && s.textOverflow !== 'ellipsis') {
      clippedText.push({ tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 60), text: (el.textContent || '').trim().slice(0, 40) })
    }
    if (el.matches('button, [role=button], [role=tab], [role=slider], input:not([type=hidden]), select, a[href]')) {
      if (r.width < 24 || r.height < 24) {
        tinyTargets.push({ tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 60), label: name(el).slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) })
      }
      if (!name(el)) {
        unlabeled.push({ tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 60) })
      }
    }
  }
  const images = Array.from(document.querySelectorAll('img')).filter(visible).flatMap(img => {
    const issues = []
    if (!img.hasAttribute('alt')) issues.push('alt')
    if (!img.getAttribute('width') || !img.getAttribute('height')) issues.push('dimensions')
    return issues.length ? [{ src: img.getAttribute('src')?.slice(0, 60), issues }] : []
  })
  return { overflowX, outside: outside.slice(0, 12), clippedText: clippedText.slice(0, 12), tinyTargets: tinyTargets.slice(0, 16), unlabeled: unlabeled.slice(0, 12), images }
}

const report = []
for (const size of sizes) {
  for (const theme of themes) {
    const issues = []
    const shots = []
    await withBrowser({ ...size, prefix: `${prefix}-${size.name}-${theme}`, outDir: 'qa-artifacts' }, async ({ page, shot, consoleErrors }) => {
      await page.addInitScript(value => {
        try { localStorage.setItem('photograph.theme', value) } catch {}
      }, theme)
      await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 })
      await page.getByRole('button', { name: 'Open Photos' }).waitFor({ timeout: 30000 })
      await page.waitForTimeout(300)

      if (scenarios.includes('home')) {
        shots.push(await shot('home', { fullPage: true }))
        issues.push({ scenario: 'home', ...(await page.evaluate(inspect)) })
      }
      if (scenarios.some(s => s !== 'home')) {
        await page.getByRole('button', { name: 'Open Beach sample' }).click()
        await page.locator('.bench canvas[role=img]').waitFor({ timeout: 30000 })
        await page.waitForTimeout(400)
      }
      if (scenarios.includes('editor')) {
        shots.push(await shot('editor-looks'))
        for (const tab of ['Light', 'Color', 'Crop', 'Finish']) {
          await page.getByRole('tab', { name: new RegExp(tab) }).click()
          await page.waitForTimeout(150)
          shots.push(await shot(`editor-${tab.toLowerCase()}`))
        }
        issues.push({ scenario: 'editor', ...(await page.evaluate(inspect)) })
      }
      if (scenarios.includes('pro')) {
        await page.getByRole('button', { name: 'Pro', exact: true }).click()
        await page.waitForTimeout(500)
        shots.push(await shot('pro-masks'))
        for (const tab of ['Color', 'Curve', 'History']) {
          await page.getByRole('tab', { name: tab, exact: true }).click()
          await page.waitForTimeout(200)
          shots.push(await shot(`pro-${tab.toLowerCase()}`))
        }
        issues.push({ scenario: 'pro', ...(await page.evaluate(inspect)) })
        await page.getByRole('tab', { name: 'Masks', exact: true }).click()
      }
      if (scenarios.includes('assistant')) {
        await page.getByRole('button', { name: 'Assistant', exact: true }).click()
        await page.waitForTimeout(500)
        shots.push(await shot('assistant'))
        issues.push({ scenario: 'assistant', ...(await page.evaluate(inspect)) })
      }
      if (scenarios.includes('export')) {
        await page.getByRole('button', { name: /Export/ }).first().click()
        await page.locator('dialog.export-sheet[open]').waitFor({ timeout: 10000 })
        await page.waitForTimeout(400)
        shots.push(await shot('export'))
        issues.push({ scenario: 'export', ...(await page.evaluate(inspect)) })
      }
      report.push({ size: size.name, width: size.width, height: size.height, theme, shots, consoleErrors, issues })
    })
  }
}
const file = await writeReport(`${prefix}.json`, report)
console.log(file)
