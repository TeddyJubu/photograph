// Wall-clock profile of the real editor workflows in WebKit (same engine as
// the Tauri WKWebView). Timings are taken inside the page so Playwright's
// file-transfer overhead is excluded. Results: bench/profile-results.json
import { existsSync, writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { makeSyntheticDng, STRESS_HEIGHT, STRESS_WIDTH } from '../tests/fixtures/sensor'

const RUNS = Number(process.env.PROFILE_RUNS ?? 3)
const results: Record<string, unknown> = {}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]

// rAF recorder: frame gaps while a gesture runs.
async function installFrameRecorder(page: Page) {
  await page.addInitScript(() => {
    const w = window as any
    w.__frames = []; w.__rec = false
    const loop = (t: number) => { if (w.__rec) w.__frames.push(t); requestAnimationFrame(loop) }
    requestAnimationFrame(loop)
    // Main-thread cost of the usual suspects (sync calls only; toBlob is
    // timed from call to callback, so it includes off-thread encode).
    w.__cost = {}
    const add = (k: string, ms: number) => { const c = (w.__cost[k] ??= { calls: 0, ms: 0 }); c.calls++; c.ms += ms }
    const wrap = (proto: any, name: string, label: string) => {
      const orig = proto?.[name]; if (!orig) return
      proto[name] = function (...a: any[]) { const t = performance.now(); try { return orig.apply(this, a) } finally { add(label, performance.now() - t) } }
    }
    for (const P of [WebGLRenderingContext.prototype, (window as any).WebGL2RenderingContext?.prototype]) {
      wrap(P, 'readPixels', 'gl.readPixels'); wrap(P, 'texImage2D', 'gl.texImage2D'); wrap(P, 'texSubImage2D', 'gl.texSubImage2D')
      wrap(P, 'drawArrays', 'gl.drawArrays'); wrap(P, 'finish', 'gl.finish')
    }
    for (const P of [CanvasRenderingContext2D.prototype, (window as any).OffscreenCanvasRenderingContext2D?.prototype]) {
      wrap(P, 'drawImage', '2d.drawImage'); wrap(P, 'getImageData', '2d.getImageData'); wrap(P, 'putImageData', '2d.putImageData')
    }
    const tb = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback, ...r: any[]) { const t = performance.now(); return tb.call(this, b => { add('canvas.toBlob(async)', performance.now() - t); cb(b) }, ...r) }
    const cb = (window as any).OffscreenCanvas?.prototype.convertToBlob
    if (cb) (window as any).OffscreenCanvas.prototype.convertToBlob = async function (...r: any[]) { const t = performance.now(); try { return await cb.apply(this, r) } finally { add('offscreen.convertToBlob(async)', performance.now() - t) } }
  })
}
const resetCost = (page: Page) => page.evaluate(() => { (window as any).__cost = {} })
const readCost = (page: Page) => page.evaluate(() => Object.fromEntries(Object.entries((window as any).__cost as Record<string, { calls: number; ms: number }>)
  .sort((a, b) => b[1].ms - a[1].ms).map(([k, v]) => [k, { calls: v.calls, ms: Math.round(v.ms), per_call: +(v.ms / v.calls).toFixed(2) }])))
const startFrames = (page: Page) => page.evaluate(() => { const w = window as any; w.__frames = []; w.__rec = true })
async function stopFrames(page: Page) {
  const t: number[] = await page.evaluate(() => { const w = window as any; w.__rec = false; return w.__frames })
  const gaps = t.slice(1).map((v, i) => v - t[i])
  return {
    frames: t.length,
    p50: +median(gaps).toFixed(1),
    p95: +pct(gaps, 0.95).toFixed(1),
    max: +Math.max(...gaps).toFixed(1),
    stutters_over_50ms: gaps.filter(g => g > 50).length,
  }
}

