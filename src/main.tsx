import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { migratePreferences } from './storage/library'
import './styles/app.css'

migratePreferences()

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
)
