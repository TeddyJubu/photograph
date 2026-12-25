import { describe, expect, it, vi } from 'vitest'
import { createPlayfulDirector, type DirectorEnv, type PlayfulDirector } from '../director'
import { createNoopBackend, type PlayfulPhase, type StageRect } from '../renderer/backend'
import type { EditToken } from '../tokens'

function token(overrides: Partial<EditToken> & Pick<EditToken, 'kind'>): EditToken {
  return {
    sign: 1,
    intensity: 0.5,
    rawDelta: 1,
    ...overrides,
  }
}

function createHarness(opts?: { initialEnabled?: boolean; initialReducedMotion?: boolean }) {
  let time = 0
  let nextId = 1
  const queue = new Map<number, (ts: number) => void>()
  const rafCalls = { scheduled: 0, cancelled: 0 }
  const onPersistEnabled = vi.fn<(enabled: boolean) => void>()

  const env: DirectorEnv = {
    now: () => time,
    raf: cb => {
      rafCalls.scheduled++
      const id = nextId++
      queue.set(id, cb)
      return id
    },
    cancelRaf: id => {
      if (queue.delete(id)) rafCalls.cancelled++
    },
    initialEnabled: opts?.initialEnabled ?? true,
    initialReducedMotion: opts?.initialReducedMotion ?? false,
    onPersistEnabled,
  }

  const director = createPlayfulDirector(env)

  // Advance the fake clock before calling director.step(0) so emit()/getSnapshot()
  // observe the exact same timestamp as advance().
  const advance = (ms: number) => {
    time += ms
    director.step(0)
  }

  const flushRaf = (ms: number) => {
    const callbacks = Array.from(queue.values())
    queue.clear()
    time += ms
    for (const cb of callbacks) cb(time)
  }

  return {
    director,
    onPersistEnabled,
    rafCalls,
    pendingRaf: () => queue.size,
    getTime: () => time,
    advance,
    flushRaf,
  }
}

function sampleStage(): StageRect {
  return {
    width: 1200,
    height: 800,
    photo: { left: 100, top: 80, width: 1000, height: 640 },
  }
}

