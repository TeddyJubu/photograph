import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow, type Theme } from '@tauri-apps/api/window'
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { Moon, Sun } from 'lucide-react'
import { useLayoutEffect, useState } from 'react'

const key = 'photograph.theme'
const THEME_COLORS: Record<Theme, string> = { light: '#f3f4f5', dark: '#101112' }

function savedTheme(): Theme | null {
  const saved = localStorage.getItem(key)
  return saved === 'light' || saved === 'dark' ? saved : null
}

// Studio defaults to dark; only an explicit choice switches to light.
function initialTheme(): Theme {
  return savedTheme() ?? 'dark'
}

function syncThemeColor(theme: Theme) {
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.append(meta)
  }
  meta.content = THEME_COLORS[theme]
}

export function Appearance() {
  const [theme, setTheme] = useState(initialTheme)
  const [failed, setFailed] = useState(false)

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    syncThemeColor(theme)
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
        <SegmentedControlItem value="light" aria-label="Light" title="Light"><Sun aria-hidden="true" /></SegmentedControlItem>
        <SegmentedControlItem value="dark" aria-label="Dark" title="Dark"><Moon aria-hidden="true" /></SegmentedControlItem>
      </SegmentedControl>
    </>
  )
}
