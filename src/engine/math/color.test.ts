import { expect, test } from 'vitest'
import { effective } from '../model/looks'
import { newRecipe } from '../model/recipe'
import { LUT_N, ToneLut, splineEval } from './color'

test('look, family and mood apply in order without changing the sliders', () => {
  const p = newRecipe()
  Object.assign(p, { look: 'goldenhr', lookAmt: 50, temp: 98, lookMood: -50 })
  const e = effective(p)
  expect(e.temp).toBe(90)
  expect(e.grain).toBe(4)
  expect(p.temp).toBe(98)
  expect(p.grain).toBe(0)
  p.lookAmt = 0
  expect(effective(p).temp).toBe(98)
})

test('curves hold endpoints and do not overshoot plateaus or reversals', () => {
  const f = splineEval([[0.1, 0.2], [0.4, 0.8], [0.6, 0.8], [0.9, 0.1]])
  expect(f(0)).toBe(0.2)
  expect(f(0.5)).toBeCloseTo(0.8)
  expect(f(0.61)).toBeLessThan(0.8)
  expect(f(1)).toBe(0.1)
})

test('LUTs isolate edits, rebuild on nested changes and account for scene darkness', () => {
  const a = newRecipe()
  const b = newRecipe()
  const first = new ToneLut()
  const second = new ToneLut()
  const neutral = first.build(effective(a))
  const white = (LUT_N - 1) * 4
  expect([...neutral.slice(white, white + 4)]).toEqual([1, 1, 1, 1])
  b.curve.r[1][1] = 0.5
  b.look = 'paper'
  const other = second.build(effective(b))
  expect(other[white]).toBe(0.5)
  expect(neutral[white]).toBe(1)
  expect(a.curve.r[1][1]).toBe(1)
  const fade = other[LUT_N * 4]
  expect(fade).toBeGreaterThan(0)
  b.curve.r[1][1] = 0.75
  expect(second.build(effective(b))[white]).toBe(0.75)
  expect(second.build(effective(b), 0.04)[LUT_N * 4]).toBeCloseTo(fade * 0.2)
})