describe('PlayfulDirector', () => {
  it('runs the offline machine once and gives precedence to a real edit', () => {
    const h = createHarness()
    h.director.playBalance()
    expect(h.director.getSnapshot().run?.stage).toBe('capture')
    h.advance(600)
    expect(h.director.getSnapshot().run?.stage).toBe('wait')
    h.advance(700)
    expect(h.director.getSnapshot().run?.stage).toBe('write')
    h.advance(950)
    expect(h.director.getSnapshot().run).toBeNull()
    expect(h.pendingRaf()).toBe(0)
    h.director.playBalance()
    h.director.playEdit([token({ kind: 'contrast' })])
    expect(h.director.getSnapshot().run).toBeNull()
    expect(h.director.getSnapshot().lead?.kind).toBe('contrast')
  })

  it('accepts preview throughout the offline run, including its exit', () => {
    for (const age of [0, 500, 1500, 1900, 2050]) {
      const h = createHarness()
      h.director.playBalance()
      h.advance(age)
      h.director.cue([token({ kind: 'exposure' })])
      expect(h.director.getSnapshot().phase).toBe('cue')
      expect(h.director.getSnapshot().run).toBeNull()
      h.director.destroy()
    }
  })

  it('parks the preview without spinning an idle animation loop', () => {
    const h = createHarness()
    h.director.cue([token({ kind: 'temp' })])
    h.flushRaf(500)
    expect(h.director.getSnapshot().phase).toBe('cue')
    expect(h.pendingRaf()).toBe(0)
    h.director.cue([token({ kind: 'temp', rawDelta: 22 })])
    expect(h.director.getSnapshot().cueLead?.rawDelta).toBe(22)
  })

  it('starts idle and schedules zero requestAnimationFrame callbacks', () => {
    const h = createHarness()
    const snap = h.director.getSnapshot()
    expect(snap.phase).toBe('idle')
    expect(snap.active).toBe(true)
    expect(snap.lead).toBeNull()
    expect(snap.support).toBeNull()
    expect(snap.run).toBeNull()
    expect(h.rafCalls.scheduled).toBe(0)
    expect(h.pendingRaf()).toBe(0)
    h.director.destroy()
  })

  it('drives a full playEdit sequence through enter -> work -> settle -> exit -> idle and stops rAF', () => {
    const h = createHarness()
    const phases: PlayfulPhase[] = []
    h.director.subscribe(snap => {
      if (phases[phases.length - 1] !== snap.phase) phases.push(snap.phase)
    })

    // intensity 1 => duration 1800ms (enter 220, work 1140, settle 240, exit 200)
    h.director.playEdit([token({ kind: 'exposure', intensity: 1 }), token({ kind: 'temp', sign: -1, intensity: 0.6 })])
    expect(h.director.getSnapshot().phase).toBe('enter')
    expect(h.director.getSnapshot().lead?.kind).toBe('exposure')
    expect(h.director.getSnapshot().support?.kind).toBe('temp')
    expect(h.pendingRaf()).toBe(1)

    h.advance(100)
    expect(h.director.getSnapshot().phase).toBe('enter')
    expect(h.director.getSnapshot().phaseT).toBeCloseTo(100 / 220, 4)

    h.advance(200) // t = 300 -> work
    expect(h.director.getSnapshot().phase).toBe('work')
    expect(h.pendingRaf()).toBe(1)

    h.advance(1100) // t = 1400 -> settle
    expect(h.director.getSnapshot().phase).toBe('settle')
    expect(h.pendingRaf()).toBe(1)

    h.advance(250) // t = 1650 -> exit
    expect(h.director.getSnapshot().phase).toBe('exit')
    expect(h.pendingRaf()).toBe(1)

    h.advance(200) // t = 1850 -> idle
    const done = h.director.getSnapshot()
    expect(done.phase).toBe('idle')
    expect(done.lead).toBeNull()
    expect(done.support).toBeNull()
    expect(done.domStrength).toBe(0)
    expect(h.pendingRaf()).toBe(0)
    expect(phases).toEqual(['enter', 'work', 'settle', 'exit', 'idle'])

    // Also verify rAF loop callback advances cleanly
    h.advance(1000)
    h.director.playEdit([token({ kind: 'contrast', intensity: 0.25 })])
    expect(h.pendingRaf()).toBe(1)
    h.flushRaf(16)
    expect(h.director.getSnapshot().phase).toBe('enter')
    expect(h.pendingRaf()).toBe(1)
    h.director.destroy()
  })

  it('interrupts active edit with ~120ms fade-out and collapses rapid edits within 800ms to ~400ms', () => {
    const h = createHarness()

    h.director.playEdit([token({ kind: 'exposure', intensity: 1 })])
    const seq1 = h.director.getSnapshot().seq
    expect(h.director.getSnapshot().phase).toBe('enter')
    expect(h.director.getSnapshot().collapsed).toBe(false)

    // Second edit 200ms later (< 800ms throttle window) interrupts active edit
    h.advance(200)
    h.director.playEdit([token({ kind: 'contrast', sign: -1, intensity: 1 })])
    const mid = h.director.getSnapshot()
    expect(mid.phase).toBe('exit')
    expect(mid.lead?.kind).toBe('exposure')
    expect(mid.seq).toBe(seq1)

    // Still fading at +60ms
    h.advance(60)
    const fading = h.director.getSnapshot()
    expect(fading.phase).toBe('exit')
    expect(fading.lead?.kind).toBe('exposure')
    expect(fading.phaseT).toBeCloseTo(0.5, 4)

    // At +120ms total interrupt duration, replacement starts in collapsed (~400ms) mode
    h.advance(60)
    const replaced = h.director.getSnapshot()
    expect(replaced.phase).toBe('enter')
    expect(replaced.lead?.kind).toBe('contrast')
    expect(replaced.collapsed).toBe(true)
    expect(replaced.seq).toBe(seq1 + 1)

    // Collapsed timings: enter 80, work 160, settle 80, exit 80 (total 400ms)
    h.advance(120)
    expect(h.director.getSnapshot().phase).toBe('work')
    h.advance(140)
    expect(h.director.getSnapshot().phase).toBe('settle')
    h.advance(80)
    expect(h.director.getSnapshot().phase).toBe('exit')
    h.advance(80)
    expect(h.director.getSnapshot().phase).toBe('idle')
    expect(h.pendingRaf()).toBe(0)

    // Direct rapid edit without an active edit (via cancel within 800ms) also collapses immediately
    h.director.playEdit([token({ kind: 'temp', intensity: 1 })])
    h.advance(100)
    h.director.cancel()
    h.advance(200)
    h.director.playEdit([token({ kind: 'tint', intensity: 1 })])
    expect(h.director.getSnapshot().collapsed).toBe(true)
    expect(h.director.getSnapshot().phase).toBe('enter')
    h.advance(420)
    expect(h.director.getSnapshot().phase).toBe('idle')
    h.director.destroy()
  })

  it('blocks playback, clears transient state, cancels rAF, and persists only enabled changes', () => {
    const h = createHarness()

    // Redundant setEnabled(true) must not persist
    h.director.setEnabled(true)
    expect(h.onPersistEnabled).not.toHaveBeenCalled()

    const disableCheck = (applyOff: (d: PlayfulDirector) => void, applyOn: (d: PlayfulDirector) => void, expectPersist: boolean) => {
      h.onPersistEnabled.mockClear()
      h.director.playEdit([token({ kind: 'exposure', intensity: 1 })])
      h.director.playSelect({ u: 0.4, v: 0.6, kind: 'subject' })
      h.director.triggerErrorBeat()
      expect(h.pendingRaf()).toBe(1)

      applyOff(h.director)
      const off = h.director.getSnapshot()
      expect(off.active).toBe(false)
      expect(off.lead).toBeNull()
      expect(off.selectionRing).toBeNull()
      expect(off.errorBeat).toBeNull()
      expect(off.domStrength).toBe(0)
      expect(h.pendingRaf()).toBe(0)
      expect(h.onPersistEnabled).toHaveBeenCalledTimes(expectPersist ? 1 : 0)
      if (expectPersist) expect(h.onPersistEnabled).toHaveBeenLastCalledWith(false)

      // Calling off again should be a no-op
      applyOff(h.director)
      expect(h.onPersistEnabled).toHaveBeenCalledTimes(expectPersist ? 1 : 0)

      // Blocked while inactive
      h.director.playEdit([token({ kind: 'contrast' })])
      h.director.cue([token({ kind: 'temp' })])
      h.director.playSelect({ u: 0.2, v: 0.8 })
      h.director.triggerErrorBeat()
      expect(h.director.getSnapshot().lead).toBeNull()
      expect(h.director.getSnapshot().cueLead).toBeNull()
      expect(h.director.getSnapshot().selectionRing).toBeNull()
      expect(h.director.getSnapshot().errorBeat).toBeNull()
      expect(h.pendingRaf()).toBe(0)

      applyOn(h.director)
      expect(h.director.getSnapshot().active).toBe(true)
      expect(h.onPersistEnabled).toHaveBeenCalledTimes(expectPersist ? 2 : 0)
      if (expectPersist) expect(h.onPersistEnabled).toHaveBeenLastCalledWith(true)
    }

    disableCheck(d => d.setEnabled(false), d => d.setEnabled(true), true)
    disableCheck(d => d.setReducedMotion(true), d => d.setReducedMotion(false), false)
    disableCheck(d => d.setSuspended(true), d => d.setSuspended(false), false)
    h.director.destroy()
  })

  it('handles cue() when idle, deduplicates identical lead+sign, respects active edits/runs, and cancels cleanly', () => {
    const h = createHarness()
    const listener = vi.fn()
    h.director.subscribe(listener)

    h.director.cue([token({ kind: 'temp', sign: 1 })])
    expect(h.director.getSnapshot().phase).toBe('cue')
    expect(h.director.getSnapshot().cueLead?.kind).toBe('temp')
    expect(h.director.getSnapshot().domToken).toBe('temp')
    expect(listener).toHaveBeenCalledTimes(1)

    // Duplicate lead+sign is deduplicated
    h.director.cue([token({ kind: 'temp', sign: 1 })])
    expect(listener).toHaveBeenCalledTimes(1)

    // Opposite sign updates cue
    h.director.cue([token({ kind: 'temp', sign: -1 })])
    expect(h.director.getSnapshot().cueLead?.sign).toBe(-1)
    expect(listener).toHaveBeenCalledTimes(2)

    // cancelCue returns cleanly to idle and stops rAF
    h.director.cancelCue()
    expect(h.director.getSnapshot().phase).toBe('idle')
    expect(h.director.getSnapshot().cueLead).toBeNull()
    expect(h.pendingRaf()).toBe(0)

    // Does not interrupt an active playEdit
    h.director.playEdit([token({ kind: 'exposure', intensity: 1 })])
    expect(h.director.getSnapshot().phase).toBe('enter')
    h.director.cue([token({ kind: 'contrast' })])
    expect(h.director.getSnapshot().phase).toBe('enter')
    expect(h.director.getSnapshot().cueLead).toBeNull()

    // Finish edit, then ensure cue does not interrupt an active run
    h.advance(1900)
    expect(h.director.getSnapshot().phase).toBe('idle')
    h.director.setRun({ stage: 'wait', label: 'Studying', started: Date.now() })
    expect(h.director.getSnapshot().phase).toBe('bench')
    h.director.cue([token({ kind: 'contrast' })])
    expect(h.director.getSnapshot().phase).toBe('bench')
    expect(h.director.getSnapshot().cueLead).toBeNull()
    h.director.destroy()
  })

  it('tracks setRun stages with monotonic elapsed even for Date.now() timestamps, folds away on null, and expires error beats', () => {
    const h = createHarness()
    const epochStart = Date.now()

    h.director.setRun({ stage: 'capture', label: 'Capturing', started: epochStart })
    let snap = h.director.getSnapshot()
    expect(snap.phase).toBe('bench')
    expect(snap.run?.stage).toBe('capture')
    expect(snap.elapsed).toBe(0)
    expect(h.pendingRaf()).toBe(1)

    h.advance(150)
    snap = h.director.getSnapshot()
    expect(snap.elapsed).toBe(150)

    h.director.setRun({ stage: 'wait', label: 'Studying', started: epochStart + 150 })
    snap = h.director.getSnapshot()
    expect(snap.run?.stage).toBe('wait')
    expect(snap.elapsed).toBe(0)

    h.advance(250)
    expect(h.director.getSnapshot().elapsed).toBe(250)

    h.director.setRun({ stage: 'write', label: 'Writing', started: epochStart + 400 })
    snap = h.director.getSnapshot()
    expect(snap.run?.stage).toBe('write')
    expect(snap.elapsed).toBe(0)

    h.advance(100)
    expect(h.director.getSnapshot().elapsed).toBe(100)

    // Error beat sets errorT > 0 during progression and expires cleanly
    h.director.triggerErrorBeat()
    expect(h.director.getSnapshot().errorBeat).not.toBeNull()
    h.advance(160)
    expect(h.director.getSnapshot().errorT).toBeGreaterThan(0)
    expect(h.director.getSnapshot().errorT).toBeLessThan(1)
    h.advance(200) // total 360ms > 320ms ERROR_BEAT_MS
    expect(h.director.getSnapshot().errorBeat).toBeNull()
    expect(h.director.getSnapshot().errorT).toBe(0)

    // Clearing run folds away smoothly over 200ms then returns to idle and stops rAF
    h.director.setRun(null)
    snap = h.director.getSnapshot()
    expect(snap.run?.stage).toBe('write')
    expect(snap.domStrength).toBeCloseTo(0.35, 4)
    h.advance(100)
    snap = h.director.getSnapshot()
    expect(snap.domStrength).toBeGreaterThan(0)
    expect(snap.domStrength).toBeLessThan(0.35)
    // Elapsed freezes at the stage time when the exit began (write ran 460ms)
    expect(snap.elapsed).toBeCloseTo(460, 4)
    expect(snap.phaseT).toBeCloseTo(0.5, 4)
    h.advance(120)
    snap = h.director.getSnapshot()
    expect(snap.phase).toBe('idle')
    expect(snap.run).toBeNull()
    expect(snap.domStrength).toBe(0)
    expect(h.pendingRaf()).toBe(0)
    h.director.destroy()
  })

  it('sets selectionRing on playSelect, clamps coordinates, and expires after duration', () => {
    const h = createHarness()
    h.director.playSelect({ u: -0.2, v: 1.5, kind: 'sky' })
    const start = h.director.getSnapshot()
    expect(start.selectionRing).not.toBeNull()
    expect(start.selectionRing?.u).toBe(0)
    expect(start.selectionRing?.v).toBe(1)
    expect(start.selectionRing?.kind).toBe('sky')
    expect(h.pendingRaf()).toBe(1)

    h.advance(500)
    expect(h.director.getSnapshot().selectionRing?.elapsed).toBe(500)

    h.advance(500) // total 1000ms > 950ms SELECT_RING_MS
    expect(h.director.getSnapshot().selectionRing).toBeNull()
    expect(h.pendingRaf()).toBe(0)
    h.director.destroy()
  })

  it('exercises createNoopBackend lifecycle and tracks stats cleanly', () => {
    const h = createHarness()
    const backend = createNoopBackend()
    const stage = sampleStage()

    expect(backend.canvas).toBeNull()
    expect(backend.ready).toBe(true)

    backend.resize(stage, 2)
    backend.setPalette({ name: 'dark' })

    h.director.cue([token({ kind: 'temp' })])
    backend.render(h.director.getSnapshot(), stage)
    expect(backend.stats.lastPhase).toBe('cue')
    expect(backend.stats.lastToken).toBe('temp')
    expect(backend.stats.lastBenchStage).toBeNull()

    h.director.setRun({ stage: 'capture', label: 'Capturing', started: Date.now() })
    h.director.playEdit([token({ kind: 'exposure', intensity: 1 })])
    backend.render(h.director.getSnapshot(), stage)
    expect(backend.stats.renders).toBe(2)
    expect(backend.stats.resizes).toBe(1)
    expect(backend.stats.palettes).toBe(1)
    expect(backend.stats.lastPhase).toBe('enter')
    expect(backend.stats.lastToken).toBe('exposure')
    expect(backend.stats.lastBenchStage).toBe('capture')

    backend.dispose()
    expect(backend.stats.disposed).toBe(1)
    h.director.destroy()
  })
})
