import { Slider as SdkSlider, SliderControl, SliderThumb, SliderTrack } from '@ui-sdk/react/slider'
import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import { cx } from './cx'

export type SliderProps = {
  label?: string
  /** Accessible name when the visible label is hidden (compact rows). */
  ariaLabel?: string
  value: number
  min: number
  max: number
  step?: number
  /** Value restored on double-click and on Delete/Backspace. Defaults to 0 or min. */
  defaultValue?: number
  format?: (value: number) => string
  /** CSS gradient for the track; the fill is hidden so the gradient stays readable. */
  gradient?: string
  disabled?: boolean
  title?: string
  /** Compact mode hides the visible label and right-aligns the readout. */
  compact?: boolean
  className?: string
  onPreview: (value: number) => void
  onCommit: (value: number) => void
}

export function Slider({
  label,
  ariaLabel,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  format = (v: number) => String(Math.round(v)),
  gradient,
  disabled,
  title,
  compact,
  className,
  onPreview,
  onCommit,
}: SliderProps) {
  const [local, setLocal] = useState<number | null>(null)
  const bipolar = min < 0 && max > 0
  const resetTo = defaultValue ?? (bipolar ? 0 : min)
  const shown = Math.max(min, Math.min(max, local ?? value))
  const span = max - min
  const pct = span > 0 ? ((shown - min) / span) * 100 : 0
  const zero = bipolar ? ((0 - min) / span) * 100 : 0
  const fillLeft = bipolar ? Math.min(pct, zero) : 0
  const fillWidth = bipolar ? Math.abs(pct - zero) : pct
  const name = ariaLabel ?? label ?? ''
  const rounded = (v: number) => Math.round(v * 1e4) / 1e4

  const trackStyle = gradient
    ? ({ '--ui-slider-track': gradient } as CSSProperties)
    : undefined
  const notchStyle = bipolar
    ? ({ '--ui-slider-zero': `${zero}%` } as CSSProperties)
    : undefined

  function reset() {
    if (disabled || Math.abs(value - resetTo) < 1e-9) return
    setLocal(null)
    onCommit(rounded(resetTo))
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      reset()
    }
  }

  return (
    <div
      className={cx('ui-slider', className)}
      data-bipolar={bipolar || undefined}
      data-compact={compact || undefined}
      data-disabled={disabled || undefined}
      data-dragging={local !== null || undefined}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
    >
      <div className="ui-slider__head">
        {!compact && <span className="ui-slider__label">{label}</span>}
        <output className="ui-slider__value" aria-hidden="true">{format(shown)}</output>
      </div>
      <SdkSlider
        value={shown}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        aria-label={name}
        format={v => format(Number(v))}
        onValueChange={v => {
          if (typeof v !== 'number') return
          const next = rounded(v)
          setLocal(next)
          onPreview(next)
        }}
        onValueCommit={v => {
          if (typeof v !== 'number') return
          const next = rounded(v)
          setLocal(null)
          onCommit(next)
        }}
      >
        <SliderControl
          className="ui-slider__control"
          title={title ? `${title} · Double-click or Delete to reset` : 'Double-click or Delete to reset'}
        >
          <SliderTrack className="ui-slider__track" style={trackStyle}>
            {bipolar && <span className="ui-slider__notch" style={notchStyle} aria-hidden="true" />}
            {!gradient && (
              <span
                className="ui-slider__fill"
                aria-hidden="true"
                style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
              />
            )}
            <SliderThumb className="ui-slider__thumb" aria-label={name} />
          </SliderTrack>
        </SliderControl>
      </SdkSlider>
    </div>
  )
}
