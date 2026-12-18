import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/app.css'
import './ui/ui.css'
import { App } from './App'
import { migratePreferences } from './storage/library'

migratePreferences()

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
)
