import { useState } from 'react'
import { money, parseNumber, toInput } from '../core/format'
import type { Alert, AlertKind, Quote, SecurityDraft } from '../core/types'
import { useDepot, useSave } from '../data/hooks'
import { AppError } from '../data/store'
import { Dialog, toast } from './basics'
import { SecuritySearch } from './SecuritySearch'
import { Field } from './TransactionForm'

export const ALERT_KINDS: Record<AlertKind, string> = { below: 'Kurs fällt auf oder unter', above: 'Kurs steigt auf oder über', buy: 'Kauflimit erreicht (Kurs fällt darauf)', sell: 'Verkaufsziel erreicht (Kurs steigt darauf)' }
export const ALERT_NAMES: Record<AlertKind, string> = { below: 'fällt auf', above: 'steigt auf', buy: 'Kauflimit', sell: 'Verkaufsziel' }

interface Props { onClose: () => void; /** Aktie, die es schon gibt */ security?: string | undefined; /** beliebige Aktie, auch ohne Depot und Watchlist */ draft?: SecurityDraft; price?: number | undefined; current?: Quote | null | undefined; edit?: Alert }
/** Alarme für Kauflimit und Verkaufsziel nutzen die Werte an der Aktie, statt sie doppelt zu speichern. */
export function AlertForm({ onClose, security: fixed, draft: given, price, current, edit }: Props) {
  const d = useDepot(), [id, setId] = useState(edit?.security_id ?? fixed ?? ''), [search, setSearch] = useState(false), [found, setFound] = useState<SecurityDraft | null>(null), [tried, setTried] = useState(false)
  const draft = found ?? given ?? null, locked = !!edit || !!fixed || !!given
  const s = d.securities.find(x => x.id === id) ?? d.securities.find(x => x.symbol === draft?.symbol), chosen = s ?? draft
  const quote = d.positions.find(p => p.security.id === s?.id)?.quote ?? current
  const target = (k: AlertKind) => (k === 'buy' ? s?.buy_target : k === 'sell' ? s?.sell_target : null)
  const [kind, setKind] = useState<AlertKind>(edit?.kind ?? (price != null && quote && price >= quote.price ? 'above' : 'below'))
  const [text, setText] = useState(() => (edit ? toInput(edit.price ?? target(edit.kind)) : price != null ? toInput(String(price)) : ''))
  const pick = (k: AlertKind) => { setKind(k); if (target(k) && price == null) setText(toInput(target(k))) }
  const n = parseNumber(text), value = 'value' in n && Number(n.value) > 0 ? n.value : null, own = kind === 'below' || kind === 'above'
  const now = quote && value && !quote.stale ? (kind === 'buy' || kind === 'below' ? quote.price <= Number(value) : quote.price >= Number(value)) : false
  const save = useSave<void>(async store => {
    let sid = s?.id
    if (!sid) {
      // Nur für den Alarm angelegt: erscheint weder im Depot noch auf der Watchlist.
      await store.addSecurity({ symbol: draft!.symbol, name: draft!.name, currency: draft!.currency, exchange: draft!.exchange, watched: false })
      sid = (await store.load()).securities.find(x => x.symbol === draft!.symbol)?.id
      if (!sid) throw new AppError('Die Aktie konnte nicht angelegt werden.')
    }
    if (!own && value !== target(kind)) await store.updateSecurity(sid, kind === 'buy' ? { buy_target: value } : { sell_target: value })
    if (edit) await store.updateAlert(edit.id, { kind, price: own ? value : null, enabled: true, triggered_at: null, waiting: false, mail_state: null, mail_error: null, mail_tries: 0 })
    else await store.addAlert({ security_id: sid, kind, price: own ? value : null })
  }, edit ? 'Alarm geändert und aktiv' : 'Alarm angelegt')
  const sorted = [...d.securities].sort((a, b) => a.name.localeCompare(b.name, 'de'))
  return <Dialog title={edit ? 'Kursalarm bearbeiten' : 'Kursalarm anlegen'} onClose={onClose}><form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (chosen?.currency && value && !save.isPending) save.mutate(undefined, { onSuccess: onClose }) }}><div className="dialog-body tall">
    {search && !found ? <SecuritySearch autoFocus onPick={x => { if (!x.currency) return toast('Für dieses Symbol liefert die Kursquelle keinen Kurs. Ein Alarm würde nie auslösen.', 'error'); setFound(x); setId(''); setSearch(false) }} />
      : locked || found ? <div className="picked"><div><b>{chosen?.name}</b><small>{chosen?.symbol}</small></div>{!locked && <button type="button" className="link" onClick={() => { setFound(null); setId('') }}>Andere wählen</button>}</div>
        : <Field label="Aktie" error={tried && !chosen ? 'Bitte eine Aktie wählen.' : undefined} hint={<button type="button" className="link" onClick={() => setSearch(true)}>Andere Aktie suchen</button>}>{p => <select {...p} value={id} onChange={e => { setId(e.target.value); setKind('below'); setText('') }}><option value="">Bitte wählen</option>{sorted.map(x => <option key={x.id} value={x.id}>{x.name} ({x.symbol})</option>)}</select>}</Field>}
    <Field label="Auslöser">{p => <select {...p} value={kind} onChange={e => pick(e.target.value as AlertKind)}>{(Object.keys(ALERT_KINDS) as AlertKind[]).map(k => <option key={k} value={k}>{ALERT_KINDS[k]}</option>)}</select>}</Field>
    <Field label={`Kursgrenze${chosen ? ` in ${chosen.currency}` : ''}`} error={tried && !value ? ('error' in n ? n.error : 'Der Wert muss größer als 0 sein.') : undefined} hint={<>{quote && `Aktueller Kurs: ${money(quote.price, quote.currency)}. `}{!own && `Wird als ${kind === 'buy' ? 'Kauflimit' : 'Verkaufsziel'} an der Aktie gespeichert.`}</>}>{p => <input {...p} inputMode="decimal" value={text} onChange={e => setText(e.target.value)} />}</Field>
    {now && <p className="notice">Der aktuelle Kurs hat diese Grenze schon erreicht. Der Alarm löst bei der nächsten Prüfung aus.</p>}
    <p className="hint">Du bekommst eine E-Mail. StockWatch kauft oder verkauft nichts.</p></div>
    <footer className="dialog-foot"><button type="button" onClick={onClose}>Abbrechen</button><button className="primary" disabled={save.isPending}>Alarm speichern</button></footer></form></Dialog>
}
