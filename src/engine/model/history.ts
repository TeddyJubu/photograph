import type { Recipe } from './recipe'

export type HistoryStep = { label: string; P: Recipe }
export const MAX_HISTORY = 60

/** Keeps the Original step plus the newest edits when a history exceeds MAX_HISTORY. */
export function trimHistory<T>(steps: readonly T[]): T[] {
  if (steps.length <= MAX_HISTORY) return steps.slice()
  return [steps[0], ...steps.slice(steps.length - (MAX_HISTORY - 1))]
}
