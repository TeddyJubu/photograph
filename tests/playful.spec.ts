import { expect, test, type Page } from '@playwright/test'
import { bundleIIFE } from './parity/harness'

function button(page: Page, name: string | RegExp) {
  return page.getByRole('button', { name, exact: typeof name === 'string' })
}

test('the lamp plays in the real viewer, not just the isolated Three scene', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 780 })
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  const host = page.locator('.mat-host')
  const slip = host.locator('.playful-slip')
  await button(page, 'Enhance').click()
  await expect(slip).toContainText('EV')
  await expect(host.locator('canvas.playful-canvas')).toBeVisible()
  await expect(slip).toHaveCSS('opacity', '1')
  await page.screenshot({ path: 'test-results/lamp-enhance.png' })
  await button(page, 'Undo').click()
  await expect(slip).toBeHidden()
  await button(page, 'Assistant').click()
  // The new card appears directly under the pointer. That is not a preview.
  await button(page, 'Auto-balance offline').click()
  await expect(host).toHaveAttribute('data-playful', 'bench-wait')
  await expect(host).toHaveAttribute('data-playful', 'bench-write')
  await expect(button(page, 'Undo')).toBeDisabled()
  await button(page, 'Preview').click()
  await expect(slip).toContainText('Preview')
  await expect(button(page, 'Undo')).toBeDisabled()
  await expect(slip).toHaveCSS('opacity', '1')
  await page.screenshot({ path: 'test-results/lamp-preview.png' })
  await button(page, 'Apply').click()
  await expect(slip).toContainText('Exposure')
  await expect(slip).not.toContainText('Preview')
  await expect(button(page, 'Undo')).toBeEnabled()
  await expect(slip).toBeHidden()
  await expect(host).not.toHaveAttribute('data-playful')
})

test('first Preview works before Three loads and stays visible when the camera arrives', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 780 })
  let release!: () => void
  const loading = new Promise<void>(resolve => { release = resolve })
  await page.route('**/assets/three*.js', async route => {
    await loading
    await route.continue()
  })
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await button(page, 'Assistant').click()
  const slip = page.locator('.playful-slip')
  const lamp = page.locator('canvas.playful-canvas')
  try {
    await button(page, 'Auto-balance offline').click()
    await button(page, 'Preview').click()
    await expect(slip).toBeVisible()
    await expect(slip).toContainText('Preview')
    await expect(slip).toContainText('EV')
    await expect(lamp).toHaveCount(0)
  } finally {
    release()
  }
  await expect(lamp).toBeVisible()
  await expect(slip).toBeVisible()
  await expect(button(page, 'Undo')).toBeDisabled()
  await page.mouse.move(30, 200)
  await expect(slip).toBeHidden()
  await button(page, 'Adjust').click()
  await page.getByRole('tab', { name: 'Looks', exact: true }).click()
  await button(page, 'Pacific 160').click()
  await expect(slip).toContainText('Pacific 160')
  await expect(button(page, 'Undo')).toBeEnabled()
  await page.keyboard.press('d')
  await expect(page.locator('.mat.darkroom')).toBeVisible()
  await expect(slip).toHaveCSS('color', 'rgb(244, 242, 238)')
  await page.screenshot({ path: 'test-results/lamp-darkroom.png' })
})

test('playful setting off prevents three chunk load and disables 3D canvas', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('photograph.playful', 'off')
  })
  const requests: string[] = []
  page.on('request', req => requests.push(req.url()))
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')

  await button(page, 'Assistant').click()
  await button(page, 'Assistant settings').click()
  const toggle = page.getByRole('switch', { name: 'Playful edits' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')

  await button(page, 'Back to chat').click()
  await button(page, 'Balance light and color on this device').click()
  await button(page, 'Apply').click()
  await expect(page.locator('.playful-stage canvas')).toHaveCount(0)

  const threeRequests = requests.filter(url => /three|playful/i.test(url))
  expect(threeRequests).toEqual([])
})