// Hand a pre-fetched File to the app's input and time until `doneSelector`
// contains `doneText`. Clock starts at dispatch, not at transfer.
async function timedOpen(page: Page, url: string, name: string, type: string, doneText: string) {
  return page.evaluate(async ({ url, name, type, doneText }) => {
    const blob = await (await fetch(url)).blob()
    const data = new DataTransfer()
    data.items.add(new File([blob], name, { type }))
    const input = document.querySelector<HTMLInputElement>('.app > input[type=file]')!
    input.files = data.files
    const t0 = performance.now()
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await new Promise<void>((resolve, reject) => {
      const stop = setTimeout(() => reject(new Error('open timed out')), 180_000)
      const check = () => {
        // .statusbar: studio redesign; .details: main's editor
        const s = document.querySelector('.statusbar [role=status], .details [role=status]')?.textContent ?? ''
        if (s.includes(doneText)) { clearTimeout(stop); resolve() } else requestAnimationFrame(check)
      }
      check()
    })
    return performance.now() - t0
  }, { url, name, type, doneText })
}

// Cheap strided fingerprint of the photo canvas, polled every frame.
async function timeUntilCanvasChanges(page: Page, action: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as any
    const cv = document.querySelector<HTMLCanvasElement>('.bench canvas[role=img]')!
    w.__hash = () => {
      const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data
      let h = 2166136261
      for (let i = 0; i < d.length; i += 997) h = Math.imul(h ^ d[i], 16777619)
      return h >>> 0
    }
    w.__h0 = w.__hash(); w.__t0 = performance.now()
  })
  await action()
  return page.evaluate(() => new Promise<number>((resolve, reject) => {
    const w = window as any
    const stop = setTimeout(() => reject(new Error('canvas never changed')), 120_000)
    const check = () => { if (w.__hash() !== w.__h0) { clearTimeout(stop); resolve(performance.now() - w.__t0) } else requestAnimationFrame(check) }
    check()
  }))
}

// Resolves once the canvas has not changed for `quietMs`.
async function canvasSettled(page: Page, quietMs = 500) {
  await page.evaluate(q => new Promise<void>(resolve => {
    const w = window as any
    let last = w.__hash(), since = performance.now()
    const check = () => {
      const h = w.__hash()
      if (h !== last) { last = h; since = performance.now() }
      if (performance.now() - since >= q) resolve(); else requestAnimationFrame(check)
    }
    check()
  }), quietMs)
}

async function dragSlider(page: Page, name: string) {
  const slider = page.getByRole('slider', { name }).first()
  if (!(await slider.isVisible())) {
    const names = await page.getByRole('slider').evaluateAll(els => els.map(e => e.getAttribute('aria-label') + ' visible=' + !!(e as HTMLElement).offsetParent))
    throw new Error(`slider "${name}" not visible; sliders: ${names.join(' | ')}`)
  }
  const box = (await slider.boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width / 2, y)
  await page.mouse.down()
  await resetCost(page)
  const t0 = Date.now()
  await startFrames(page)
  for (let i = 0; i < 3; i++) {
    await page.mouse.move(box.x + box.width * 0.9, y, { steps: 30 })
    await page.mouse.move(box.x + box.width * 0.1, y, { steps: 30 })
  }
  await page.mouse.up()
  const frames = await stopFrames(page)
  return { ...frames, drag_ms: Date.now() - t0, main_thread_cost: await readCost(page) }
}

// Serve the 24MP DNG as a static file from the built app: page.route with a
// ~50MB in-memory body hangs WebKit.
test.beforeAll(() => {
  const out = new URL('../dist/__fixture.dng', import.meta.url)
  if (!existsSync(out)) writeFileSync(out, makeSyntheticDng(STRESS_WIDTH, STRESS_HEIGHT))
})

test.beforeEach(async ({ page }) => {
  await installFrameRecorder(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: /^open photos$/i })).toBeVisible()
})

test.afterAll(() => {
  writeFileSync(new URL('./profile-results.json', import.meta.url), JSON.stringify(results, null, 2))
  console.log(JSON.stringify(results, null, 2))
})

test('open 24MP RAW', async ({ page }) => {
  const t: number[] = []
  for (let i = 0; i < RUNS; i++) {
    if (i) { await page.reload(); await expect(page.getByRole('button', { name: /^open photos$/i })).toBeVisible() }
    t.push(await timedOpen(page, '/__fixture.dng', 'synthetic-6000x4000.dng', 'image/x-adobe-dng', 'RAW'))
  }
  results.open_24mp_raw_ms = { median: Math.round(median(t)), runs: t.map(Math.round) }
})

