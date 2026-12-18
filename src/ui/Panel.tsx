import type { ComponentProps, ReactNode } from 'react'
import { cx } from './cx'

export function Section({
  title,
  aside,
  first,
  className,
  children,
  ...rest
}: {
  title?: ReactNode
  aside?: ReactNode
  first?: boolean
  className?: string
  children: ReactNode
} & Omit<ComponentProps<'section'>, 'className' | 'children' | 'title'>) {
  return (
    <section
      {...rest}
      className={cx('ui-section', first && 'ui-section--first', className)}
    >
      {title && (
        <div className="ui-section-head">
          <h3 className="ui-section-title">{title}</h3>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="ui-section-head">
      <h3 className="ui-section-title">{children}</h3>
      {aside}
    </div>
  )
}

export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx('ui-note', className)}>{children}</p>
}
