import { describe, expect, test } from 'vitest'
import { recipesEqual, valuesEqual } from './equal'
import { newMask, newRecipe, type Recipe } from './recipe'

describe('valuesEqual', () => {
  test('compares primitives, arrays, objects and rasters structurally', () => {
    expect(valuesEqual(1, 1)).toBe(true)
    expect(valuesEqual(1, 2)).toBe(false)
    expect(valuesEqual([1, [2, 3]], [1, [2, 3]])).toBe(true)
    expect(valuesEqual({ a: 1, b: [2] }, { b: [2], a: 1 })).toBe(true)
    expect(valuesEqual({ a: undefined }, {})).toBe(true)
    expect(valuesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true)
    expect(valuesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false)
    expect(valuesEqual(new Uint8Array([1]), [1])).toBe(false)
  })
})

describe('recipesEqual', () => {
  test('ignores mask rasters and key order while comparing edits', () => {
    const base = newRecipe()
    const brushA = { ...base, masks: [newMask('brush', { raster: new Uint8Array([1, 2, 3]) })] }
    const brushB = { ...base, masks: [newMask('brush', { raster: new Uint8Array([9, 9, 9]) })] }
    expect(recipesEqual(brushA, brushB)).toBe(true)
    expect(recipesEqual(base, brushA)).toBe(false)
    expect(recipesEqual(base, { ...base, exposure: 1 })).toBe(false)
    const reversed = Object.fromEntries(Object.entries(base).reverse()) as Recipe
    expect(recipesEqual(base, reversed)).toBe(true)
  })
})
