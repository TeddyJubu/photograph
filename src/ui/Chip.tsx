import { Toggle as SdkToggle } from '@ui-sdk/react/toggle'
import type { ComponentProps } from 'react'
import { cx } from './cx'

type SdkToggleProps = ComponentProps<typeof SdkToggle>

export type ChipProps = Omit<SdkToggleProps, 'className'> & { className?: string }

/** Option chip: a toggle with the shared chip look (selected = accent tint). */
export function Chip({ className, ...rest }: ChipProps) {
  return <SdkToggle {...rest} className={cx('ui-chip', className)} />
}

export type IconToggleProps = Omit<SdkToggleProps, 'className'> & { className?: string }

/** Icon-only toggle for compact option groups (alignment, view modes). */
export function IconToggle({ className, ...rest }: IconToggleProps) {
  return <SdkToggle {...rest} className={cx('ui-icon-toggle', className)} />
}

export type SwatchProps = Omit<SdkToggleProps, 'className'> & {
  className?: string
  color: string
  /** Human-readable colour name used for the accessible label and tooltip. */
  name: string
}

/** Colour swatch toggle. Labels use a colour name, never the raw hex value. */
export function Swatch({ className, color, name, style, ...rest }: SwatchProps) {
  return (
    <SdkToggle
      {...rest}
      className={cx('ui-swatch', className)}
      style={{ ...style, background: color }}
      aria-label={name}
      title={name}
    />
  )
}
