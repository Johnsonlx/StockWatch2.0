import '@fontsource-variable/hanken-grotesk'
import './theme.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startPrivacy } from './ui/privacy'
import { startUpdates } from './ui/update'
import { watchErrors } from './data/errors'
import { startTheme } from './ui/theme'

startTheme()
watchErrors()
startUpdates()
startPrivacy()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
