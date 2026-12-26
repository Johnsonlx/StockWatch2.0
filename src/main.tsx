import '@fontsource-variable/hanken-grotesk'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startPrivacy } from './ui/privacy'
import { applyTheme } from './ui/theme'

if (import.meta.env.VITE_DEMO !== '1') applyTheme()
startPrivacy()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