test('prefers-reduced-motion keeps CSS fallback and skips three chunk load', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const requests: string[] = []
  page.on('request', req => requests.push(req.url()))

  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')

  await button(page, 'Assistant').click()
  await button(page, 'Balance light and color on this device').click()
  await button(page, 'Apply').click()
  await expect(page.locator('.playful-stage canvas')).toHaveCount(0)

  const threeRequests = requests.filter(url => /three|playful/i.test(url))
  expect(threeRequests).toEqual([])
})

test('Escape still returns home while a playful edit animation plays', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')

  await button(page, 'Assistant').click()
  await button(page, 'Balance light and color on this device').click()
  await button(page, 'Apply').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.welcome')).toBeVisible()
})

test('narrow viewport suspends 3D stage gracefully without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 })
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')

  await button(page, 'Assistant').click()
  await button(page, 'Balance light and color on this device').click()
  await button(page, 'Apply').click()
  await expect(page.locator('.playful-stage canvas')).toHaveCount(0)

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
})

test('playful setting persists across reload and card preview does not commit', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')

  await button(page, 'Assistant').click()
  await button(page, 'Assistant settings').click()
  await page.getByRole('switch', { name: 'Playful edits' }).click()
  await page.reload()

  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  await button(page, 'Assistant').click()
  await button(page, 'Assistant settings').click()
  await expect(page.getByRole('switch', { name: 'Playful edits' })).toHaveAttribute('aria-checked', 'false')

  await button(page, 'Back to chat').click()
  await button(page, 'Balance light and color on this device').click()
  await button(page, 'Preview').click()
  await expect(button(page, 'Undo')).toBeDisabled()
  await button(page, 'Apply').click()
  await expect(button(page, 'Undo')).toBeEnabled()
})

