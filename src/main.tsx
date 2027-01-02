import '@fontsource-variable/instrument-sans'
import '@fontsource-variable/newsreader'
import '@fontsource-variable/libre-franklin'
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
// GitHub Pages kann das Einbetten nicht per Server verbieten. In einem fremden Rahmen startet StockWatch deshalb gar nicht erst.
const framed = window.top !== window.self && import.meta.env.VITE_DEMO !== '1'
watchErrors()
startUpdates()
startPrivacy()
createRoot(document.getElementById('root')!).render(<StrictMode>{framed ? <p className="center">StockWatch läuft aus Sicherheitsgründen nicht innerhalb anderer Seiten. <a href={location.href} target="_blank" rel="noreferrer">In eigenem Fenster öffnen</a></p> : <App />}</StrictMode>)
