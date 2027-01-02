import { useEffect, useMemo, useRef, useState } from 'react'
import { alertLimit, alertState, splitSince, STATES } from '../core/alerts'
import { day, moment, money, toInput } from '../core/format'
import { unitOf, viewOnly } from '../core/markets'
import type { Alert, AlertKind, Quote, SecurityDraft } from '../core/types'
import type { Position } from '../core/valuation'
import { useExtras } from '../data/hooks'
import { AlertForm, draftOf, draftValue, type AlertDraft } from './AlertForm'
import { ALERT_KINDS, AlertMenu, channelText, FiredText, lineName, StateButtons, StateTag, useAlertActions } from './alerts'
import { Confirm } from './basics'
import type { ChartLine, Mark, Spot } from './charts'
import { describe } from './describe'
import { useMedia } from './media'
import { PriceChart, useHistory } from './PriceChart'
import { KINDS } from './TransactionForm'

const NONE: Alert[] = []
/** Ab dieser Breite stehen Formular und Alarme neben dem Chart */
const WIDE = '(min-width: 76rem)'
/**
 * Der eine Aktienchart der Anwendung: im Reiter Charts und auf der Seite jeder Aktie.
 * Funktioniert ohne Bestand; Käufe, Verkäufe, Kaufwert, Ziele und Alarme kommen dazu, wenn es sie gibt.
 * Alarme liegen in der Datenbank und werden bei jedem Öffnen von dort gezeichnet, der Chart merkt sich selbst nichts.
 */
