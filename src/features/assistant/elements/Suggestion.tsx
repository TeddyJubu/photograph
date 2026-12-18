import type { ComponentProps } from 'react'
import { Button, cx, type UiButtonProps } from '../../../ui'

// Suggestion (AI Elements): a short prompt you can send in one click.

export function Suggestions({ className, ...props }: ComponentProps<'div'>) {
  return <div role="group" className={cx('ai-suggestions', className)} {...props} />
}

type SuggestionProps = Omit<UiButtonProps, 'onClick' | 'children'> & {
  suggestion: string
  onClick?: (suggestion: string) => void
  children?: UiButtonProps['children']
}

export function Suggestion({ suggestion, onClick, children, className, ...props }: SuggestionProps) {
  return <Button size="sm" className={cx('ai-suggestion', className)} onClick={() => onClick?.(suggestion)} {...props}>
    {children ?? suggestion}
  </Button>
}
