import { expect, test } from 'vitest'
import { newRecipe } from '../../engine/model/recipe'
import { commit, historyOf, move } from './history'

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
