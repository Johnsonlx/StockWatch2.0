import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { amount, day, eur, money, num, parseNumber, pctSigned, qty, toInput } from '../core/format'
import { dec, eurValue, sortTx } from '../core/ledger'
import { unbookedSplits } from '../core/performance'
import type { Kind, Security as Sec, Transaction } from '../core/types'
import { useDepot, useExtras, useSave, useStore } from '../data/hooks'
import type { SecurityPatch } from '../data/store'
import { Confirm, Fact, Gain, Loading, Percent, QuoteAge, toast, Value } from '../ui/basics'
import type { Mark } from '../ui/charts'
import { PriceChart } from '../ui/PriceChart'
import { ALERT_KINDS, AlertForm } from './Alerts'
import { go } from '../ui/route'
import { Field, KINDS, TransactionForm } from '../ui/TransactionForm'

export function describe(t: Transaction): string {
  if (t.kind === 'split') return `1 zu ${num(t.ratio, 0, 6)}`
  if (t.kind === 'dividend') return amount(t.amount, t.currency)
  return `${qty(t.quantity)} × ${money(t.price, t.currency)}`
}
export function Security({ id }: { id: string }) {
  const d = useDepot(), store = useStore()
  const p = d.positions.find(x => x.security.id === id)
  const [form, setForm] = useState<{ kind?: Kind; edit?: Transaction; date?: string; ratio?: string } | null>(null)
  const [gone, setGone] = useState<Transaction | 'all' | null>(null)
  const del = useSave<string>((s, x) => s.deleteTransaction(x), 'Buchung gelöscht')
  const delAll = useSave<string>((s, x) => s.deleteSecurity(x), 'Aktie mit allen Buchungen gelöscht')
  const symbol = p?.security.symbol ?? ''
  // Für die Split-Prüfung; der Kursverlauf darunter lädt seine Daten selbst.
  const first = p?.transactions.length ? sortTx(p.transactions)[0]!.trade_date : d.today
  const h = useQuery({ queryKey: ['splits', symbol, first], queryFn: () => store.history([symbol], first), enabled: !!symbol, staleTime: 3_600_000 })
  const hist = h.data?.history[symbol]
  const marks = useMemo<Mark[]>(() => (p?.transactions ?? []).filter(t => t.kind === 'buy' || t.kind === 'sell').map(t => ({ date: t.trade_date, kind: t.kind as 'buy' | 'sell', text: `${KINDS[t.kind]}: ${describe(t)}` })), [p])
  const splits = useMemo(() => unbookedSplits(p?.transactions ?? [], hist), [p, hist])

  if (!d.depot.data) return <Loading d={d} />
  if (!p) return <div className="empty"><p>Diese Aktie gibt es nicht mehr.</p><a href="#/">Zum Depot</a></div>
  const s = p.security, l = p.ledger, open = l.quantity.gt(0)
  return (
    <>
      <a className="back" href="#/">Zurück zum Depot</a>
      <section className="lead" aria-label={s.name}>
        <div className="lead-main"><h1>{s.name}</h1><p className="quiet">{s.symbol}{s.exchange && `, ${s.exchange}`}</p>
          <p className="big">{p.quote ? money(p.quote.price, p.quote.currency) : <Value v={null} pricing={d.pricing} />}</p><p><Percent v={p.dayPct} /> <QuoteAge q={p.quote} /></p>
          <p className="actions"><button className="primary" onClick={() => setForm({ kind: 'buy' })}>Kaufen</button>{open && <button onClick={() => setForm({ kind: 'sell' })}>Verkaufen</button>}{l.quantity.gt(0) && <button onClick={() => setForm({ kind: 'dividend' })}>Dividende</button>}</p></div>
        <dl className="facts">
          <Fact label="Bestand">{qty(l.quantity)} Stück</Fact>
          <Fact label="Wert" hint={p.quote && p.quote.currency !== 'EUR' && p.fx ? `1 EUR = ${num(p.fx, 4)} ${p.quote.currency} (EZB)` : undefined}><Value v={p.value} pricing={d.pricing} /></Fact>
          <Fact label="Einstand inkl. Gebühren" hint={open ? `${eur(l.cost.div(l.quantity))} je Stück` : undefined}>{eur(l.cost)}</Fact>
          <Fact label="Nicht realisiert">{open ? <Gain v={p.unrealized} p={p.unrealizedPct} /> : eur(0)}</Fact>
          <Fact label="Realisiert"><Gain v={l.realized} /></Fact>
          <Fact label="Dividenden" hint="vor Steuern">{eur(l.dividends)}</Fact>
          <Fact label="Gesamtergebnis" hint={l.fees.gt(0) ? `darin ${eur(l.fees)} Gebühren` : undefined}><Gain v={p.total} /></Fact>
        </dl>
      </section>
      {splits.map(([date, r]) => <p key={date} className="notice" role="alert">Die Kursquelle meldet am {day(date)} einen Aktiensplit 1 zu {num(r, 0, 6)}, der noch nicht gebucht ist. Bestand und Wert stimmen erst danach. <button className="link" onClick={() => setForm({ kind: 'split', date, ratio: String(r) })}>Split buchen</button></p>)}
      <section aria-labelledby="kurs"><h2 id="kurs">Kursverlauf</h2>
        <PriceChart key={s.symbol} symbol={s.symbol} name={s.name} today={d.today} quote={p.quote} marks={marks} cost={open && l.lots.every(x => x.currency === 'EUR') ? Number(l.cost.div(l.quantity)) : null} /></section>
      {l.lots.length > 0 && <section aria-labelledby="lots"><h2 id="lots">Offene Käufe</h2><p className="hint">In dieser Reihenfolge werden Stücke beim nächsten Verkauf verbraucht.</p>
        <div className="scroll"><table><thead><tr><th>Gekauft am</th><th className="r">Noch offen</th><th className="r">Kaufkurs</th><th className="r">Einstand</th><th className="r">Nicht realisiert</th></tr></thead><tbody>{l.lots.map(x => {
          const v = p.value ? p.value.mul(x.quantity).div(l.quantity).sub(x.cost) : null
          return <tr key={x.txId}><td>{day(x.date)}</td><td className="r">{qty(x.quantity)}{!x.quantity.eq(x.boughtQuantity) && <small> von {qty(x.boughtQuantity)}</small>}</td><td className="r">{money(x.price, x.currency)}</td><td className="r">{eur(x.cost)}</td><td className="r"><Gain v={v} p={v && x.cost.gt(0) ? v.div(x.cost).mul(100) : null} /></td></tr>
        })}</tbody></table></div></section>}
      <section aria-labelledby="buch"><h2 id="buch">Buchungen</h2>
        {p.transactions.length === 0 ? <p className="placeholder">Noch keine Buchungen zu dieser Aktie.</p> :
          <ul className="entries">{sortTx(p.transactions).reverse().map(t => { const tr = l.trades.find(x => x.txId === t.id); return <li key={t.id}>
            <div><b>{KINDS[t.kind]}</b> <span className="quiet">{day(t.trade_date)}{t.trade_time && `, ${t.trade_time.slice(0, 5)} Uhr`}</span><p>{describe(t)}{t.currency !== 'EUR' && t.kind !== 'split' && <span className="quiet"> zu {num(t.fx_rate, 4)}</span>}</p>{t.note && <p className="hint">{t.note}</p>}</div>
            <div className="r">{t.kind !== 'split' && <b>{eur(eurValue(t))}</b>}{tr && <p><Gain v={tr.profit} p={tr.roi} /></p>}{(dec(t.fee).gt(0) || dec(t.tax).gt(0)) && <p className="hint">{[dec(t.fee).gt(0) && `Gebühr ${eur(t.fee)}`, dec(t.tax).gt(0) && `Steuer ${eur(t.tax)}`].filter(Boolean).join(', ')}</p>}</div>
            <div className="row-actions"><button className="link" onClick={() => setForm({ edit: t })}>Ändern</button><button className="link" onClick={() => setGone(t)}>Löschen</button></div></li> })}</ul>}</section>
      <SecurityAlerts id={s.id} />
      <Notes key={s.updated_at} s={s} price={p.quote?.price ?? null} />
      <section><button className="link danger-text" onClick={() => setGone('all')}>Aktie mit allen Buchungen löschen</button></section>
      {form && <TransactionForm preset={{ ...form, security: s }} onClose={() => setForm(null)} />}
      {gone && gone !== 'all' && <Confirm title="Buchung löschen?" action="Buchung löschen" busy={del.isPending} onClose={() => setGone(null)} onYes={() => del.mutate(gone.id, { onSettled: () => setGone(null) })} text={`${KINDS[gone.kind]} vom ${day(gone.trade_date)}: ${describe(gone)}. Bestand und Ergebnisse werden neu berechnet.`} />}
      {gone === 'all' && <Confirm title={`${s.name} löschen?`} action="Endgültig löschen" busy={delAll.isPending} onClose={() => setGone(null)} onYes={() => delAll.mutate(s.id, { onSuccess: () => go(''), onError: () => setGone(null) })} text={<>{p.transactions.length} Buchungen werden endgültig gelöscht{l.trades.length > 0 && <>, darunter realisierte Ergebnisse von <Gain v={l.realized} /></>}. Eine verkaufte Position musst du nicht löschen, sie bleibt für die Auswertung erhalten.</>} />}
    </>)
}

