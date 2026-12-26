import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { DASH, eur, eurSigned, isPrivate, moment, pctSigned, tone } from '../core/format'
import type { Dec } from '../core/ledger'
import type { Quote } from '../core/types'
import type { DepotState } from '../data/hooks'
import { explain } from '../data/store'

type Toast = { id: number; text: string; kind: 'ok' | 'error' }
let toasts: Toast[] = [], counter = 0
const listeners = new Set<() => void>()
const set = (t: Toast[]) => { toasts = t; listeners.forEach(f => f()) }
export function toast(text: string, kind: Toast['kind'] = 'ok') {
  const id = ++counter
  set([...toasts.filter(t => t.text !== text), { id, text, kind }])
  setTimeout(() => set(toasts.filter(t => t.id !== id)), kind === 'error' ? 9000 : 3500)
}
export function Toasts() {
  const list = useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, () => toasts)
  const ref = useRef<HTMLDivElement>(null)
  // Als Popover in die oberste Ebene, sonst verdeckt ein offener Dialog die Fehlermeldung.
  useEffect(() => { const e = ref.current; if (!e?.showPopover) return; if (e.matches(':popover-open')) e.hidePopover(); if (list.length) e.showPopover() }, [list])
  return <div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite">{list.map(t => <div key={t.id} className={`toast ${t.kind}`}>{t.text}<button className="link" onClick={() => set(toasts.filter(x => x.id !== t.id))}>Schließen</button></div>)}</div>
}

/** Natives Dialogelement: Fokusfalle, Escape und Hintergrundsperre kommen vom Browser. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={e => { e.preventDefault(); onClose() }}>
      <header className="dialog-head"><h2 id={id}>{title}</h2><button className="icon" aria-label="Schließen" onClick={onClose}><Icon name="x" /></button></header>
      {children}
    </dialog>)
}
export function Confirm({ title, text, action, onYes, onClose, busy }: { title: string; text: ReactNode; action: string; onYes: () => void; onClose: () => void; busy?: boolean }) {
  return <Dialog title={title} onClose={onClose}><div className="dialog-body"><p>{text}</p></div>
    <footer className="dialog-foot"><button onClick={onClose}>Abbrechen</button><button className="danger" disabled={busy} onClick={onYes}>{action}</button></footer></Dialog>
}
const PATHS = {
  x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  depot: 'M4 19V9l5 4 5-7 6 5v8z', chart: 'M5 20V11M12 20V4M19 20v-6', hide: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zM12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5M4 20L20 4', star: 'M12 4l2.4 5 5.6.7-4.100 3.800 1.100 5.500-5-2.800-5 2.800 1.100-5.500L4 9.700l5.600-.7z',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zM12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5', line: 'M3 17l6-6 4 4 8-9M15 6h6v6', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
}
export const Icon = ({ name }: { name: keyof typeof PATHS }) => <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>

export const Gain = ({ v, p }: { v: Dec | number | null; p?: Dec | number | null }) => <span className={tone(v)}>{eurSigned(v)}{p !== undefined && p !== null && <small> {pctSigned(p)}</small>}</span>
export const Percent = ({ v }: { v: Dec | number | null }) => <span className={tone(v)}>{pctSigned(v)}</span>
export const Value = ({ v, pricing }: { v: Dec | null; pricing: boolean }) => v ? <>{eur(v)}</> : pricing ? <span className="quiet">lädt …</span> : <span className="quiet" title="Kein Kurs verfügbar">{DASH}</span>
export const Fact = ({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) => <div className="fact"><dt>{label}</dt><dd>{children}</dd>{hint && <dd className="hint">{hint}</dd>}</div>

export function QuoteAge({ q }: { q: Quote | null }) {
  if (!q) return <span className="quiet">Kein Kurs verfügbar</span>
  return <span className={q.stale ? 'warn-text' : 'quiet'}>{q.stale ? 'Veralteter Kurs vom ' : 'Kurs vom '}{moment(q.asOf)}, {q.source}{!q.stale && !q.source.includes('Demo') && ', je nach Börse verzögert'}</span>
}
/** Sammelhinweis zu fehlenden oder veralteten Kursen. */
export function MarketNotice({ d }: { d: DepotState }) {
  const stale = d.positions.filter(p => p.quote?.stale).map(p => p.security.symbol)
  const missing = d.pricing ? [] : d.totals.missing.map(p => p.security.symbol)
  if (d.marketError && !d.quotes.data) return <p className="notice" role="alert">{explain(d.marketError)} Bestand und realisierte Ergebnisse stimmen trotzdem. <button className="link" onClick={() => { void d.quotes.refetch(); void d.fx.refetch() }}>Kurse erneut abrufen</button></p>
  if (!stale.length && !missing.length) return null
  return <p className="notice" role="alert">
    {missing.length > 0 && <>Ohne Kurs und deshalb nicht im Depotwert enthalten: <b>{missing.join(', ')}</b>. </>}
    {stale.length > 0 && <>Kursquelle nicht erreichbar, letzter bekannter Stand bei: <b>{stale.join(', ')}</b>. </>}
    <button className="link" onClick={() => { void d.quotes.refetch(); void d.fx.refetch() }}>Erneut abrufen</button></p>
}
export function Loading({ d }: { d: DepotState }) {
  if (d.depot.error) return <div className="empty" role="alert"><p>{explain(d.depot.error)}</p><button onClick={() => d.depot.refetch()}>Erneut laden</button></div>
  return <p className="center quiet">Depot wird geladen …</p>
}
export function useDebounced<T>(v: T, ms: number) { const [x, setX] = useState(v); useEffect(() => { const t = setTimeout(() => setX(v), ms); return () => clearTimeout(t) }, [v, ms]); return x }
export function download(name: string, content: string, type: string) {
  if (import.meta.env.VITE_DEMO === '1') return toast('In der Online-Demo sind Downloads abgeschaltet.', 'error')
  if (isPrivate()) toast('Die Datei enthält die echten Beträge, auch im Privatmodus.')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type }))
  a.download = name; document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
