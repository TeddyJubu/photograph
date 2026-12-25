// End-to-end coverage for the Lightroom-style Adjustment Layers and the
// non-destructive editing stack: nested Subtract components, group invert,
// inline rename, off-row visibility, bypass, solo, duplicate/reorder, the
// on-canvas gradient handles, the rubylith mask overlay, persistent history
// scrubbing, virtual copies, and copy & paste settings.
import { expect, test, type Page } from '@playwright/test'

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** A top-bar button (the bar that always stays above the workspace). */
function barButton(page: Page, name: string) {
  return page.locator('.viewer').getByRole('button', { name, exact: true })
}

/** Deterministic sample hash of the developed canvas; null while it is absent. */
function pixels(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.bench canvas[role=img]')
    if (!canvas || !canvas.width) return null
    const x = canvas.getContext('2d')!
    const data = x.getImageData(0, 0, canvas.width, canvas.height).data
    let hash = 0
    for (let i = 0; i < data.length; i += 452) hash = Math.imul(hash, 31) + data[i] | 0
    return hash
  })
}

/** The layer card whose head is exactly `name`. */
function layerCard(page: Page, name: string) {
  return page.locator('.pro-layer-card').filter({
    has: page.locator('.pro-layer-name').filter({ hasText: new RegExp(`^${escapeRe(name)}$`) }),
  })
}

async function selectLayer(page: Page, name: string) {
  await layerCard(page, name).locator('.pro-layer-main').click()
}