function SecurityAlerts({ id }: { id: string }) {
  const x = useExtras(), [form, setForm] = useState(false)
  if (!x.data) return null
  const list = x.data.alerts.filter(a => a.security_id === id)
  return <section aria-labelledby="alarme"><h2 id="alarme">Kursalarme</h2>{list.length > 0 && <ul>{list.map(a => <li key={a.id}>{ALERT_KINDS[a.kind]}<span className="quiet">, {!a.enabled ? 'ausgeschaltet' : a.triggered_at ? 'ausgelöst' : 'aktiv'}</span></li>)}</ul>}
    <p className="actions"><button onClick={() => setForm(true)}>Alarm anlegen</button>{list.length > 0 && <a className="button" href="#/watchlist/alarme">Alle Alarme</a>}</p>{form && <AlertForm security={id} onClose={() => setForm(false)} />}</section>
}
function Notes({ s, price }: { s: Sec; price: number | null }) {
  const [sell, setSell] = useState(toInput(s.sell_target)), [buy, setBuy] = useState(toInput(s.buy_target)), [note, setNote] = useState(s.note), [watched, setWatched] = useState(s.watched)
  const save = useSave<SecurityPatch>((x, v) => x.updateSecurity(s.id, v), 'Ziele und Notiz gespeichert')
  const read = (t: string) => (t.trim() ? parseNumber(t) : { value: null })
  const a = read(sell), b = read(buy)
  const gap = (r: typeof a) => ('value' in r && r.value && price ? `${pctSigned((Number(r.value) / price - 1) * 100)} zum aktuellen Kurs` : undefined)
  return <section aria-labelledby="ziele"><h2 id="ziele">Ziele und Notiz</h2>
    <form noValidate className="notes" onSubmit={e => { e.preventDefault(); if ('error' in a || 'error' in b) return toast('Bitte die Zielkurse prüfen.', 'error'); save.mutate({ sell_target: a.value, buy_target: b.value, note, watched }) }}>
      <div className="cols"><Field label={`Verkaufsziel in ${s.currency}`} error={'error' in a ? a.error : undefined} hint={gap(a)}>{p => <input {...p} inputMode="decimal" value={sell} onChange={e => setSell(e.target.value)} />}</Field>
        <Field label={`Kauflimit in ${s.currency}`} error={'error' in b ? b.error : undefined} hint={gap(b)}>{p => <input {...p} inputMode="decimal" value={buy} onChange={e => setBuy(e.target.value)} />}</Field></div>
      <Field label="Notiz">{p => <textarea {...p} rows={3} maxLength={4000} value={note} onChange={e => setNote(e.target.value)} />}</Field>
      <label className="check"><input type="checkbox" checked={watched} onChange={e => setWatched(e.target.checked)} /> Auf der Watchlist anzeigen</label>
      <button disabled={save.isPending}>Speichern</button></form></section>
}
