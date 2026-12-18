import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { ChevronDown } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cx } from './cx'

// Trace: the building block for agent steps (plan steps, reasoning, tool calls).
// Same anatomy as shadcn/ui Trace, built on ui-sdk's Collapsible:
//   Trace > TraceLine > TraceIcon, TraceTitle, TraceDescription
//   Trace > TraceCollapsible > TraceCollapsibleTrigger (wraps a TraceLine) + TraceCollapsibleContent
// Every part renders a span or button so a line can sit inside a trigger.

/** running shimmers the title, pending dims the line, error marks it failed, none means done. */
export type TraceStatus = 'running' | 'pending' | 'error'

export function Trace({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="trace" className={cx('ui-trace', className)} {...props} />
}

export function TraceLine({ status, className, ...props }: ComponentProps<'span'> & { status?: TraceStatus }) {
  return <span data-slot="trace-line" data-status={status ?? 'done'} className={cx('ui-trace-line', className)} {...props} />
}

export function TraceIcon({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="trace-icon" aria-hidden="true" className={cx('ui-trace-icon', className)} {...props} />
}

export function TraceTitle({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="trace-title" className={cx('ui-trace-title', className)} {...props} />
}

export function TraceDescription({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="trace-description" className={cx('ui-trace-description', className)} {...props} />
}

type Classed<T> = Omit<T, 'className'> & { className?: string }

export function TraceCollapsible({ className, ...props }: Classed<ComponentProps<typeof Collapsible>>) {
  return <Collapsible className={cx('ui-trace-collapsible', className)} {...props} />
}

export function TraceCollapsibleTrigger({ className, children, ...props }: Classed<Omit<ComponentProps<typeof CollapsibleTrigger>, 'children'>> & { children?: ReactNode }) {
  return <CollapsibleTrigger className={cx('ui-trace-trigger', className)} {...props}>
    {children}
    <ChevronDown className="ui-trace-chevron" aria-hidden="true" />
  </CollapsibleTrigger>
}

export function TraceCollapsibleContent({ className, ...props }: Classed<ComponentProps<typeof CollapsiblePanel>>) {
  return <CollapsiblePanel className={cx('ui-trace-content', className)} {...props} />
}