/** A Pro-panel button anywhere in the inspector. */
function proButton(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function openBeach(page: Page) {
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open Beach sample' }).click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
}

/** Adds a top-level layer or mask from the Layers add grid. */
async function addLayer(page: Page, name: string) {
  await page.locator('.pro-add').getByRole('button', { name, exact: true }).click()
}

/**
 * Raises the selected layer's Exposure slider by `steps` steps of 0.01 with
 * the keyboard — many keydowns followed by one keyup, so the whole nudge
 * lands as a single undoable history step, exactly like a held key.
 */
async function bumpLayerExposure(page: Page, steps = 25) {
  const thumb = page.locator('.pro-editor').getByRole('slider', { name: 'Exposure' })
  await thumb.focus()
  await page.keyboard.down('ArrowRight')
  for (let i = 1; i < steps; i++) await page.keyboard.down('ArrowRight')
  await page.keyboard.up('ArrowRight')
}

// ---------------------------------------------------------------------------

test('adjustment layers: subtract, invert, rename, overlay, pins, bypass, solo and duplicate', async ({ page }) => {
  test.setTimeout(240_000)
  await openBeach(page)
  const baseline = await pixels(page)

  // The top-bar Layers button opens the Pro panel on the Layers tab.
  await barButton(page, 'Layers').click()
  await expect(page.getByRole('tab', { name: 'Layers' })).toHaveAttribute('aria-selected', 'true')

  // A full-frame adjustment layer with an exposure edit changes the photo.
  await addLayer(page, 'Adjustment')
  await expect(page.locator('.pro-layers-head .pro-count')).toHaveText('1/10')
  await bumpLayerExposure(page)
  await expect.poll(() => pixels(page)).not.toBe(baseline)
  const layered = await pixels(page)

  // Inline rename through the pencil button.
  await proButton(page, 'Rename Adjustment layer').click()
  const nameField = page.getByLabel('Layer name')
  await expect(nameField).toBeVisible()
  await nameField.fill('Bright Base')
  await nameField.press('Enter')
  await expect(layerCard(page, 'Bright Base')).toHaveCount(1)

  // A nested − Subtract radial component cuts a hole out of the layer.
  await selectLayer(page, 'Bright Base')
  await proButton(page, '− Subtract').click()
  await page.getByRole('group', { name: 'Add a mask component' })
    .getByRole('button', { name: 'Radial', exact: true }).click()
  const subRow = page.locator('.pro-comp-row')
    .filter({ has: page.locator('.pro-op-badge', { hasText: '− Sub' }) })
  await expect(subRow).toHaveCount(1)
  await expect(subRow.locator('.pro-comp-name')).toHaveText('Radial gradient')
  await expect.poll(() => pixels(page)).not.toBe(layered)
  const subtracted = await pixels(page)

  // Inverting the group composites in the shader and stays visible as pressed.
  await selectLayer(page, 'Bright Base')
  const invert = proButton(page, 'Invert layer')
  await invert.click()
  await expect(invert).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => pixels(page)).not.toBe(subtracted)
  const inverted = await pixels(page)

  // Live mask overlay: O for rubylith, Shift+O to cycle, O again to turn off.
  await page.keyboard.press('o')
  await expect(page.locator('.overlay-pill')).toContainText('Ruby')
  await expect.poll(() => pixels(page)).not.toBe(inverted)
  const ruby = await pixels(page)
  await page.keyboard.press('Shift+O')
  await expect(page.locator('.overlay-pill')).toContainText('B&W')
  await expect.poll(() => pixels(page)).not.toBe(ruby)
  await page.keyboard.press('o')
  await expect(page.locator('.overlay-pill')).toHaveCount(0)
  await expect.poll(() => pixels(page)).toBe(inverted)

  // A second top-level Linear layer with its own edit and on-canvas handles.
  await addLayer(page, 'Linear')
  await expect(page.locator('.pro-layers-head .pro-count')).toHaveText('3/10')
  await expect(page.locator('.canvas-overlay .ov-handle')).toHaveCount(3)
  await expect(page.locator('.canvas-overlay .ov-pin')).toHaveCount(2)
  await expect(page.locator('.canvas-overlay .ov-pin').first()).toBeVisible()
  await bumpLayerExposure(page)
  await expect.poll(() => pixels(page)).not.toBe(inverted)
  const bothLayers = await pixels(page)

  // Dragging a gradient pin on the canvas is one undoable move.
  const pin = page.locator('.canvas-overlay circle.ov-pin').first()
  const pinBefore = await pin.getAttribute('cx')
  const box = (await pin.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 70, { steps: 10 })
  await page.mouse.up()
  await expect.poll(() => pin.getAttribute('cx')).not.toBe(pinBefore)
  await expect.poll(() => pixels(page)).not.toBe(bothLayers)
  const dragged = await pixels(page)
  await expect(barButton(page, 'Undo')).toBeEnabled()

  // The eye toggle on the unselected first layer changes the composite.
  await proButton(page, 'Hide Bright Base').click()
  await expect(layerCard(page, 'Bright Base').locator('.pro-layer-pill.off')).toHaveCount(1)
  await expect.poll(() => pixels(page)).not.toBe(dragged)
  const linearOnly = await pixels(page)
  await proButton(page, 'Show Bright Base').click()
  await expect(layerCard(page, 'Bright Base').locator('.pro-layer-pill.off')).toHaveCount(0)
  await expect.poll(() => pixels(page)).toBe(dragged)

  // Master bypass returns the original photo and says so on the canvas.
  const bypass = proButton(page, 'Toggle all layers on/off')
  await bypass.click()
  await expect(bypass).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.overlay-pill')).toContainText('Layers hidden')
  await expect.poll(() => pixels(page)).toBe(baseline)
  await bypass.click()
  await expect(bypass).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => pixels(page)).toBe(dragged)

  // Solo shows only the selected layer — identical to hiding the other one.
  const solo = proButton(page, 'Solo selected layer')
  await solo.click()
  await expect(solo).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.overlay-pill')).toContainText('Solo layer')
  await expect.poll(() => pixels(page)).toBe(linearOnly)
  await solo.click()
  await expect(solo).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => pixels(page)).toBe(dragged)

  // Duplicate fills a fourth slot, reorder works, and the copy deletes cleanly.
  await proButton(page, 'Duplicate Linear gradient').click()
  await expect(page.locator('.pro-layer-card')).toHaveCount(3)
  await expect(page.locator('.pro-layers-head .pro-count')).toHaveText('4/10')
  await proButton(page, 'Move Linear gradient copy up').click()
  await expect(page.locator('.pro-layer-name')).toHaveText(['Bright Base', 'Linear gradient copy', 'Linear gradient'])
  await proButton(page, 'Delete Linear gradient copy').click()
  await expect(page.locator('.pro-layer-card')).toHaveCount(2)
  await expect(page.locator('.pro-layers-head .pro-count')).toHaveText('3/10')
  await expect(page.locator('.pro-layer-name')).toHaveText(['Bright Base', 'Linear gradient'])
  await expect.poll(() => pixels(page)).toBe(dragged)
})

// ---------------------------------------------------------------------------