test('open 24MP JPEG', async ({ page }) => {
  // Build the JPEG in-page so no encoder dependency is needed.
  await page.evaluate(async () => {
    const c = new OffscreenCanvas(6000, 4000), x = c.getContext('2d')!
    const g = x.createLinearGradient(0, 0, 6000, 4000)
    g.addColorStop(0, '#203040'); g.addColorStop(0.5, '#c08040'); g.addColorStop(1, '#f0e0c0')
    x.fillStyle = g; x.fillRect(0, 0, 6000, 4000)
    for (let i = 0; i < 4000; i++) { x.fillStyle = `hsl(${i % 360} 50% 50% / .3)`; x.fillRect((i * 7919) % 6000, (i * 104729) % 4000, 80, 80) }
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
    ;(window as any).__jpegUrl = URL.createObjectURL(blob)
  })
  const url = await page.evaluate(() => (window as any).__jpegUrl as string)
  const t: number[] = []
  for (let i = 0; i < RUNS; i++) {
    if (i) await page.getByRole('button', { name: 'Back', exact: true }).click()
    t.push(await timedOpen(page, url, 'big.jpg', 'image/jpeg', '6000 × 4000'))
  }
  results.open_24mp_jpeg_ms = { median: Math.round(median(t)), runs: t.map(Math.round) }
})

test('edit 24MP RAW: sliders, enhance, export', async ({ page }) => {
  await timedOpen(page, '/__fixture.dng', 'synthetic-6000x4000.dng', 'image/x-adobe-dng', 'RAW')
  const adjust = page.getByRole('button', { name: 'Adjust', exact: true })
  if (await adjust.isVisible()) await adjust.click()
  await page.getByRole('tab', { name: /Light/ }).click({ timeout: 15_000 })
  await startFrames(page); await page.waitForTimeout(2000)
  results.idle_frames_control = await stopFrames(page)
  results.drag_brighten = await dragSlider(page, 'Brighten')
  results.drag_contrast = await dragSlider(page, 'Contrast')

  const enhance: number[] = []
  for (let i = 0; i < RUNS; i++) {
    enhance.push(await timeUntilCanvasChanges(page, () => page.getByRole('button', { name: 'Enhance', exact: true }).click()))
    // Enhance paints a first frame, then a refined one. Let it settle before
    // undoing, then wait for the undo, so each run starts from the same image.
    await canvasSettled(page)
    await timeUntilCanvasChanges(page, () => page.keyboard.press('ControlOrMeta+z'))
  }
  results.enhance_ms = { median: Math.round(median(enhance)), runs: enhance.map(Math.round) }

  // dwell = time spent in the sheet before Save (0 = instant click, the worst case).
  for (const dwell of [0, 2000]) {
  const exp: number[] = []
  for (let i = 0; i < RUNS; i++) {
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await page.waitForTimeout(dwell)
    const pending = page.waitForEvent('download', { timeout: 180_000 })
    await resetCost(page)
    // Phase timeline from the sheet's own status text (no app changes needed).
    await page.evaluate(() => {
      const w = window as any; w.__phases = []; const t0 = performance.now()
      let last = ''
      w.__obs?.disconnect()
      w.__obs = new MutationObserver(() => {
        const txt = [...document.querySelectorAll('.export-status')].map(e => e.textContent).join(' ').trim()
        if (txt && txt !== last) { last = txt; w.__phases.push([Math.round(performance.now() - t0), txt.slice(0, 60)]) }
      })
      w.__obs.observe(document.body, { subtree: true, childList: true, characterData: true })
    })
    const t0 = Date.now()
    await page.getByRole('dialog').getByRole('button', { name: /save a copy/i }).click()
    await pending
    exp.push(Date.now() - t0)
    results.export_phases = await page.evaluate(() => (window as any).__phases)
    if (await page.getByRole('dialog').isVisible()) await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  results[dwell ? `export_24mp_jpeg_after_${dwell}ms_ms` : 'export_24mp_jpeg_ms'] =
    { median: Math.round(median(exp)), runs: exp, last_run_cost: await readCost(page) }
  }
})
