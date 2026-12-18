import { recipesEqual } from '../../engine/model/equal'
import { trimHistory } from '../../engine/model/history'
import { newRecipe, type Recipe } from '../../engine/model/recipe'
import type { ReplayStep } from '../../engine/replay'
import type { LocalEdits } from '../../storage/edits'

export type History = LocalEdits & { steps: ReplayStep[]; cursor: number }

export function historyOf(edits: LocalEdits): History {
  if (Array.isArray(edits.history) && edits.history.length > 0) {
    const steps = edits.history.slice()
    const cursor = Math.min(Math.max(0, edits.historyCursor ?? steps.length - 1), steps.length - 1)
    const current = steps[cursor]
    if (!recipesEqual(edits.recipe, current.P)) {
      // Keep the saved recipe as the current step instead of silently dropping it.
      steps[cursor] = { ...current, P: edits.recipe }
      return { ...edits, steps, cursor, recipe: steps[cursor].P }
    }
    return { ...edits, steps, cursor, recipe: current.P }
  }
  const steps = [{ label: 'Original', P: newRecipe() }]
  if (!recipesEqual(edits.recipe, steps[0].P)) {
    steps.push({ label: 'Saved edit', P: edits.recipe })
  }
  return { ...edits, steps, cursor: steps.length - 1 }
}

export function commit(state: History, recipe: Recipe, label: string): History {
  const steps = trimHistory([...state.steps.slice(0, state.cursor + 1), { P: recipe, label }])
  return { ...state, recipe, steps, cursor: steps.length - 1 }
}

export function move(state: History, delta: number): History {
  const cursor = state.cursor + delta
  const step = state.steps[cursor]
  return step ? { ...state, cursor, recipe: step.P } : state
}

export function jump(state: History, index: number): History {
  const step = state.steps[index]
  return step ? { ...state, cursor: index, recipe: step.P } : state
}

export function toLocalEdits(state: History): LocalEdits {
  const { steps, cursor, ...edits } = state
  return { ...edits, history: steps, historyCursor: cursor }
}