test('3D stage renders the lamp in its key poses, then recovers from context loss', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', err => errors.push(String(err)))
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  const remote: string[] = []
  page.on('request', req => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith('http://127.0.0.1:1421/')) remote.push(req.url())
  })

  await page.setViewportSize({ width: 920, height: 640 })
  await page.setContent(`
    <!doctype html>
    <html>
      <body style="margin:0;background:#e4e2dd;display:grid;place-items:center;height:100vh;width:100vw;">
        <div id="host" style="position:relative;width:860px;height:600px;background:#e4e2dd;">
          <div id="photo" style="position:absolute;left:28px;top:36px;width:804px;height:528px;background:linear-gradient(135deg,#355070,#6d597a,#b56576);box-shadow:0 10px 30px rgba(0,0,0,0.2);"></div>
          <div id="overlay" style="position:absolute;inset:0;pointer-events:none;"></div>
        </div>
      </body>
    </html>
  `)

  const code = await bundleIIFE('tests/playful-lab.ts', 'PlayfulLab')

  await page.addScriptTag({ content: code })

  const metrics = await page.evaluate(async () => {
    const Lab = (window as unknown as { PlayfulLab: typeof import('./playful-lab') }).PlayfulLab

    const palette = { name: 'light' as const }

    let lostCount = 0
    let restoredCount = 0
    const backend = Lab.createStageRendererWithThree(Lab.THREE, {
      palette,
      onContextLost: () => { lostCount++ },
      onContextRestored: () => { restoredCount++ },
    })

    const canvas = backend.canvas!
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;'
    document.getElementById('overlay')!.appendChild(canvas)

    const rect = {
      width: 860,
      height: 600,
      photo: { left: 28, top: 36, width: 804, height: 528 },
    }
    backend.resize(rect, 1)

    const director = Lab.createPlayfulDirector({
      raf: () => 0,
      cancelRaf: () => {},
      initialEnabled: true,
      initialReducedMotion: false,
      onPersistEnabled: () => {},
    })

    const sampleNonEmpty = () => {
      const gl = canvas.getContext('webgl2')!
      const px = new Uint8Array(canvas.width * canvas.height * 4)
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px)
      let nonZero = 0
      for (let i = 3; i < px.length; i += 16) if (px[i] > 16) nonZero++
      return nonZero
    }

    const shots: Record<string, number> = {}

    ;(window as unknown as { __playfulShot?: (name: string) => number }).__playfulShot = (name: string) => {
      director.setRun(null)
      director.step(300)
      director.cancelCue()
      director.cancel()
      director.step(900)
      if (name === 'rise') {
        director.playEdit(Lab.tokensForDelta({ exposure: 1.2 }))
        director.step(120)
      } else if (name === 'nod') {
        director.playEdit(Lab.tokensForDelta({ exposure: 1.2 }))
        director.step(670)
      } else if (name === 'cue') {
        director.cue(Lab.tokensForDelta({ temp: -55 }))
        director.step(300)
      } else if (name === 'inspect') {
        director.setRun({ stage: 'wait', label: 'Studying', started: Date.now(), target: { u: 0.62, v: 0.42 }, selectionKind: 'object' })
        director.step(400)
      } else if (name === 'write') {
        director.setRun({ stage: 'write', label: 'Writing', started: Date.now() })
        director.step(400)
      } else if (name === 'ring') {
        director.playSelect({ u: 0.5, v: 0.5 })
        director.step(300)
      }
      backend.render(director.getSnapshot(), rect)
      return sampleNonEmpty()
    }

    ;(window as unknown as { __playfulContextTest?: () => Promise<{ contextLostOk: boolean; contextRestoredOk: boolean; hasExt: boolean; error: number }> }).__playfulContextTest = async () => {
      const gl = canvas.getContext('webgl2')!
      const ext = gl.getExtension('WEBGL_lose_context')
      let contextLostOk = false
      let contextRestoredOk = false
      if (ext) {
        const lostPromise = new Promise<void>(resolve => canvas.addEventListener('webglcontextlost', () => resolve(), { once: true }))
        ext.loseContext()
        await lostPromise
        contextLostOk = lostCount === 1 && !backend.ready
        const restorePromise = new Promise<void>(resolve => canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true }))
        await new Promise<void>(resolve => setTimeout(resolve, 0))
        ext.restoreContext()
        await restorePromise
        contextRestoredOk = restoredCount === 1 && backend.ready
        backend.render(director.getSnapshot(), rect)
      }
      const error = gl.getError()
      director.destroy()
      backend.dispose(true)
      return { contextLostOk, contextRestoredOk, hasExt: !!ext, error }
    }
    return { shots }
  })

  for (const name of ['rise', 'nod', 'cue', 'inspect', 'write', 'ring']) {
    const count = await page.evaluate(n => (window as unknown as { __playfulShot?: (s: string) => number }).__playfulShot?.(n), name)
    metrics.shots[name] = count ?? 0
    await page.screenshot({ path: `test-results/lamp-${name}.png` })
  }
  const preRestoreErrors = [...errors]
  const ctxResult = await page.evaluate(() => (window as unknown as { __playfulContextTest?: () => Promise<{ contextLostOk: boolean; contextRestoredOk: boolean; hasExt: boolean; error: number }> }).__playfulContextTest!())
  const postRestoreErrors = errors.slice(preRestoreErrors.length)

  expect(remote).toEqual([])
  expect(preRestoreErrors, `pre-restore errors`).toEqual([])
  expect(postRestoreErrors, `post-restore errors (${postRestoreErrors.length})`).toEqual([])
  expect(ctxResult.error).toBe(0)
  for (const [name, count] of Object.entries(metrics.shots)) {
    expect(count, `expected non-empty pixels for ${name}`).toBeGreaterThan(20)
  }
  if (ctxResult.hasExt) {
    expect(ctxResult.contextLostOk).toBe(true)
    expect(ctxResult.contextRestoredOk).toBe(true)
  }
})

test('lamp rests on a compact shelf in dark theme at actual pixels', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 780 })
  await page.goto('/')
  await button(page, 'Open Beach sample').click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')

  await page.getByLabel('Dark', { exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await button(page, '100%').click()

  await button(page, 'Assistant').click()
  await button(page, 'Assistant settings').click()
  await button(page, 'Preview animation').click()

  const host = page.locator('.mat-host')
  await expect(host).toHaveAttribute('data-compact')
  await expect(host).toHaveAttribute('data-playful', 'bench-wait')
  await expect(host.locator('canvas.playful-canvas')).toBeVisible()
  await expect(host.locator('.playful-slip')).toContainText('Preview animation')
  await page.screenshot({ path: 'test-results/lamp-compact.png' })
})
