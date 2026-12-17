import { newRecipe, type Recipe } from '../../engine/model/recipe'
import type { ReplayStep } from '../../engine/replay'
import type { LocalEdits } from '../../storage/edits'

export type History = LocalEdits & { steps: ReplayStep[]; cursor: number }

export function historyOf(edits: LocalEdits): History {
  const steps = [{ label: 'Original', P: newRecipe() }]
  if (JSON.stringify(edits.recipe, omitRaster) !== JSON.stringify(steps[0].P)) {
    steps.push({ label: 'Saved edit', P: edits.recipe })
  }
  return { ...edits, steps, cursor: steps.length - 1 }
}

function omitRaster(key: string, value: unknown) {
  return key === 'raster' || key === 'base' ? undefined : value
}

export function commit(state: History, recipe: Recipe, label: string): History {
  const steps = state.steps.slice(0, state.cursor + 1)
  steps.push({ P: recipe, label })
  if (steps.length > 60) steps.splice(1, 1)
  return { ...state, recipe, steps, cursor: steps.length - 1 }
}

export function move(state: History, delta: number): History {
  const cursor = state.cursor + delta
  const step = state.steps[cursor]
  return step ? { ...state, cursor, recipe: step.P } : state
}
