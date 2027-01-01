import { useEffect, useRef } from 'react'
import { alertState, CHANNELS, direction, STATES } from '../core/alerts'
import { moment, money, pctSigned } from '../core/format'
import type { Alert, AlertKind, Extras } from '../core/types'
import { useDepot, useSave, useStore } from '../data/hooks'
import { Icon } from './basics'
import type { Spot } from './charts'

/** Richtung und Absicht in einem: Kauf- und Verkaufsalarm nutzen Kauflimit und Verkaufsziel der Aktie, die anderen melden nur. */
export const ALERT_KINDS: Record<AlertKind, string> = { below: 'Kurs fällt auf oder unter', above: 'Kurs steigt auf oder über', buy: 'Kaufalarm: Kurs fällt auf das Kauflimit', sell: 'Verkaufsalarm: Kurs steigt auf das Verkaufsziel' }
export const arrow = (k: AlertKind) => (direction(k) === 'down' ? '▼' : '▲')
/** Kurzname an der Linie im Chart */
export const lineName = (k: AlertKind) => (k === 'buy' ? '▼ Kaufalarm' : k === 'sell' ? '▲ Verkaufsalarm' : arrow(k))
export const channelText = (a: Pick<Alert, 'channel'>, x: Extras) => CHANNELS[a.channel ?? x.alertChannel ?? 'mail']

export function StateTag({ a }: { a: Alert }) { const s = alertState(a); return <span className={`tag state ${s}`}>{STATES[s]}</span> }

/** Was nach dem Auslösen passiert ist */
export function FiredText({ a, currency }: { a: Alert; currency: string }) {
  if (!a.triggered_at) return null
  return <p className="hint">Ausgelöst am {moment(a.triggered_at)} bei {money(a.triggered_price, currency)}{a.quote_at && `, Kurs vom ${moment(a.quote_at)}`}. {a.mail_state === 'skipped' ? 'Push gesendet.' : a.mail_state === 'sent' ? 'E-Mail gesendet.' : a.mail_state === 'no_address' ? 'Keine E-Mail, weil keine Adresse hinterlegt war.' : a.mail_state === 'failed' ? <span className="error">E-Mail nicht gesendet: {a.mail_error}</span> : 'E-Mail wird gesendet.'}</p>
}

/** Ändern und Löschen von Alarmen, gemeinsam für Chart und Alarmseite */
export function useAlertActions(extras: Extras | null | undefined) {
  const d = useDepot()
  const change = useSave<{ a: Alert; patch: Parameters<ReturnType<typeof useStore>['updateAlert']>[1]; done: string }>((s, v) => s.updateAlert(v.a.id, v.patch), v => v.done)
  const del = useSave<Alert>(async (s, a) => {
    await s.deleteAlert(a.id)
    // Nur für den Alarm angelegte Aktie wieder entfernen, sobald nichts mehr an ihr hängt.
    const p = d.positions.find(x => x.security.id === a.security_id)
    if (p && !p.transactions.length && !p.security.watched && !p.security.note && !extras?.alerts.some(o => o.id !== a.id && o.security_id === a.security_id)) await s.deleteSecurity(a.security_id)
  }, 'Alarm gelöscht')
  return { change, del }
}
/** Knöpfe passend zum Status. Pausieren erscheint erst, wenn die Datenbank es kennt. */
export function StateButtons({ a, extras, change }: { a: Alert; extras: Extras; change: ReturnType<typeof useAlertActions>['change'] }) {
  const s = alertState(a), act = (label: string, done: string, patch: Parameters<typeof change.mutate>[0]['patch']) => <button type="button" className="link" disabled={change.isPending} onClick={() => change.mutate({ a, done, patch })}>{label}</button>
  return <>{s === 'triggered' && act('Erneut aktivieren', 'Alarm wieder aktiv', { enabled: true, triggered_at: null, waiting: true, mail_state: null, mail_error: null, mail_tries: 0 })}
    {extras.alertExtras && s === 'active' && act('Pausieren', 'Alarm pausiert', { paused: true })}{extras.alertExtras && s === 'paused' && act('Fortsetzen', 'Alarm wieder aktiv', { paused: false })}
    {s === 'off' ? act('Einschalten', 'Alarm eingeschaltet', { enabled: true, ...(extras.alertExtras ? { paused: false } : {}) }) : act('Ausschalten', 'Alarm ausgeschaltet', { enabled: false })}</>
}

interface MenuProps { spot: Spot; price: number; currency: string; current: number | null; onPick: (k: AlertKind) => void; onClose: () => void; /** angeklickter Alarm */ hit?: { a: Alert; text: string; info: string[]; buttons: React.ReactNode } | undefined }
/** Auswahl direkt an der angeklickten Stelle */
export function AlertMenu({ spot, price, currency, current, onPick, onClose, hit }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose); close.current = onClose
  useEffect(() => {
    const e = ref.current!; e.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }); e.scrollIntoView({ block: 'nearest' })
    const key = (k: KeyboardEvent) => { if (k.key === 'Escape') { close.current(); e.parentElement?.querySelector<HTMLElement>('.plot')?.focus({ preventScroll: true }) } }
    const out = (p: PointerEvent) => { const t = p.target as Element; if (!e.contains(t) && !t.closest('.plot')) close.current() }
    document.addEventListener('keydown', key); document.addEventListener('pointerdown', out); return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', out) }
  }, [])
  const wide = Math.min(304, spot.width), up = current != null && price >= current
  const group = (dir: 'down' | 'up') => <div key={dir} className="level-group" role="group" aria-label={dir === 'down' ? 'Fällt der Kurs darauf' : 'Steigt der Kurs darauf'}><p className={dir}><span aria-hidden="true">{dir === 'down' ? '▼' : '▲'}</span> {dir === 'down' ? 'Fällt der Kurs darauf' : 'Steigt der Kurs darauf'}</p>
    <div className="level-two">{(dir === 'down' ? (['below', 'buy'] as const) : (['above', 'sell'] as const)).map(k => <button type="button" key={k} onClick={() => onPick(k)}>{k === 'below' || k === 'above' ? <>Nur melden</> : k === 'buy' ? <>Kaufalarm</> : <>Verkaufsalarm</>}</button>)}</div></div>
  return <div ref={ref} className="level-menu" role="dialog" aria-label={hit ? `Alarm ${hit.text}` : `Alarm bei ${money(price, currency)}`} style={{ width: wide, left: Math.max(0, Math.min(spot.x - wide / 2, spot.width - wide)), top: spot.y + 14 }}>
    <div className="level-head"><div><b>{hit ? hit.text : money(price, currency)}</b>{!hit && current != null && <small>{pctSigned((price / current - 1) * 100)} zum aktuellen Kurs</small>}{hit?.info.map(t => <small key={t}>{t}</small>)}</div><button type="button" className="icon" aria-label="Auswahl schließen" onClick={onClose}><Icon name="x" /></button></div>
    {hit && <div className="row-actions">{hit.buttons}</div>}
    {hit ? <details className="more"><summary>Neuer Alarm bei {money(price, currency)}</summary>{(up ? (['up', 'down'] as const) : (['down', 'up'] as const)).map(group)}</details> : (up ? (['up', 'down'] as const) : (['down', 'up'] as const)).map(group)}
    <p className="hint">Nur eine Nachricht, kein Auftrag an deine Bank.</p></div>
}
