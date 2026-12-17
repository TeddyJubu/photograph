import { expect, test } from 'vitest'
import { effective, lookById, lookTone, type Look } from './looks'
import { newRecipe } from './recipe'

test('lookTone ports split tones and per-family OKLab tints', () => {
  expect(lookTone(lookById('goldenhr'))).toEqual([[0.010, 0.008, 0], [0.004, 0.014, 0], [0.012, 0.036, 0]])
  expect(lookTone(lookById('nordlys'))).toEqual([[-0.010, -0.014, 0], [-0.002, -0.002, 0], [-0.01, -0.036, 0]])
  expect(lookTone(lookById('tealhour'))).toEqual([[-0.036, -0.022, 0], [0.010, 0.024, 0], [-0.042, -0.02, 0]])
  expect(lookTone(lookById('dusk'))).toEqual([[-0.020, -0.026, 0], [0.014, 0.020, 0], [-0.004, -0.03, 0]])
  expect(lookTone(lookById('verde'))).toEqual([[-0.012, 0.004, 0], [0.004, 0.014, 0], [0, 0, 0]])
  expect(lookTone(lookById('noir'))).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0]])
  expect(lookTone(lookById('none'))).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0]])
})

test('lookTone keeps custom look tones and suppresses family tint for Mine looks', () => {
  const custom: Look = { id: 'my-test', name: 'Mine', tag: '', mine: true, fam: 'Warm', ts: [0.02, -0.03], th: [0.01, 0.04] }
  expect(lookTone(custom)).toEqual([[0.02, -0.03, 0], [0.01, 0.04, 0], [0, 0, 0]])
  const tone = lookTone(lookById('goldenhr'))
  tone[0][0] = 99
  expect(lookTone(lookById('goldenhr'))[0][0]).toBe(0.010)
})

test('effective exposes the resolved look and amount without mutating the recipe', () => {
  const p = newRecipe()
  Object.assign(p, { look: 'saturday', lookAmt: 50, lookMood: 0 })
  const e = effective(p)
  expect(e._look.id).toBe('saturday')
  expect(e._a).toBe(0.5)
  expect(e.contrast).toBe(7)
  expect(e.grain).toBe(5)
  expect(e.grainSize).toBe(14)
  expect(p.contrast).toBe(0)
  expect(p.grain).toBe(0)
  expect(p.grainSize).toBe(25)
})

test('lookById falls back to none', () => {
  expect(lookById('missing-look').id).toBe('none')
})
