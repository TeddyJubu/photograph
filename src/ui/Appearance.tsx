import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow, type Theme } from '@tauri-apps/api/window'
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { Moon, Sun } from 'lucide-react'
import { useEffect, useLayoutEffect, useState } from 'react'

const key = 'photograph.theme'
const THEME_COLORS: Record<Theme, string> = { light: '#eeede9', dark: '#111110' }

function savedTheme(): Theme | null {
  const saved = localStorage.getItem(key)
  return saved === 'light' || saved === 'dark' ? saved : null
}

function initialTheme(): Theme {
  return savedTheme() ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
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

  // Follow the OS while the person has not picked a theme by hand.
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      if (!savedTheme()) setTheme(media.matches ? 'dark' : 'light')
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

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
