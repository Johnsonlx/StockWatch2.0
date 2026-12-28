import { useSyncExternalStore } from 'react'
import { useDepot } from '../data/hooks'

/** Gewähltes Depot für Dashboard, Portfolio, Trades, Dividenden und Buchungen. Gilt für dieses Gerät. */
const KEY = 'stockwatch.depot'
const listeners = new Set<() => void>()
let current: string | null = (() => { try { return localStorage.getItem(KEY) } catch { return null } })()
export function chooseDepot(id: string | null) {
  current = id
  try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY) } catch { /* gilt nur für diese Sitzung */ }
  listeners.forEach(f => f())
}
const useChoice = () => useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, () => current)
/** Wie useDepot(), aber nur mit dem gewählten Depot. Gibt es die Auswahl nicht mehr, gelten alle. */
export const useDepotView = () => useDepot(useChoice())

export function DepotPicker() {
  const d = useDepotView()
  if (d.depots.length < 2) return null
  return <div className="depot-picker"><label htmlFor="depotwahl">Depot</label>
    <select id="depotwahl" value={d.depotId ?? ''} onChange={e => chooseDepot(e.target.value || null)}><option value="">Alle Depots</option>{d.depots.map(x => <option key={x.id} value={x.id}>{x.name}{x.archived ? ' (archiviert)' : ''}</option>)}</select></div>
}
/** Hinweis, wenn das gewählte Depot leer ist, andere aber nicht */
export const EmptyDepot = () => <div className="empty"><h1>Dieses Depot ist noch leer</h1><p>Erfasse hier eine Buchung oder zeige wieder alle Depots.</p><button onClick={() => chooseDepot(null)}>Alle Depots zeigen</button></div>
