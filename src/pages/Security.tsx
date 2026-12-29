import { Scroll } from '../ui/Scroll'
import { usePageTitle } from '../ui/title'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { day, eur, money, num, parseNumber, pctSigned, qty, toInput } from '../core/format'
import { buildLedger, dec, eurValue, hasMoney, sortTx } from '../core/ledger'
import type { Kind, Security as Sec, Transaction } from '../core/types'
import { useDepot, useExtras, useSave, useStore } from '../data/hooks'
import type { SecurityPatch } from '../data/store'
import { Confirm, Fact, Gain, Loading, Percent, QuoteAge, toast, Value } from '../ui/basics'
import { ClassForm } from '../ui/Classes'
import { StockChart } from '../ui/StockChart'
import { SplitNotice, useMissingSplits } from '../ui/Splits'
import { ALERT_KINDS, AlertForm } from '../ui/AlertForm'
import { DeleteBooking } from '../ui/DeleteBooking'
import { depotText, describe } from '../ui/describe'
import { go } from '../ui/route'
import { Field, KINDS, TransactionForm } from '../ui/TransactionForm'

export function Security({ id }: { id: string }) {
  const d = useDepot(), store = useStore()
  const p = d.positions.find(x => x.security.id === id)
  const [form, setForm] = useState<{ kind?: Kind; edit?: Transaction; date?: string; ratio?: string } | null>(null)
  const [gone, setGone] = useState<Transaction | 'all' | null>(null)
  const delAll = useSave<string>((s, x) => s.deleteSecurity(x), 'Aktie mit allen Buchungen gelöscht')
  const symbol = p?.security.symbol ?? ''
  usePageTitle(p ? p.security.name : 'Aktie')
  // Für die Split-Prüfung; der Kursverlauf darunter lädt seine Daten selbst.
  const first = p?.transactions.length ? sortTx(p.transactions)[0]!.trade_date : d.today
  const h = useQuery({ queryKey: ['splits', symbol, first], queryFn: () => store.history([symbol], first), enabled: !!symbol, staleTime: 3_600_000 })
  const splits = useMissingSplits(d, h.data?.history).get(id) ?? []

  if (!d.depot.data) return <Loading d={d} />
  if (!p) return <div className="empty"><p>Diese Aktie gibt es nicht mehr.</p><a href="#/portfolio">Zum Portfolio</a></div>
  const s = p.security, l = p.ledger, open = l.quantity.gt(0)
  const several = d.depots.length > 1, place = (x: string) => d.depots.find(y => y.id === x)?.name, held = several ? d.depots.map(x => ({ x, l: buildLedger(p.transactions, x.id) })).filter(y => y.l.quantity.gt(0)) : [], split = held.length > 1
  return (
    <>
      <a className="back" href="#/portfolio">Zurück zum Portfolio</a>
      <section className="lead" aria-label={s.name}>
        <div className="lead-main"><h1>{s.name}</h1><p className="quiet">{s.symbol}{s.exchange && `, ${s.exchange}`}</p>
          <p className="big">{p.quote ? money(p.quote.price, p.quote.currency) : <Value v={null} pricing={d.pricing} />}</p><p><Percent v={p.dayPct} /> <QuoteAge q={p.quote} /></p>
          <p className="actions"><button className="primary" onClick={() => setForm({ kind: 'buy' })}>Kaufen</button>{open && <button onClick={() => setForm({ kind: 'sell' })}>Verkaufen</button>}{l.quantity.gt(0) && <button onClick={() => setForm({ kind: 'dividend' })}>Dividende</button>}</p></div>
        <dl className="facts">
          <Fact label="Bestand">{qty(l.quantity)} Stück</Fact>
          <Fact label="Wert" hint={p.quote && p.quote.currency !== 'EUR' && p.fx ? `1 EUR = ${num(p.fx, 4)} ${p.quote.currency} (EZB)` : undefined}><Value v={p.value} pricing={d.pricing} /></Fact>
          <Fact label="Kaufwert inkl. Gebühren" hint={open ? `${eur(l.cost.div(l.quantity))} je Stück` : undefined}>{eur(l.cost)}</Fact>
          <Fact label="Nicht realisiert">{open ? <Gain v={p.unrealized} p={p.unrealizedPct} /> : eur(0)}</Fact>
          <Fact label="Realisiert"><Gain v={l.realized} /></Fact>
          <Fact label="Dividenden" hint="vor Steuern">{eur(l.dividends)}</Fact>
          <Fact label="Gesamtergebnis" hint={l.fees.gt(0) ? `darin ${eur(l.fees)} Gebühren` : undefined}><Gain v={p.total} /></Fact>
        </dl>
      </section>
      <SplitNotice missing={splits} single />
      <section aria-labelledby="kurs"><h2 id="kurs">Kursverlauf</h2>
        <StockChart security={s} position={p} quote={p.quote} today={d.today} /></section>
      {held.length > 0 && <section aria-labelledby="jedepot"><h2 id="jedepot">Bestand je Depot</h2><Scroll label="Bestand je Depot"><table><thead><tr><th>Depot</th><th className="r">Stück</th><th className="r">Kaufwert</th><th className="r">Wert</th><th className="r">Nicht realisiert</th></tr></thead><tbody>{held.map(({ x, l: own }) => { const v = p.value ? p.value.mul(own.quantity).div(l.quantity) : null; return <tr key={x.id}><td>{x.name}</td><td className="r">{qty(own.quantity)}</td><td className="r">{eur(own.cost)}</td><td className="r"><Value v={v} pricing={d.pricing} /></td><td className="r"><Gain v={v ? v.sub(own.cost) : null} /></td></tr> })}</tbody></table></Scroll>
        {d.active.length > 1 && <p className="actions"><button onClick={() => setForm({ kind: 'transfer' })}>In ein anderes Depot übertragen</button></p>}</section>}
      {l.lots.length > 0 && <section aria-labelledby="lots"><h2 id="lots">Offene Käufe</h2><p className="hint">In dieser Reihenfolge werden Stücke beim nächsten Verkauf verbraucht{split && ', jeweils innerhalb eines Depots'}.</p>
        <Scroll label="Offene Käufe"><table><thead><tr><th>Gekauft am</th><th className="r">Noch offen</th><th className="r">Kaufkurs</th><th className="r">Kaufwert</th><th className="r">Nicht realisiert</th></tr></thead><tbody>{l.lots.map(x => {
          const v = p.value ? p.value.mul(x.quantity).div(l.quantity).sub(x.cost) : null
          return <tr key={x.txId + x.depotId}><td>{day(x.date)}{split && <small className="quiet"> {place(x.depotId)}</small>}</td><td className="r">{qty(x.quantity)}{!x.quantity.eq(x.boughtQuantity) && <small> von {qty(x.boughtQuantity)}</small>}</td><td className="r">{money(x.price, x.currency)}</td><td className="r">{eur(x.cost)}</td><td className="r"><Gain v={v} p={v && x.cost.gt(0) ? v.div(x.cost).mul(100) : null} /></td></tr>
        })}</tbody></table></Scroll></section>}
      <section aria-labelledby="buch"><h2 id="buch">Buchungen</h2>
        {p.transactions.length === 0 ? <p className="placeholder">Noch keine Buchungen zu dieser Aktie.</p> :
          <ul className="entries">{sortTx(p.transactions).reverse().map(t => { const tr = l.trades.find(x => x.txId === t.id); return <li key={t.id}>
            <div><b>{KINDS[t.kind]}</b> <span className="quiet">{day(t.trade_date)}{t.trade_time && `, ${t.trade_time.slice(0, 5)} Uhr`}{several && `, ${depotText(t, d.depots)}`}</span><p>{describe(t)}{t.currency !== 'EUR' && hasMoney(t) && <span className="quiet"> zu {num(t.fx_rate, 4)}</span>}</p>{t.note && <p className="hint">{t.note}</p>}</div>
            <div className="r">{hasMoney(t) && <b>{eur(eurValue(t))}</b>}{tr && <p><Gain v={tr.profit} p={tr.roi} /></p>}{(dec(t.fee).gt(0) || dec(t.tax).gt(0)) && <p className="hint">{[dec(t.fee).gt(0) && `Gebühr ${eur(t.fee)}`, dec(t.tax).gt(0) && `Steuer ${eur(t.tax)}`].filter(Boolean).join(', ')}</p>}</div>
            <div className="row-actions"><button className="link" onClick={() => setForm({ edit: t })}>Ändern</button><button className="link" onClick={() => setGone(t)}>Löschen</button></div></li> })}</ul>}</section>
      <SecurityAlerts s={s} />
      <ClassForm key={[s.id, s.sector, s.country, s.asset_class, s.tax_class].join('|')} s={s} d={d} />
      <Notes key={[s.id, s.sell_target, s.buy_target, s.note, s.watched].join('|')} s={s} price={p.quote?.price ?? null} />
      <section><button className="link danger-text" onClick={() => setGone('all')}>Aktie mit allen Buchungen löschen</button></section>
      {form && <TransactionForm preset={{ ...form, security: s }} onClose={() => setForm(null)} />}
      {gone && gone !== 'all' && <DeleteBooking t={gone} name={s.name} onClose={() => setGone(null)} />}
      {gone === 'all' && <Confirm title={`${s.name} löschen?`} action="Endgültig löschen" busy={delAll.isPending} onClose={() => setGone(null)} onYes={() => delAll.mutate(s.id, { onSuccess: () => go('portfolio'), onError: () => setGone(null) })} text={<>{p.transactions.length} Buchungen werden endgültig gelöscht{l.trades.length > 0 && <>, darunter realisierte Ergebnisse von <Gain v={l.realized} /></>}. Eine verkaufte Position musst du nicht löschen, sie bleibt für die Auswertung erhalten.</>} />}
    </>)
}

