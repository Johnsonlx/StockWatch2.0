import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { BadgePercent, BellRing, BriefcaseBusiness, ChartColumn, ChartLine, ChevronLeft, ChevronRight, CircleQuestionMark, Coins, Eye, EyeOff, FileInput, FileText, Inbox, LayoutDashboard, Menu, Minus, Moon, Palette, Plus, ReceiptText, Repeat, Settings, ShieldCheck, Star, Sun, TrendingDown, TrendingUp, Wallet, X } from 'lucide-react'
import { DASH, eur, eurSigned, isPrivate, moment, pctSigned, tone } from '../core/format'
import type { Dec } from '../core/ledger'
import type { Quote } from '../core/types'
import type { DepotState } from '../data/hooks'
import { useOffline } from '../data/offline'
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

/** Womit der Dialog geöffnet wurde. Dorthin kehrt der Fokus zurück, sonst beginnt die Bedienung mit der Tastatur wieder ganz oben. */
let opener: HTMLElement | null = null
/** Natives Dialogelement: Fokusfalle, Escape und Hintergrundsperre kommen vom Browser. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => {
    const d = ref.current!, from = document.activeElement
    if (from instanceof HTMLElement && !from.closest('dialog')) opener = from === document.body ? null : from
    if (!d.open) d.showModal()
    return () => { d.close(); (opener?.isConnected ? opener : document.getElementById('inhalt'))?.focus({ preventScroll: true }) }
  }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={e => { e.preventDefault(); onClose() }}>
      <header className="dialog-head"><h2 id={id}>{title}</h2><button className="icon" aria-label="Schließen" onClick={onClose}><Icon name="x" /></button></header>
      {children}
    </dialog>)
}
export function Confirm({ title, text, detail, action, onYes, onClose, busy }: { title: string; text: ReactNode; detail?: ReactNode; action: string; onYes: () => void; onClose: () => void; busy?: boolean }) {
  return <Dialog title={title} onClose={onClose}><div className="dialog-body"><p>{text}</p>{detail}</div>
    <footer className="dialog-foot"><button onClick={onClose}>Abbrechen</button><button className="danger" disabled={busy} onClick={onYes}>{action}</button></footer></Dialog>
}
/** Ein einziger Icon-Satz für die ganze Anwendung: Lucide, ISC-Lizenz. */
const ICONS = { x: X, plus: Plus, menu: Menu, minus: Minus, left: ChevronLeft, right: ChevronRight, gear: Settings, home: LayoutDashboard, depot: BriefcaseBusiness, line: ChartLine, chart: ChartColumn, star: Star, bell: BellRing, inbox: Inbox, coins: Coins, percent: BadgePercent, list: ReceiptText, import: FileInput, eye: Eye, hide: EyeOff, light: Sun, alt: Palette, dark: Moon, up: TrendingUp, down: TrendingDown, wallet: Wallet, repeat: Repeat, report: FileText, admin: ShieldCheck, help: CircleQuestionMark }
export type IconName = keyof typeof ICONS
export const Icon = ({ name }: { name: IconName }) => { const I = ICONS[name]; return <I className="ico" aria-hidden="true" /> }
/** Hebt einen Betrag kurz hervor, wenn er sich nach dem ersten Anzeigen ändert, etwa durch neue Kurse. */
export function Changed({ on, children }: { on: string; children: ReactNode }) {
  const [first] = useState(on), [moved, setMoved] = useState(false)
  useEffect(() => { if (on !== first) setMoved(true) }, [on, first])
  return <span key={on} className={moved || on !== first ? 'changed' : undefined}>{children}</span>
}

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
  const offline = useOffline() !== false // dann steht der Stand schon oben
  const stale = offline ? [] : d.positions.filter(p => p.quote?.stale).map(p => p.security.symbol)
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
  return <div className="skeleton" role="status"><p className="quiet">Depot wird geladen …</p><i /><i /></div>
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
