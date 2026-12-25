import { Circle, CircleCheck, CircleX, LoaderCircle, Route } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle } from '../../../ui'

// Plan (AI Elements): the steps the agent will take, and how far it has got.
// Every step is listed up front; the header summarises progress.

export type PlanStepStatus = 'done' | 'running' | 'pending' | 'error'
export type PlanStep = { title: string; detail?: ReactNode; status: PlanStepStatus }

const ICONS: Record<PlanStepStatus, ReactNode> = {
  done: <CircleCheck />,
  running: <LoaderCircle className="ui-spin" />,
  pending: <Circle />,
  error: <CircleX />,
}

type Props = {
  title: ReactNode
  description?: ReactNode
  steps: PlanStep[]
  /** Shimmers the header. The plan stays open while running unless the user closes it. */
  running?: boolean
  failed?: boolean
  defaultOpen?: boolean
}

export function Plan({ title, description, steps, running = false, failed = false, defaultOpen }: Props) {
  const [chosen, setChosen] = useState<boolean>()
  return <Trace className="ai-plan">
    <TraceCollapsible open={chosen ?? defaultOpen ?? running} onOpenChange={next => setChosen(next)}>
      <TraceCollapsibleTrigger>
        <TraceLine status={running ? 'running' : failed ? 'error' : undefined}>
          <TraceIcon>{failed ? <CircleX /> : <Route />}</TraceIcon>
          <TraceTitle>{title}</TraceTitle>
          {description && <TraceDescription>{description}</TraceDescription>}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent keepMounted>
        <Trace>
          {steps.map((step, i) => <TraceLine key={`${i}:${step.title}`} status={step.status === 'done' ? undefined : step.status}>
            <TraceIcon>{ICONS[step.status]}</TraceIcon>
            <span className="ai-plan-step">
              <TraceTitle>{step.title}</TraceTitle>
              {step.detail && <TraceDescription>{step.detail}</TraceDescription>}
            </span>
          </TraceLine>)}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
}
