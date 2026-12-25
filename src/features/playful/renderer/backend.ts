import type { AgentActivity, AgentStage } from '../../assistant/activity'
import type { EditToken, TokenKind } from '../tokens'

export type PlayfulPhase = 'idle' | 'cue' | 'enter' | 'work' | 'settle' | 'exit' | 'bench'

export type RunState = AgentActivity

export type SelectionRingState = {
  u: number
  v: number
  started: number
  elapsed: number
  duration: number
  kind?: string
}

export type DirectorSnapshot = {
  enabled: boolean
  reducedMotion: boolean
  suspended: boolean
  active: boolean
  phase: PlayfulPhase
  run: RunState | null
  lead: EditToken | null
  support: EditToken | null
  cueLead: EditToken | null
  selectionRing: SelectionRingState | null
  t: number
  phaseT: number
  elapsed: number
  seq: number
  collapsed: boolean
  errorBeat: number | null
  errorT: number
  domToken: string | null
  domStrength: number
  fromCue: boolean
}

export type PhotoSubRect = {
  left: number
  top: number
  width: number
  height: number
}

export type StageRect = {
  width: number
  height: number
  photo: PhotoSubRect
}

export type ThemePalette = {
  name: 'light' | 'dark' | 'darkroom'
}

export interface StageBackend {
  readonly canvas: HTMLCanvasElement | null
  readonly ready: boolean
  resize(rect: StageRect, dpr: number): void
  setPalette(palette: ThemePalette): void
  render(snapshot: DirectorSnapshot, rect: StageRect): void
  dispose(forceLoss?: boolean): void
}

export type NoopBackendStats = {
  renders: number
  resizes: number
  palettes: number
  disposed: number
  lastPhase: PlayfulPhase | null
  lastToken: TokenKind | null
  lastBenchStage: AgentStage | null
}

/**
 * Headless backend for Vitest unit tests: records lifecycle calls without WebGL or DOM.
 */
export function createNoopBackend(): StageBackend & { stats: NoopBackendStats } {
  const stats: NoopBackendStats = {
    renders: 0,
    resizes: 0,
    palettes: 0,
    disposed: 0,
    lastPhase: null,
    lastToken: null,
    lastBenchStage: null,
  }
  return {
    canvas: null,
    ready: true,
    stats,
    resize() {
      stats.resizes++
    },
    setPalette() {
      stats.palettes++
    },
    render(snapshot) {
      stats.renders++
      stats.lastPhase = snapshot.phase
      stats.lastToken = snapshot.lead?.kind ?? snapshot.cueLead?.kind ?? null
      stats.lastBenchStage = snapshot.run?.stage ?? null
    },
    dispose() {
      stats.disposed++
    },
  }
}

export function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return 1 - Math.pow(1 - x, 3)
}

export function easeOutBack(t: number, overshoot = 1.4): number {
  const x = Math.max(0, Math.min(1, t))
  const c3 = overshoot + 1
  return 1 + c3 * Math.pow(x - 1, 3) + overshoot * Math.pow(x - 1, 2)
}

export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

export function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t
}
