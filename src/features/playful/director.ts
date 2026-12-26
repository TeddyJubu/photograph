import type { AgentActivity } from '../assistant/activity'
import {
  durationForToken,
  selectLeadAndSupport,
  type EditToken,
} from './tokens'
import type { DirectorSnapshot, PlayfulPhase, RunState, SelectionRingState } from './renderer/backend'

export const PLAYFUL_STORAGE_KEY = 'photograph.playful'

const ENTER_MS = 220
const SETTLE_MS = 240
const EXIT_MS = 200
const INTERRUPT_MS = 120
const THROTTLE_WINDOW_MS = 800
const COLLAPSED_MS = 400
const SELECT_RING_MS = 950
const ERROR_BEAT_MS = 320
const CUE_MS = 320

export type DirectorEnv = {
  now?: () => number
  raf?: (cb: (ts: number) => void) => number
  cancelRaf?: (id: number) => void
  initialEnabled?: boolean
  initialReducedMotion?: boolean
  onPersistEnabled?: (enabled: boolean) => void
}

function readStoredEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true
    return localStorage.getItem(PLAYFUL_STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

function writeStoredEnabled(enabled: boolean) {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(PLAYFUL_STORAGE_KEY, enabled ? 'on' : 'off')
  } catch {
    /* Storage unavailable: keep session preference. */
  }
}

