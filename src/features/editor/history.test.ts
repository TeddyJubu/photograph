import { expect, test } from 'vitest'
import { newRecipe } from '../../engine/model/recipe'
import { commit, historyOf, jump, move, toLocalEdits } from './history'

test('reopening edits keeps original, undo branches, ratings and immutable prior snapshots', () => {
  const start = historyOf({ recipe: { ...newRecipe(), exposure: 1 }, flag: 1, rating: 4, label: '' })
  const reset = commit(start, newRecipe(), 'Reset')
  const undo = move(reset, -1)
  expect(undo.recipe.exposure).toBe(1)
  expect(move(undo, -1).recipe.exposure).toBe(0)
  const branch = commit(undo, { ...undo.recipe, temp: 30 }, 'Warm')
  expect(move(branch, 1)).toBe(branch)
  expect(branch.rating).toBe(4)
  expect(reset.steps.at(-1)?.label).toBe('Reset')
  expect(start.recipe.temp).toBe(0)
})

test('jump moves non-destructively and preserves redo steps until a new commit branches', () => {
  const start = historyOf({ recipe: newRecipe(), flag: 0, rating: 0, label: '' })
  const exposure = commit(start, { ...start.recipe, exposure: 1 }, 'Exposure')
  const warm = commit(exposure, { ...exposure.recipe, temp: 20 }, 'Warm')
  expect(warm.steps.map(step => step.label)).toEqual(['Original', 'Exposure', 'Warm'])

  const back = jump(warm, 1)
  expect(back.cursor).toBe(1)
  expect(back.recipe.exposure).toBe(1)
  expect(back.recipe.temp).toBe(0)
  expect(back.steps).toHaveLength(3)
  expect(jump(back, 2).recipe.temp).toBe(20)
  expect(jump(back, 99)).toBe(back)
  expect(jump(back, -1)).toBe(back)

  const branch = commit(back, { ...back.recipe, contrast: 15 }, 'Contrast')
  expect(branch.steps.map(step => step.label)).toEqual(['Original', 'Exposure', 'Contrast'])
  expect(branch.cursor).toBe(2)
  expect(branch.recipe.contrast).toBe(15)
  expect(branch.recipe.temp).toBe(0)
  expect(warm.steps.map(step => step.label)).toEqual(['Original', 'Exposure', 'Warm'])
})

test('toLocalEdits persists steps and cursor and historyOf restores them', () => {
  const start = historyOf({ recipe: newRecipe(), flag: 0, rating: 3, label: 'green' })
  const exposure = commit(start, { ...start.recipe, exposure: 1 }, 'Exposure')
  const warm = commit(exposure, { ...exposure.recipe, temp: 20 }, 'Warm')
  const viewing = jump(warm, 1)
  const saved = toLocalEdits(viewing)
  expect(saved.history).toEqual(warm.steps)
  expect(saved.historyCursor).toBe(1)
  expect(saved.rating).toBe(3)
  expect(saved.label).toBe('green')

  const restored = historyOf(saved)
  expect(restored.cursor).toBe(1)
  expect(restored.steps).toHaveLength(3)
  expect(restored.recipe.exposure).toBe(1)
  expect(restored.recipe.temp).toBe(0)
  expect(jump(restored, 2).recipe.temp).toBe(20)

  const clamped = historyOf({ ...toLocalEdits(warm), historyCursor: 99 })
  expect(clamped.cursor).toBe(2)
  expect(clamped.recipe.temp).toBe(20)
  const clampedLow = historyOf({ ...toLocalEdits(start), historyCursor: -5 })
  expect(clampedLow.cursor).toBe(0)
  expect(clampedLow.recipe.exposure).toBe(0)
})

test('commit keeps Original and the newest edits once history exceeds 60 steps', () => {
  let state = historyOf({ recipe: newRecipe(), flag: 0, rating: 0, label: '' })
  for (let i = 1; i <= 65; i++) state = commit(state, { ...state.recipe, exposure: i }, `Edit ${i}`)
  expect(state.steps).toHaveLength(60)
  expect(state.steps[0].label).toBe('Original')
  expect(state.steps[1].label).toBe('Edit 7')
  expect(state.steps[59].label).toBe('Edit 65')
  expect(state.cursor).toBe(59)
  expect(state.recipe.exposure).toBe(65)
})

test('historyOf keeps a saved recipe that differs from the restored current step', () => {
  const base = newRecipe()
  const restored = historyOf({
    recipe: { ...base, exposure: 3 },
    flag: 0,
    rating: 0,
    label: '',
    history: [
      { label: 'Original', P: base },
      { label: 'Exposure', P: { ...base, exposure: 1 } },
    ],
    historyCursor: 1,
  })
  expect(restored.cursor).toBe(1)
  expect(restored.recipe.exposure).toBe(3)
  expect(restored.steps[1].P.exposure).toBe(3)
  expect(restored.steps[0].P.exposure).toBe(0)
})
