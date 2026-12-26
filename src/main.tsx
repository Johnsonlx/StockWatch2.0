import '@fontsource-variable/hanken-grotesk'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { applyTheme } from './ui/theme'

if (import.meta.env.VITE_DEMO !== '1') applyTheme()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