function SecurityAlerts({ s }: { s: Sec }) {
  const x = useExtras(), [form, setForm] = useState(false)
  if (!x.data) return null
  const list = x.data.alerts.filter(a => a.security_id === s.id)
  return <section aria-labelledby="alarme"><h2 id="alarme">Kursalarme</h2>{list.length > 0 && <ul>{list.map(a => <li key={a.id}>{ALERT_KINDS[a.kind]}{a.price && `: ${money(a.price, s.currency)}`}<span className="quiet">, {!a.enabled ? 'ausgeschaltet' : a.triggered_at ? 'ausgelöst' : 'aktiv'}</span></li>)}</ul>}
    <p className="actions"><button onClick={() => setForm(true)}>Alarm anlegen</button>{list.length > 0 && <a className="button" href="#/watchlist/alarme">Alle Alarme</a>}</p>{form && <AlertForm security={s.id} onClose={() => setForm(false)} />}</section>
}
function Notes({ s, price }: { s: Sec; price: number | null }) {
  const [sell, setSell] = useState(toInput(s.sell_target)), [buy, setBuy] = useState(toInput(s.buy_target)), [note, setNote] = useState(s.note), [watched, setWatched] = useState(s.watched)
  const save = useSave<SecurityPatch>((x, v) => x.updateSecurity(s.id, v), 'Ziele und Notiz gespeichert')
  const read = (t: string) => (t.trim() ? parseNumber(t) : { value: null })
  const a = read(sell), b = read(buy)
  const gap = (r: typeof a) => ('value' in r && r.value && price ? `${pctSigned((Number(r.value) / price - 1) * 100)} zum aktuellen Kurs` : undefined)
  return <section aria-labelledby="ziele"><h2 id="ziele">Ziele und Notiz</h2>
    <form noValidate className="notes" onSubmit={e => { e.preventDefault(); if ('error' in a || 'error' in b) return toast('Bitte die Zielkurse prüfen.', 'error'); save.mutate({ sell_target: a.value, buy_target: b.value, note, watched }) }}>
      <div className="cols"><Field label={<span className="goal sell">Verkaufsziel in {s.currency}</span>} error={'error' in a ? a.error : undefined} hint={gap(a)}>{p => <input {...p} inputMode="decimal" value={sell} onChange={e => setSell(e.target.value)} />}</Field>
        <Field label={<span className="goal">Kauflimit in {s.currency}</span>} error={'error' in b ? b.error : undefined} hint={gap(b)}>{p => <input {...p} inputMode="decimal" value={buy} onChange={e => setBuy(e.target.value)} />}</Field></div>
      <Field label="Notiz">{p => <textarea {...p} rows={3} maxLength={4000} value={note} onChange={e => setNote(e.target.value)} />}</Field>
      <label className="check"><input type="checkbox" checked={watched} onChange={e => setWatched(e.target.checked)} /> Auf der Watchlist anzeigen</label>
      <button disabled={save.isPending}>Speichern</button></form></section>
}
