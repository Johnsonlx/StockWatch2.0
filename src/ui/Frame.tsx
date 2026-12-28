/** Rahmen für den Betrieb: Offline-Hinweis, neue Version, Auffangen von Programmfehlern. */
import { Component, type ReactNode } from 'react'
import { moment } from '../core/format'
import { report } from '../data/errors'
import { useOffline } from '../data/offline'
import { applyUpdate, useUpdate } from './update'

export function OfflineBar() {
  const at = useOffline()
  if (at === false) return null
  return <p className="demo-bar" role="status"><b>Ohne Internet.</b> {at ? `Letzter Stand vom ${moment(new Date(at).toISOString())}.` : 'Auf diesem Gerät ist noch kein Stand gespeichert.'} Buchen und Ändern geht erst wieder mit Verbindung.</p>
}
export function UpdateBar() {
  return useUpdate() ? <div className="update-bar" role="status"><span>Eine neue Version von StockWatch ist da.</span><button className="primary" onClick={applyUpdate}>Neu laden</button></div> : null
}
/** `at` ist der gezeigte Bereich: Beim Wechsel gibt es einen neuen Versuch, ohne dass die Seite sonst ihren Zustand verliert. */
export class Catch extends Component<{ children: ReactNode; at?: string }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { report(e) }
  componentDidUpdate(before: { at?: string }) { if (this.state.failed && before.at !== this.props.at) this.setState({ failed: false }) }
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="empty" role="alert"><h1>Hier ist etwas schiefgegangen</h1><p>Deine Daten sind nicht betroffen. Bitte lade StockWatch neu.</p><button className="primary" onClick={() => location.reload()}>Neu laden</button></div>
  }
}
