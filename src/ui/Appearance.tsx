import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow, type Theme } from '@tauri-apps/api/window'
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { Moon, Sun } from 'lucide-react'
import { useLayoutEffect, useState } from 'react'

const key = 'photograph.theme'

function initialTheme(): Theme {
  const saved = localStorage.getItem(key)
  if (saved === 'light' || saved === 'dark') return saved
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function Appearance() {
  const [theme, setTheme] = useState(initialTheme)
  const [failed, setFailed] = useState(false)

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    if (isTauri()) {
      getCurrentWindow().setTheme(theme).then(() => setFailed(false), () => setFailed(true))
    }
  }, [theme])

  return (
    <>
      {failed && <span role="alert">Window appearance could not be synced.</span>}
      <SegmentedControl
        className="appearance" aria-label="Appearance" value={theme}
        onValueChange={value => {
          if (value === 'light' || value === 'dark') {
            setTheme(value)
            localStorage.setItem(key, value)
          }
        }}
      >
        <SegmentedControlItem value="light" aria-label="Light" title="Light"><Sun /></SegmentedControlItem>
        <SegmentedControlItem value="dark" aria-label="Dark" title="Dark"><Moon /></SegmentedControlItem>
      </SegmentedControl>
    </>
  )
}
