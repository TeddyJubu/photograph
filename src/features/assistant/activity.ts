import { useEffect, useState } from 'react'

// What the assistant is doing right now. The panel shows it as a step list and
// the viewer mirrors it as a scan over the photo, so a request is never silent.
export type AgentStage = 'capture' | 'wait' | 'write'
export type AgentActivity = {
  stage: AgentStage
  label: string
  started: number
  cards?: number
  /** Normalized Point-and-Say target inside the photo sub-rect (0..1, top-left origin). */
  target?: { u: number; v: number }
  /** Kind of selected region, when targeted. */
  selectionKind?: string
}

export function stageLabel(stage: AgentStage, name: string) {
  return stage === 'capture' ? 'Capturing the photo'
    : stage === 'wait' ? `${name} is studying the photo`
      : `${name} is writing suggestions`
}

/** Whole seconds since `started`, ticking while a start time is set. */
export function useElapsed(started?: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (started === undefined) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [started])
  return started === undefined ? 0 : Math.max(0, Math.floor((now - started) / 1000))
}