test('persistent history, virtual copies and copy & paste settings survive reloads and photos', async ({ page }) => {
  test.setTimeout(240_000)
  await openBeach(page)
  const original = await pixels(page)

  await barButton(page, 'Enhance').click()
  await expect.poll(() => pixels(page)).not.toBe(original)
  const enhanced = await pixels(page)

  await barButton(page, 'Layers').click()
  await addLayer(page, 'Adjustment')
  await bumpLayerExposure(page)
  await expect.poll(() => pixels(page)).not.toBe(enhanced)
  const layered = await pixels(page)

  // History scrubbing jumps back without losing the redo branch.
  await page.getByRole('tab', { name: 'History' }).click()
  const history = page.locator('.pro-list[aria-label="Edit history"]')
  const step = (label: string) => history.locator('.pro-list-row').filter({
    has: page.locator('.pro-list-nm').filter({ hasText: new RegExp(`^${escapeRe(label)}$`) }),
  })
  await expect(history.locator('.pro-list-row')).toHaveCount(4)
  await step('Enhance').click()
  await expect.poll(() => pixels(page)).toBe(enhanced)
  await expect(step('Enhance')).toHaveAttribute('data-current', 'true')
  await expect(step('Add layer: Adjustment layer')).toHaveAttribute('data-undone', 'true')
  await expect(step('Layer exposure')).toHaveAttribute('data-undone', 'true')
  await step('Layer exposure').click()
  await expect.poll(() => pixels(page)).toBe(layered)
  await expect(step('Layer exposure')).toHaveAttribute('data-current', 'true')
  await expect(step('Layer exposure')).not.toHaveAttribute('data-undone', 'true')

  // The whole multi-step history persists across a reload.
  await page.waitForTimeout(800)
  await page.reload()
  const recent = page.getByRole('button', { name: /Reopen Beach/ })
  await expect(recent).toBeVisible()
  await recent.click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  await expect.poll(() => pixels(page)).toBe(layered)
  await barButton(page, 'Pro').click()
  await page.getByRole('tab', { name: 'History' }).click()
  await expect(history.locator('.pro-list-row')).toHaveCount(4)
  await expect(step('Original')).toBeVisible()
  await expect(step('Enhance')).toBeVisible()
  await expect(step('Add layer: Adjustment layer')).toBeVisible()
  await expect(step('Layer exposure')).toBeVisible()
  await expect(step('Layer exposure')).toHaveAttribute('data-current', 'true')

  // A virtual copy edits independently; the master stays untouched.
  await proButton(page, '+ Virtual copy').click()
  await expect(page.locator('.vc-badge')).toHaveText('Virtual copy')
  await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true')
  const copies = page.locator('.pro-list[aria-label="Virtual copies"]')
  await expect(copies.locator('.pro-row')).toHaveCount(2)
  await expect.poll(() => pixels(page)).toBe(layered)
  await barButton(page, 'Reset').click()
  await expect.poll(() => pixels(page)).toBe(original)
  const masterRow = copies.locator('.pro-row')
    .filter({ has: page.locator('.pro-version-badge', { hasText: /^Original$/ }) })
  await masterRow.locator('.pro-row-main').click()
  await expect(page.locator('.vc-badge')).toHaveCount(0)
  await expect.poll(() => pixels(page)).toBe(layered)
  await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true')

  // The Welcome screen badges the master and the virtual copy. Enhance may
  // add its own auto-detected mask, so the master's layer count is 1 or more.
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.locator('.recent-list')).toBeVisible()
  await expect(page.locator('.recent-list .copy-badge')).toBeVisible()
  await expect(page.locator('.recent-list .layer-badge')).toHaveText(/^\d+ layers?$/)
  const masterCard = page.getByRole('button', { name: /^Reopen Beach, unrated, \d+ layers?$/ })
  const copyCard = page.getByRole('button', { name: 'Reopen Beach · Copy 1, unrated, virtual copy' })
  await expect(masterCard).toBeVisible()
  await expect(copyCard).toBeVisible()

  // Copy settings on the master, paste them onto another photo, undo reverts.
  await masterCard.click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  await barButton(page, 'Pro').click()
  await page.getByRole('tab', { name: 'History' }).click()
  await proButton(page, 'Copy settings').click()
  await expect(page.locator('.notice')).toContainText(/Copied \d+ setting groups?/)
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Open Camera sample' }).click()
  await expect(page.locator('.statusbar [role=status]')).toContainText('×')
  const cameraOriginal = await pixels(page)
  await barButton(page, 'Pro').click()
  await page.getByRole('tab', { name: 'History' }).click()
  await proButton(page, 'Paste settings').click()
  await expect.poll(() => pixels(page)).not.toBe(cameraOriginal)
  await barButton(page, 'Undo').click()
  await expect.poll(() => pixels(page)).toBe(cameraOriginal)

  // Deleting the virtual copy from its own history returns to the master.
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await copyCard.click()
  await expect(page.locator('.vc-badge')).toHaveText('Virtual copy')
  await barButton(page, 'Pro').click()
  await page.getByRole('tab', { name: 'History' }).click()
  await proButton(page, 'Delete virtual copy Beach · Copy 1').click()
  await expect(page.locator('.vc-badge')).toHaveCount(0)
  await expect(copies.locator('.pro-row')).toHaveCount(1)
  await expect(copies.locator('.pro-version-badge')).toHaveText('Original')
  await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => pixels(page)).toBe(layered)
})