function readReducedMotion(): boolean {
  try {
    if (typeof matchMedia === 'undefined') return false
    return matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export class PlayfulDirector {
  private readonly now: () => number
  private readonly raf: (cb: (ts: number) => void) => number
  private readonly cancelRaf: (id: number) => void
  private readonly persistEnabled: (enabled: boolean) => void
  private readonly listeners = new Set<(snap: DirectorSnapshot) => void>()

  private enabled: boolean
  private reducedMotion: boolean
  private suspended = false
  private hidden = false
  private rafId: number | null = null
  private lastTick = 0
  private stepOffset = 0
  private virtualNow = 0
  private useVirtualClock = false

  private seq = 0
  private phase: PlayfulPhase = 'idle'
  private run: RunState | null = null
  private runStartedAt = 0
  private balanceStarted: number | null = null
  private cueStarted = 0
  private runExitStarted: number | null = null
  private lastRun: RunState | null = null
  private lead: EditToken | null = null
  private support: EditToken | null = null
  private cueLead: EditToken | null = null
  private selectionRing: Omit<SelectionRingState, 'elapsed'> | null = null
  private fromCue = false
  private errorBeat: number | null = null

  private editStarted = 0
  private editDuration = 1200
  private lastPlayAt = -Infinity
  private collapsed = false
  private pendingEdit: { lead: EditToken; support?: EditToken; collapsed: boolean; duration: number } | null = null
  private interruptStarted: number | null = null

  private snapshotCache: DirectorSnapshot | null = null

  constructor(env: DirectorEnv = {}) {
    this.useVirtualClock = !env.now && typeof performance === 'undefined'
    this.now = env.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : this.virtualNow))
    this.raf = env.raf ?? (cb => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : 0))
    this.cancelRaf = env.cancelRaf ?? (id => {
      if (typeof cancelAnimationFrame === 'function' && id) cancelAnimationFrame(id)
    })
    this.persistEnabled = env.onPersistEnabled ?? writeStoredEnabled
    this.enabled = env.initialEnabled ?? readStoredEnabled()
    this.reducedMotion = env.initialReducedMotion ?? readReducedMotion()
  }

  private get active(): boolean {
    return this.enabled && !this.reducedMotion && !this.suspended
  }

  private isAnimating(): boolean {
    return (
      (this.phase !== 'idle' && (this.phase !== 'cue' || this.currentTime() - this.cueStarted < CUE_MS)) ||
      this.run !== null ||
      this.runExitStarted !== null ||
      this.selectionRing !== null ||
      this.errorBeat !== null
    )
  }

  private currentTime(): number {
    return (this.useVirtualClock ? this.virtualNow : this.now()) + this.stepOffset
  }

  private schedule() {
    if (this.rafId !== null || this.hidden || !this.active || !this.isAnimating()) return
    this.lastTick = this.currentTime()
    this.rafId = this.raf(ts => {
      this.rafId = null
      const t = typeof ts === 'number' && Number.isFinite(ts) ? ts : this.currentTime()
      const dt = Math.max(0, Math.min(100, t - this.lastTick))
      this.lastTick = t
      this.advance(dt, t)
    })
  }

  private stopLoop() {
    if (this.rafId !== null) {
      this.cancelRaf(this.rafId)
      this.rafId = null
    }
  }

  private emit() {
    this.snapshotCache = null
    const snap = this.getSnapshot()
    for (const listener of this.listeners) listener(snap)
  }

  subscribe(listener: (snap: DirectorSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  setEnabled(enabled: boolean) {
    if (this.enabled === enabled) return
    this.enabled = enabled
    this.persistEnabled(enabled)
    if (!enabled) this.clearTransient()
    else if (this.run && this.active) this.schedule()
    this.emit()
  }

  setReducedMotion(reduced: boolean) {
    if (this.reducedMotion === reduced) return
    this.reducedMotion = reduced
    if (reduced) this.clearTransient()
    else if (this.run && this.active) this.schedule()
    this.emit()
  }

  setSuspended(suspended: boolean) {
    if (this.suspended === suspended) return
    this.suspended = suspended
    if (suspended) {
      this.stopLoop()
      this.clearEditOnly()
    } else if (this.run && this.active) {
      this.schedule()
    }
    this.emit()
  }

  setHidden(hidden: boolean) {
    if (this.hidden === hidden) return
    this.hidden = hidden
    if (hidden) this.stopLoop()
    else if (this.active && this.isAnimating()) this.schedule()
  }

  // The card is already usable. This illustrates the local calculation, not
  // a fake network request, and never owns the assistant's busy state.
  playBalance(target?: AgentActivity['target'], demo = false) {
    if (!this.active || (this.run && this.balanceStarted === null)) return
    this.clearEditOnly()
    this.balanceStarted = this.currentTime()
    this.runStartedAt = this.balanceStarted
    this.run = { stage: 'capture', label: demo ? 'Demo' : 'Auto-balance', started: this.balanceStarted, target }
    this.phase = 'bench'
    this.schedule()
    this.emit()
  }

  private endBalance() {
    if (this.balanceStarted === null) return
    this.balanceStarted = null
    this.run = null
    this.phase = 'idle'
  }

  setRun(activity?: AgentActivity | null) {
    this.endBalance()
    const now = this.currentTime()
    if (!activity) {
      if (this.run) {
        this.lastRun = this.run
        this.run = null
        if (this.active) {
          this.runExitStarted = now
          this.schedule()
        } else {
          this.runExitStarted = null
          this.lastRun = null
        }
        this.emit()
      }
      return
    }
    if (this.lead) this.clearEditOnly()
    const prevStage = this.run?.stage
    const prevStarted = this.run?.started
    this.runExitStarted = null
    this.run = {
      stage: activity.stage,
      label: activity.label,
      started: activity.started,
      target: activity.target,
      selectionKind: activity.selectionKind,
      cards: activity.cards,
    }
    if (prevStage !== activity.stage || prevStarted !== activity.started) {
      this.runStartedAt = now
    }
    this.lastRun = this.run
    if (this.phase === 'idle' || this.phase === 'cue') {
      this.cueLead = null
      this.phase = 'bench'
    }
    if (this.active) this.schedule()
    this.emit()
  }

  triggerErrorBeat() {
    if (!this.active) return
    this.errorBeat = this.currentTime()
    this.schedule()
    this.emit()
  }

  playSelect(info: { u: number; v: number; kind?: string }) {
    if (!this.active) return
    this.selectionRing = {
      u: Math.max(0, Math.min(1, info.u)),
      v: Math.max(0, Math.min(1, info.v)),
      started: this.currentTime(),
      duration: SELECT_RING_MS,
      kind: info.kind,
    }
    this.schedule()
    this.emit()
  }

  cue(tokens: readonly EditToken[]) {
    if (!this.active || !tokens.length) return
    this.endBalance()
    // A folding bench is no longer working. A preview can take it over.
    if (this.run || this.lead) return
    this.runExitStarted = null
    this.lastRun = null
    const pair = selectLeadAndSupport(tokens)
    if (!pair) return
    const sameTool = this.cueLead?.kind === pair.lead.kind && this.cueLead.sign === pair.lead.sign
    if (sameTool && this.cueLead?.rawDelta === pair.lead.rawDelta) return
    if (!sameTool) this.cueStarted = this.currentTime()
    this.cueLead = pair.lead
    this.phase = 'cue'
    this.schedule()
    this.emit()
  }

  cancelCue() {
    if (this.phase !== 'cue') return
    this.cueLead = null
    this.phase = this.run ? 'bench' : 'idle'
    if (!this.isAnimating()) this.stopLoop()
    this.emit()
  }

  playEdit(tokens: readonly EditToken[]) {
    if (!tokens.length || !this.active) return
    this.endBalance()
    this.runExitStarted = null
    const pair = selectLeadAndSupport(tokens)
    if (!pair) return
    const now = this.currentTime()
    const rapid = now - this.lastPlayAt < THROTTLE_WINDOW_MS
    this.lastPlayAt = now
    const duration = rapid ? COLLAPSED_MS : durationForToken(pair.lead)

    this.fromCue = !!this.cueLead
    this.cueLead = null

    if (this.lead && this.phase !== 'idle' && this.phase !== 'cue' && this.phase !== 'bench') {
      // Fade current edit out briefly (120ms) before starting the replacement.
      this.pendingEdit = { ...pair, collapsed: rapid, duration }
      this.interruptStarted = now
      this.phase = 'exit'
      this.schedule()
      this.emit()
      return
    }

    this.startEdit(pair.lead, pair.support, rapid, duration, now)
  }

  private startEdit(
    lead: EditToken,
    support: EditToken | undefined,
    collapsed: boolean,
    duration: number,
    now: number,
  ) {
    this.seq++
    this.lead = lead
    this.support = support ?? null
    this.collapsed = collapsed
    this.editStarted = now
    this.editDuration = duration
    this.pendingEdit = null
    this.interruptStarted = null
    this.phase = 'enter'
    this.schedule()
    this.emit()
  }

  private clearEditOnly() {
    this.endBalance()
    this.lead = null
    this.support = null
    this.cueLead = null
    this.pendingEdit = null
    this.interruptStarted = null
    this.selectionRing = null
    this.errorBeat = null
    this.runExitStarted = null
    this.phase = this.run ? 'bench' : 'idle'
  }

  private clearTransient() {
    this.stopLoop()
    this.clearEditOnly()
  }

  cancel() {
    this.run = null
    this.lastRun = null
    this.clearTransient()
    this.emit()
  }

  /**
   * Advance the director timeline deterministically by `ms`. Useful for tests
   * and visual-lab frame capture.
   */
  step(ms: number) {
    const dt = Math.max(0, ms)
    if (this.useVirtualClock) this.virtualNow += dt
    else this.stepOffset += dt
    this.advance(dt, this.currentTime())
  }

  private advance(_dt: number, now: number) {
    if (this.balanceStarted !== null && this.run) {
      const age = now - this.balanceStarted
      const stage = age < 450 ? 'capture' : age < 1150 ? 'wait' : 'write'
      this.runStartedAt = this.balanceStarted + (stage === 'capture' ? 0 : stage === 'wait' ? 450 : 1150)
      if (stage !== this.run.stage) this.run = { ...this.run, stage, cards: stage === 'write' ? 1 : 0 }
      if (age >= 2000) this.endBalance()
      else if (age >= 1800) {
        this.lastRun = this.run
        this.runExitStarted = this.balanceStarted + 1800
        this.balanceStarted = null
        this.run = null
      }
    }
    // Expire selection ring
    if (this.selectionRing && now - this.selectionRing.started >= this.selectionRing.duration) {
      this.selectionRing = null
    }
    // Expire error shrug
    if (this.errorBeat !== null && now - this.errorBeat >= ERROR_BEAT_MS) {
      this.errorBeat = null
    }
    // Expire bench exit fold-away
    if (this.runExitStarted !== null && now - this.runExitStarted >= EXIT_MS) {
      this.runExitStarted = null
      this.lastRun = null
    }

    // Advance edit sequence phases
    if (this.lead && this.phase !== 'idle' && this.phase !== 'cue' && this.phase !== 'bench') {
      if (this.interruptStarted !== null) {
        if (now - this.interruptStarted >= INTERRUPT_MS) {
          const pending = this.pendingEdit
          if (pending) {
            this.startEdit(pending.lead, pending.support, pending.collapsed, pending.duration, now)
            return
          }
          this.lead = null
          this.support = null
          this.interruptStarted = null
          this.phase = this.run ? 'bench' : 'idle'
        }
      } else {
        const elapsed = Math.max(0, now - this.editStarted)
        const enterMs = this.collapsed ? 80 : ENTER_MS
        const settleMs = this.collapsed ? 80 : SETTLE_MS
        const exitMs = this.collapsed ? 80 : EXIT_MS
        const workMs = Math.max(120, this.editDuration - enterMs - settleMs - exitMs)

        if (elapsed < enterMs) {
          this.phase = 'enter'
        } else if (elapsed < enterMs + workMs) {
          this.phase = 'work'
        } else if (elapsed < enterMs + workMs + settleMs) {
          this.phase = 'settle'
        } else if (elapsed < enterMs + workMs + settleMs + exitMs) {
          this.phase = 'exit'
        } else {
          this.lead = null
          this.support = null
          this.collapsed = false
          this.phase = this.run ? 'bench' : 'idle'
        }
      }
    } else if (this.phase === 'idle' && this.run) {
      this.phase = 'bench'
    } else if (this.phase === 'bench' && !this.run && this.runExitStarted === null) {
      this.phase = 'idle'
    }

    this.emit()
    if (this.isAnimating() && this.active && !this.hidden) this.schedule()
    else this.stopLoop()
  }

  getSnapshot(): DirectorSnapshot {
    if (this.snapshotCache) return this.snapshotCache
    const now = this.currentTime()
    const enterMs = this.collapsed ? 80 : ENTER_MS
    const settleMs = this.collapsed ? 80 : SETTLE_MS
    const exitMs = this.collapsed ? 80 : EXIT_MS
    const workMs = Math.max(120, this.editDuration - enterMs - settleMs - exitMs)
    const total = enterMs + workMs + settleMs + exitMs

    let t = 0
    let phaseT = 0
    let elapsed = 0
    let domToken: string | null = null
    let domStrength = 0

    if (this.lead && this.phase !== 'idle' && this.phase !== 'cue' && this.phase !== 'bench') {
      if (this.interruptStarted !== null) {
        elapsed = now - this.editStarted
        t = Math.max(0, Math.min(1, elapsed / total))
        phaseT = Math.max(0, Math.min(1, (now - this.interruptStarted) / INTERRUPT_MS))
        domToken = this.lead.kind
        domStrength = (1 - phaseT) * this.lead.intensity
      } else {
        elapsed = Math.max(0, now - this.editStarted)
        t = Math.max(0, Math.min(1, elapsed / total))
        if (this.phase === 'enter') {
          phaseT = Math.min(1, elapsed / enterMs)
          domStrength = phaseT * this.lead.intensity
        } else if (this.phase === 'work') {
          phaseT = Math.min(1, (elapsed - enterMs) / workMs)
          domStrength = this.lead.intensity
        } else if (this.phase === 'settle') {
          phaseT = Math.min(1, (elapsed - enterMs - workMs) / settleMs)
          domStrength = (1 - phaseT * 0.4) * this.lead.intensity
        } else if (this.phase === 'exit') {
          phaseT = Math.min(1, (elapsed - enterMs - workMs - settleMs) / exitMs)
          domStrength = (1 - phaseT) * 0.6 * this.lead.intensity
        }
        domToken = this.lead.kind
      }
    } else if (this.cueLead && this.phase === 'cue') {
      elapsed = Math.max(0, now - this.cueStarted)
      phaseT = Math.min(1, elapsed / CUE_MS)
      domToken = this.cueLead.kind
      domStrength = 0.25
    } else if (this.run) {
      elapsed = Math.max(0, now - this.runStartedAt)
      domToken = `bench-${this.run.stage}`
      domStrength = 0.35
    } else if (this.runExitStarted !== null && this.lastRun) {
      const exitMs = EXIT_MS
      const p = Math.min(1, Math.max(0, (now - this.runExitStarted) / exitMs))
      elapsed = Math.max(0, this.runExitStarted - this.runStartedAt)
      phaseT = p
      domToken = `bench-${this.lastRun.stage}`
      domStrength = (1 - p) * 0.35
    }

    const errorT = this.errorBeat !== null
      ? Math.max(0, Math.min(1, (now - this.errorBeat) / ERROR_BEAT_MS))
      : 0

    const activeRun = this.run ?? (this.runExitStarted !== null ? this.lastRun : null)
    const runExiting = !this.run && this.runExitStarted !== null

    const snap: DirectorSnapshot = {
      enabled: this.enabled,
      reducedMotion: this.reducedMotion,
      suspended: this.suspended,
      active: this.active,
      phase: runExiting && (this.phase === 'idle' || this.phase === 'bench') ? 'exit' : this.phase,
      run: activeRun,
      lead: this.lead,
      support: this.support,
      cueLead: this.cueLead,
      selectionRing: this.selectionRing && {
        ...this.selectionRing, elapsed: Math.max(0, now - this.selectionRing.started),
      },
      t,
      phaseT,
      elapsed,
      seq: this.seq,
      collapsed: this.collapsed,
      errorBeat: this.errorBeat,
      errorT,
      domToken,
      domStrength: this.active ? domStrength : 0,
      fromCue: this.fromCue && !!this.lead,
    }
    this.snapshotCache = snap
    return snap
  }

  destroy() {
    this.stopLoop()
    this.listeners.clear()
  }
}

export function createPlayfulDirector(env?: DirectorEnv): PlayfulDirector {
  return new PlayfulDirector(env)
}

export const playfulDirector = new PlayfulDirector()
