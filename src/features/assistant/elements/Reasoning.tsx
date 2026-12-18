import { Brain } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle } from '../../../ui'

// Reasoning (AI Elements): the agent's text as it streams. A plain line until
// text arrives, open while streaming, closed when done; the user's choice wins.

type Props = {
  streaming: boolean
  title: ReactNode
  description?: ReactNode
  defaultOpen?: boolean
  children?: ReactNode
}

export function Reasoning({ streaming, title, description, defaultOpen, children }: Props) {
  const [chosen, setChosen] = useState<boolean>()
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = body.current
    if (streaming && el) el.scrollTop = el.scrollHeight
  })
  const line = <TraceLine status={streaming ? 'running' : undefined}>
    <TraceIcon><Brain /></TraceIcon>
    <TraceTitle>{title}</TraceTitle>
    {description && <TraceDescription>{description}</TraceDescription>}
  </TraceLine>
  if (!children) return <Trace className="ai-reasoning">{line}</Trace>
  return <Trace className="ai-reasoning">
    <TraceCollapsible open={chosen ?? defaultOpen ?? streaming} onOpenChange={next => setChosen(next)}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <div ref={body} className="ai-reasoning-text">
          {children}
          {streaming && <i className="ai-caret" aria-hidden="true" />}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
}
