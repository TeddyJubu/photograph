import { stageLabel, useElapsed, type AgentStage } from './activity'
import { replyText } from './cards'
import { Plan, type PlanStep, type PlanStepStatus } from './elements/Plan'
import { Reasoning } from './elements/Reasoning'

/** One request to a model, from capture to the last streamed character. */
export type Run = {
  started: number
  stage: AgentStage
  text: string
  /** Seconds until the first streamed words arrived. */
  firstAt?: number
  /** Seconds the whole request took, once it ended. */
  finished?: number
  outcome?: 'done' | 'error' | 'stopped'
}

const ORDER: AgentStage[] = ['capture', 'wait', 'write']
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// What the assistant is doing, as AI Elements: a Plan of the three steps every
// request takes, then the reply streaming in as Reasoning.
export function RunTrace({ run, name, cards }: { run: Run; name: string; cards: number }) {
  const live = !run.outcome
  const seconds = useElapsed(live ? run.started : undefined)

  const at = run.outcome === 'done' ? ORDER.length : ORDER.indexOf(run.stage)
  const status = (i: number): PlanStepStatus => i < at ? 'done' : i > at ? 'pending'
    : run.outcome === 'error' ? 'error' : run.outcome === 'stopped' ? 'pending' : 'running'
  const chars = run.text.length.toLocaleString()
  const steps: PlanStep[] = [
    { title: 'Capture the photo', status: status(0), detail: 'A 768 px preview and your current adjustments' },
    {
      title: `Ask ${name}`, status: status(1),
      detail: at > 1 ? `Replied after ${run.firstAt ?? 0}s` : at < 1 ? 'Waits for the preview'
        : !live ? 'No reply' : seconds < 8 ? 'Sent. Looking at the photo…'
          : 'Still thinking…',
    },
    {
      title: 'Write suggestions', status: status(2),
      detail: at < 2 ? 'Starts when the first words arrive'
        : run.outcome === 'done' ? cards ? `${plural(cards, 'suggestion')} ready` : 'No usable suggestion'
          : `${cards ? `${cards} ready · ` : ''}${chars} characters received`,
    },
  ]
  const done = steps.filter(step => step.status === 'done').length
  const title = live ? stageLabel(run.stage, name)
    : run.outcome === 'done' ? `Done in ${run.finished}s`
      : run.outcome === 'error' ? `Failed after ${run.finished}s` : `Stopped after ${run.finished}s`
  const reply = replyText(run.text)

  return <div className="run-trace">
    <span className="sr-only" role="status" aria-live="polite">{title}</span>
    <Plan key={run.started} title={title} running={live} failed={run.outcome === 'error'} steps={steps}
      defaultOpen={run.outcome === 'error' || undefined}
      description={`${done} of ${steps.length} done${live ? ` · ${seconds}s` : ''}`} />
    {run.text && <Reasoning key={`r${run.started}`} streaming={live && run.stage === 'write'}
      title={live ? `Reading ${name}'s reply` : `${name}'s reply`} description={`${chars} characters`}>
      {reply || 'Waiting for readable text…'}
    </Reasoning>}
  </div>
}
