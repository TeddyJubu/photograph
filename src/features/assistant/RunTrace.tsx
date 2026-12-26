import { stageLabel, useElapsed, type AgentStage } from './activity'
import { Plan, type PlanStep } from './elements/Plan'

/** One guided request: inspect, consult the guide, propose, review. */
export type Run = {
  started: number
  stage: AgentStage
  /** Current step label, e.g. 'Comparing before and after'. */
  detail: string
  /** Every step label reached, in order. */
  steps: string[]
  /** Loaded skill guidance, e.g. 'landscape · Pass 2 · E-005'. */
  guide?: string
  /** Seconds the whole request took, once it ended. */
  finished?: number
  outcome?: 'done' | 'error' | 'stopped'
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// What the assistant is doing, as AI Elements: a Plan of the steps it visited.
export function RunTrace({ run, name, cards }: { run: Run; name: string; cards: number }) {
  const live = !run.outcome
  const seconds = useElapsed(live ? run.started : undefined)

  const steps: PlanStep[] = run.steps.map((title, i) => ({
    title,
    status: i < run.steps.length - 1 || run.outcome === 'done' ? 'done'
      : run.outcome === 'error' ? 'error' : live ? 'running' : 'pending',
  }))
  const title = live ? run.detail || stageLabel(run.stage, name)
    : run.outcome === 'done' ? `Done in ${run.finished}s`
      : run.outcome === 'error' ? `Failed after ${run.finished}s` : `Stopped after ${run.finished}s`
  const description = live ? `${seconds}s`
    : run.outcome === 'done' && cards ? plural(cards, 'suggestion') : undefined

  return <div className="run-trace">
    <span className="sr-only" role="status" aria-live="polite">{title}</span>
    <Plan key={run.started} title={title} running={live} failed={run.outcome === 'error'} steps={steps}
      defaultOpen={run.outcome === 'error' || undefined}
      description={description} />
    {run.guide && <p className="chat-note run-guide">{run.guide}</p>}
  </div>
}
