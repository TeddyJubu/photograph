import { useLayoutEffect, useState, type RefObject } from 'react'
import { useElapsed, type AgentActivity } from '../assistant/activity'

type Box = { left: number; top: number; width: number; height: number }

// Sweeps a light over the photo while the assistant works, with a caption of
// the current step. Decorative: the panel's status line is what gets announced.
export function AgentScan({ canvas, activity }: { canvas: RefObject<HTMLCanvasElement | null>; activity?: AgentActivity }) {
  const [box, setBox] = useState<Box>()
  const seconds = useElapsed(activity?.started)
  const on = !!activity
  useLayoutEffect(() => {
    const el = canvas.current
    if (!on || !el) return setBox(undefined)
    const measure = () => setBox({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    if (el.parentElement) observer.observe(el.parentElement)
    return () => observer.disconnect()
  }, [on, canvas])
  if (!activity || !box?.width) return null
  return <div className="agent-scan" data-stage={activity.stage} style={box} aria-hidden="true">
    <span className="agent-scan__beam" />
    <span className="agent-scan__caption">
      <span className="agent-scan__dot" />
      {activity.label}
      <span className="agent-scan__time">{seconds}s</span>
    </span>
  </div>
}
