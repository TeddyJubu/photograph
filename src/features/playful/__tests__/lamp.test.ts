import { describe, expect, it } from 'vitest'
import { createPlayfulDirector, type DirectorEnv, type PlayfulDirector } from '../director'
import type { EditToken } from '../tokens'
import { lampLayout, lampPose } from '../workshop'
import type { StageRect } from '../renderer/backend'

function token(overrides: Partial<EditToken> & Pick<EditToken, 'kind'>): EditToken {
  return { sign: 1, intensity: 0.5, rawDelta: 1, ...overrides }
}

function createHarness() {
  let time = 0
  const env: DirectorEnv = {
    now: () => time,
    raf: () => 0,
    cancelRaf: () => {},
    initialEnabled: true,
    initialReducedMotion: false,
    onPersistEnabled: () => {},
  }
  const director: PlayfulDirector = createPlayfulDirector(env)
  const advance = (ms: number) => {
    time += ms
    director.step(0)
  }
  return { director, advance }
}

const airyRect: StageRect = {
  width: 1400,
  height: 900,
  photo: { left: 150, top: 120, width: 800, height: 620 },
}

const compactRect: StageRect = {
  width: 1200,
  height: 800,
  photo: { left: 0, top: 0, width: 1200, height: 800 },
}

describe('lampLayout', () => {
  it('parks the lamp on an airy right mat beside the photo', () => {
    const layout = lampLayout(airyRect)
    expect(layout.compact).toBe(false)
    expect(layout.x).toBeGreaterThan(950)
    expect(layout.x).toBeLessThanOrEqual(airyRect.width)
    expect(layout.textX).toBeLessThan(layout.x)
    expect(layout.y).toBeGreaterThan(airyRect.height / 2)
    expect(layout.textY).toBeGreaterThan(layout.y)
    expect(layout.unit).toBeGreaterThan(0)
    expect(layout.unit).toBeLessThanOrEqual(128)
  })

  it('drops to the compact corner when the photo fills the stage', () => {
    const layout = lampLayout(compactRect)
    expect(layout.compact).toBe(true)
    expect(layout.x).toBeGreaterThan(0)
    expect(layout.x).toBeLessThanOrEqual(compactRect.width)
    expect(layout.y).toBeGreaterThan(compactRect.height - 60)
    expect(layout.textX - 74).toBeGreaterThan(layout.x + 16)
    expect(layout.textY).toBeLessThan(compactRect.height)
  })
})

describe('lampPose', () => {
  it('stays stable once the preview pose settles', () => {
    const h = createHarness()
    h.director.cue([token({ kind: 'contrast' })])
    h.advance(500)
    const early = lampPose(h.director.getSnapshot())
    h.advance(2500)
    const late = lampPose(h.director.getSnapshot())
    expect(early.rise).toBeCloseTo(1, 5)
    expect(late.rise).toBeCloseTo(1, 5)
    expect(late.opacity).toBeCloseTo(1, 5)
    for (const key of ['rise', 'lean', 'tilt', 'light', 'opacity'] as const) {
      expect(late[key]).toBeCloseTo(early[key], 5)
    }
  })

  it('nods once while a real edit commits, then rests', () => {
    const h = createHarness()
    h.director.playEdit([token({ kind: 'contrast' })])
    let nodTilt = -Infinity
    let settleTilt: number | null = null
    for (let i = 0; i < 40; i++) {
      h.advance(100)
      const snap = h.director.getSnapshot()
      const pose = lampPose(snap)
      if (snap.phase === 'work') nodTilt = Math.max(nodTilt, pose.tilt)
      if (snap.phase === 'settle' && settleTilt === null) settleTilt = pose.tilt
    }
    expect(nodTilt).toBeGreaterThan(-Infinity)
    expect(settleTilt).not.toBeNull()
    expect(nodTilt).toBeGreaterThan(settleTilt!)
  })

  it('passes from held preview to Apply without blinking or folding', () => {
    const h = createHarness()
    const edit = [token({ kind: 'exposure' })]
    h.director.cue(edit)
    h.advance(500)
    const held = lampPose(h.director.getSnapshot())
    h.director.playEdit(edit)
    expect(lampPose(h.director.getSnapshot())).toEqual(held)
  })

  it('does not restart the nod while the lamp fades', () => {
    const h = createHarness()
    h.director.playBalance()
    h.advance(1750)
    const ready = lampPose(h.director.getSnapshot())
    h.advance(150)
    const leaving = lampPose(h.director.getSnapshot())
    expect(leaving.lean).toBeCloseTo(ready.lean)
    expect(leaving.opacity).toBeCloseTo(0.5)
  })

  it('aims the head differently at targets above and below centre', () => {
    const h = createHarness()
    h.director.playEdit([token({ kind: 'exposure', target: { u: 0.5, v: 0.15 } })])
    h.advance(600)
    const above = lampPose(h.director.getSnapshot())

    const h2 = createHarness()
    h2.director.playEdit([token({ kind: 'exposure', target: { u: 0.5, v: 0.85 } })])
    h2.advance(600)
    const below = lampPose(h2.director.getSnapshot())

    expect(above.tilt).toBeLessThan(below.tilt)
    expect(Math.abs(below.tilt - above.tilt)).toBeGreaterThan(0.2)
  })
})
