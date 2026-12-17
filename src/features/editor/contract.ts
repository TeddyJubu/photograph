import type { Recipe } from '../../engine/model/recipe'
import type { OpenPhoto } from '../../engine/open'
import type { ReplayStep } from '../../engine/replay'
import type { Snapshot } from '../../storage/library'

export type Tool = 'view' | 'brush' | 'heal' | 'clone' | 'object' | 'eyedropper'
type Controls = {
  image: OpenPhoto
  recipe: Recipe
  change: (next: Recipe, label: string, preview?: boolean) => void
  notify: (message: string) => void
}
export type InspectorProps = Controls & {
  intensity: number
  setIntensity: (value: number, preview?: boolean) => void
  enhanced: boolean
}
export type ProProps = Controls & {
  tool: Tool
  setTool: (tool: Tool) => void
  point: { u: number; v: number; seq: number } | null
  steps: ReplayStep[]
  snaps: Snapshot[]
  setSnaps: (snaps: Snapshot[]) => void
}
