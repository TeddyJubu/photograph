import { useLayoutEffect, useState, type RefObject } from 'react'
import { Compare } from '../../ui'

type Box = { left: number; top: number; width: number; height: number }

// Before/after slider laid exactly over the photo canvas. The canvas keeps
// showing the edit; `before` holds the unedited render and the slider reveals
// it left of the seam, so dragging only moves a clip, never re-renders.
export function SplitCompare({ canvas, before, divider, onDivider }: {
  canvas: RefObject<HTMLCanvasElement | null>
  before: RefObject<HTMLCanvasElement | null>
  divider: number
  onDivider: (value: number) => void
}) {
  const [box, setBox] = useState<Box>()
  useLayoutEffect(() => {
    const el = canvas.current
    if (!el) return
    const measure = () => setBox({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    if (el.parentElement) observer.observe(el.parentElement)
    return () => observer.disconnect()
  }, [canvas])
  return <Compare className="split-compare" slideMode="drag" label="Before and after" firstImageAlt="before"
    initialSliderPercentage={divider} onpercentagechange={onDivider}
    style={{ position: 'absolute', ...box, visibility: box?.width ? undefined : 'hidden' }}
    firstContent={<><canvas ref={before} className="split-before" /><span className="split-tag">Before</span></>}
    secondContent={<span className="split-tag split-tag--after">After</span>} />
}
