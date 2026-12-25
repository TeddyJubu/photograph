import type { Recipe } from '../../engine/model/recipe'
import type { MaskOverlayMode, OpenPhoto } from '../../engine/open'
import type { ReplayStep } from '../../engine/replay'
import type { Entry, Snapshot } from '../../storage/library'

export type Tool = 'view' | 'pan' | 'brush' | 'heal' | 'clone' | 'object' | 'eyedropper'
export type ProTab = 'masks' | 'colour' | 'curve' | 'history'
export type AdjustTab = 'looks' | 'light' | 'color' | 'crop' | 'finish'
export type CanvasTool = Tool | 'pan'
export type BrushCursor = { size: number; feather: number; erase: boolean }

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
  /** Controlled tab; uncontrolled when omitted. */
  tab?: AdjustTab
  setTab?: (tab: AdjustTab) => void
  onEnhance?: () => void
  onResetAll?: () => void
  /** Downsampled edited pixels, repainted after each completed render. */
  histogram?: { tick: number; read: () => Uint8ClampedArray | null }
}
export type LayerViewState = {
  selectedMask: number
  setSelectedMask: (index: number) => void
  overlayMode: MaskOverlayMode
  setOverlayMode: (mode: MaskOverlayMode) => void
  layersBypassed: boolean
  setLayersBypassed: (bypassed: boolean) => void
  soloLayer: boolean
  setSoloLayer: (solo: boolean) => void
}
export type HistoryState = {
  steps: ReplayStep[]
  cursor: number
  onJump: (index: number) => void
}
export type SnapshotState = {
  snaps: Snapshot[]
  setSnaps: (snaps: Snapshot[]) => void
}
export type VersionControls = {
  items: Entry[]
  currentId: string
  onCreate: () => void | Promise<void>
  onSwitch: (entry: Entry) => void | Promise<void>
  onDelete: (id: string) => void | Promise<void>
}
export type ProProps = Controls & {
  photoName: string
  tool: Tool
  setTool: (tool: Tool) => void
  point: { u: number; v: number; seq: number } | null
  tab: ProTab
  setTab: (tab: ProTab) => void
  layers: LayerViewState
  onBrushChange?: (cursor: BrushCursor) => void
  history: HistoryState
  snapshots: SnapshotState
  versions: VersionControls
}