export function StockChart({ security, position, quote, today, open }: { security: SecurityDraft; position?: Position | undefined; quote: Quote | null | undefined; today: string; /** „neu“ öffnet das Formular, sonst die Kennung eines Alarms */ open?: string | undefined }) {
  const wide = useMedia(WIDE), { data: x } = useExtras(), s = position?.security, can = !!x && !viewOnly(security.symbol)
  const [draft, setDraft] = useState<AlertDraft | null>(null), [menu, setMenu] = useState<{ value: number; spot: Spot; id?: string | undefined } | null>(null), [selected, setSelected] = useState<string | null>(null), [gone, setGone] = useState<Alert | null>(null)
  const { change, del } = useAlertActions(x), { hist } = useHistory(security.symbol), top = useRef<HTMLDivElement>(null)
  const own = useMemo(() => (s && x ? x.alerts.filter(a => a.security_id === s.id) : NONE), [x, s])
  const current = quote && quote.currency === security.currency ? quote.price : null, fresh = (): AlertDraft => ({ kind: 'below', text: '', channel: '', on: true })

  // Andere Aktie: nichts Angefangenes mitnehmen
  const at = `${security.symbol}|${open ?? ''}`, done = useRef('')
  useEffect(() => { setDraft(null); setMenu(null); setSelected(null); done.current = '' }, [security.symbol])
  useEffect(() => {
    if (!open || !can || done.current === at) return
    if (open === 'neu') { done.current = at; setDraft(fresh()); return }
    const a = own.find(o => o.id === open); if (a) { done.current = at; setDraft(draftOf(a, s)); setSelected(a.id) }
  }, [open, can, own, s, at])

  const marks = useMemo<Mark[]>(() => (position?.transactions ?? []).filter(t => t.kind === 'buy' || t.kind === 'sell').map(t => ({ date: t.trade_date, kind: t.kind as 'buy' | 'sell', text: `${KINDS[t.kind]}: ${describe(t)}` })), [position])
  const l = position?.ledger, cost = l?.quantity.gt(0) && l.lots.every(x => x.currency === 'EUR') ? Number(l.cost.div(l.quantity)) : null
  const value = draftValue(draft), editing = draft?.edit?.id, kind = draft?.kind
  const lines = useMemo<ChartLine[]>(() => {
    const out: ChartLine[] = [], has = (k: AlertKind) => own.some(a => a.kind === k) || (kind === k && !!value)
    // Hat ein Ziel einen Alarm, steht dort nur die Alarmlinie
    if (s?.buy_target && !has('buy')) out.push({ value: Number(s.buy_target), name: 'Kauflimit', tone: 'buy' })
    if (s?.sell_target && !has('sell')) out.push({ value: Number(s.sell_target), name: 'Verkaufsziel', tone: 'sell' })
    for (const a of own) {
      const limit = s && alertLimit(a, s); if (!limit || (a.id === editing && value)) continue
      const state = alertState(a)
      out.push({ id: a.id, value: Number(limit), name: lineName(a.kind), tone: a.kind === 'buy' || a.kind === 'below' ? 'down' : 'up', state, on: a.id === selected, info: [money(limit, security.currency), ALERT_KINDS[a.kind], STATES[state], `Nachricht: ${channelText(a, x!)}`] })
    }
    if (value && kind) out.push({ value: Number(value), name: `${editing ? 'Geändert' : 'Neu'} ${lineName(kind)}`, tone: 'picked' })
    return out
  }, [s, own, x, selected, security.currency, value, kind, editing])
  const chosen = own.find(a => a.id === selected), focus = chosen && s && chosen.id !== editing ? Number(alertLimit(chosen, s)) || null : null

  const pick = (v: number, spot: Spot, id?: string) => {
    if (draft) return setDraft({ ...draft, text: toInput(String(v)) })
    setSelected(id ?? null); setMenu({ value: v, spot, id })
  }
  const begin = (k: AlertKind) => {
    const there = k === 'buy' || k === 'sell' ? own.find(a => a.kind === k) : undefined
    setDraft({ ...(there ? draftOf(there, s) : fresh()), kind: k, text: toInput(String(menu!.value)) }); setMenu(null)
  }
  const edit = (a: Alert) => { setMenu(null); setSelected(a.id); setDraft(draftOf(a, s)) }
  const show = (a: Alert) => { const off = selected === a.id; setSelected(off ? null : a.id); if (!off) top.current?.scrollIntoView({ block: 'nearest' }) }
  const hit = menu?.id ? own.find(a => a.id === menu.id) : undefined, unit = unitOf(security.symbol, security.currency)
  const text = (a: Alert) => `${ALERT_KINDS[a.kind]}: ${money(s ? alertLimit(a, s) : a.price, security.currency)}`
  const buttons = (a: Alert) => <><StateButtons a={a} extras={x!} change={change} /><button type="button" className="link" onClick={() => edit(a)}>Bearbeiten</button><button type="button" className="link" onClick={() => { setMenu(null); setGone(a) }}>Löschen</button></>

  const form = draft && can && <AlertForm key={editing ?? 'neu'} draft={draft} set={setDraft} onClose={() => { setDraft(null); if (open) location.replace(`#/charts/${encodeURIComponent(security.symbol)}`) }} security={s} stock={security} quote={quote} extras={x} own={own} />
  return <div className={wide && can ? 'stock-wide' : undefined}>
    <div ref={top}><PriceChart symbol={security.symbol} name={security.name} today={today} quote={quote} marks={marks} cost={cost} lines={lines} unit={security.currency || undefined} focus={focus} onPick={can && security.currency ? pick : undefined}
      menu={menu && can && <AlertMenu key={`${menu.value}${menu.id ?? ''}`} spot={menu.spot} price={menu.value} currency={unit} current={current} onPick={begin} onClose={() => setMenu(null)} hit={hit && { a: hit, text: text(hit), info: [STATES[alertState(hit)], `Nachricht: ${channelText(hit, x)}`], buttons: buttons(hit) }} />}>
      {!wide && form}</PriceChart></div>
    {can && <section className="stock-alerts" aria-labelledby="alarme"><div className="bar-head"><h3 id="alarme">Kursalarme</h3>{!draft && <button type="button" disabled={!security.currency} onClick={() => { setMenu(null); setDraft(fresh()) }}>Kursalarm anlegen</button>}</div>
      {wide && form}
      {!draft && <p className="hint">Klicke oder tippe im Chart auf einen Kurs, um dort einen Alarm zu setzen, oder gib die Grenze von Hand ein.</p>}
      {own.length > 0 && <ul className="entries">{own.map(a => { const limit = s && alertLimit(a, s), split = limit ? splitSince(hist?.splits, a.created_at, today) : null; return <li key={a.id} className={selected === a.id ? 'on' : undefined}>
        <div><button type="button" className="link alert-show" aria-pressed={selected === a.id} disabled={!limit} title="Im Chart hervorheben" onClick={() => show(a)}><span className={a.kind === 'buy' || a.kind === 'below' ? 'down' : 'up'} aria-hidden="true">{a.kind === 'buy' || a.kind === 'below' ? '▼' : '▲'}</span> {limit ? text(a) : ALERT_KINDS[a.kind]}</button> <StateTag a={a} />
          <p className="hint">Nachricht: {channelText(a, x)}, angelegt am {moment(a.created_at)}</p>
          {!limit && <p className="hint error">An dieser Aktie ist kein {a.kind === 'buy' ? 'Kauflimit' : 'Verkaufsziel'} mehr hinterlegt. Der Alarm ruht.</p>}
          <FiredText a={a} currency={security.currency} />{a.waiting && alertState(a) === 'active' && <p className="hint">Wird scharf, sobald der Kurs die Grenze wieder verlassen hat.</p>}
          {split && <p className="notice">Am {day(split)} gab es einen Aktiensplit, nach dem Anlegen dieses Alarms. Bitte prüfe, ob die Grenze noch passt.</p>}</div>
        <div className="row-actions">{buttons(a)}</div></li> })}</ul>}
      <p className="hint">Geprüft wird werktags alle 15 Minuten, dazu kommt je nach Börse etwa eine Viertelstunde Kursverzögerung. <a href="#/watchlist/alarme">Alle Alarme und Protokoll</a></p></section>}
    {gone && <Confirm title="Alarm löschen?" text={`${security.name}: ${text(gone)}. Kauflimit und Verkaufsziel der Aktie bleiben erhalten.`} action="Alarm löschen" busy={del.isPending} onClose={() => setGone(null)} onYes={() => del.mutate(gone, { onSuccess: () => { if (draft?.edit?.id === gone.id) setDraft(null); setSelected(null) }, onSettled: () => setGone(null) })} />}
  </div>
}
