import { Button as SdkButton, type ButtonProps } from '@ui-sdk/react/button'
import type { ReactNode } from 'react'
import { cx } from './cx'

export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'danger'
export type ButtonSize = 'md' | 'sm' | 'icon'

export type UiButtonProps = Omit<ButtonProps, 'className'> & {
  variant?: ButtonVariant
  size?: ButtonSize
  className?: string
}

export function Button({ variant = 'default', size = 'md', className, ...rest }: UiButtonProps) {
  return (
    <SdkButton
      {...rest}
      className={cx(
        'ui-btn',
        variant !== 'default' && `ui-btn--${variant}`,
        size !== 'md' && `ui-btn--${size}`,
        className,
      )}
    />
  )
}

export type IconButtonProps = Omit<UiButtonProps, 'size' | 'children'> & {
  /** Accessible name for the icon-only control. */
  'aria-label': string
  title?: string
  children: ReactNode
}

/** Square icon-only button. Ghost by default; pass variant="primary" for emphasis. */
export function IconButton({ variant = 'ghost', className, ...rest }: IconButtonProps) {
  return <Button {...rest} variant={variant} size="icon" className={cx('ui-icon-btn', className)} />
}
