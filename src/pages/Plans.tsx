import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { count, day, eur, money, parseNumber, qty, toInput } from '../core/format'
import { dec } from '../core/ledger'
import { matchingBuy, nextDue, openDates, propose, ready, RHYTHMS, type Proposal } from '../core/plans'
import type { PlanRun, Rhythm, SavingsPlan, SecurityDraft, TransactionDraft } from '../core/types'
import { useDepot, useSave, useStore, type DepotState } from '../data/hooks'
import { NOT_EXTENDED, type PlanDraft } from '../data/store'
import { Confirm, Dialog, Loading } from '../ui/basics'
import { SecuritySearch } from '../ui/SecuritySearch'
import { Field, TransactionForm } from '../ui/TransactionForm'

const WAIT = { day: 'Wartet auf den nächsten Handelstag', price: 'Für diesen Termin gibt es keinen Kurs. Bitte von Hand erfassen.', rate: 'Der Umrechnungskurs fehlt noch.' }
const live = (d: DepotState, p: SavingsPlan) => p.active && !d.depots.find(x => x.id === p.depot_id)?.archived
/** fällige Termine aller aktiven Sparpläne */
export const openPlanDates = (d: DepotState) => d.plans.filter(p => live(d, p)).flatMap(p => openDates(p, d.runs, d.today).map(due => ({ plan: p, due })))

/** Hinweis auf dem Dashboard */
export function PlanNotice() {
  const d = useDepot(), n = openPlanDates(d).length
  return n ? <p className="notice">{count(n, 'Sparplan-Ausführung wartet', 'Sparplan-Ausführungen warten')} auf deine Bestätigung. <a href="#/sparplaene">Sparplan prüfen</a></p> : null
}

export function Plans() {
  const d = useDepot(), store = useStore(), [edit, setEdit] = useState<SavingsPlan | 'new' | null>(null), [gone, setGone] = useState<SavingsPlan | null>(null), [form, setForm] = useState<{ plan: SavingsPlan; p: Proposal } | null>(null), [skipped, setSkipped] = useState<string | null>(null)
  const open = useMemo(() => openPlanDates(d), [d.plans, d.runs, d.depots, d.today]), sec = useMemo(() => new Map(d.securities.map(s => [s.id, s])), [d.securities])
  const symbols = [...new Set(open.map(o => sec.get(o.plan.security_id)!.symbol))].sort(), from = open.map(o => o.due).sort()[0] ?? d.today
  const h = useQuery({ queryKey: ['plan-history', symbols, from, d.today], queryFn: () => store.history(symbols, from), enabled: symbols.length > 0, staleTime: 900_000 })
  const currencies = [...new Set([...Object.values(h.data?.history ?? {}).map(x => x.currency), ...symbols.map(s => d.quotes.data?.quotes[s]?.currency ?? 'EUR')])].filter(c => c !== 'EUR').sort()
  const fx = useQuery({ queryKey: ['plan-fx', currencies, from], queryFn: () => store.fx(currencies, from), enabled: currencies.length > 0, staleTime: 3_600_000 })
  const rows = open.map(o => { const s = sec.get(o.plan.security_id)!; return { ...o, s, p: propose(o.plan, o.due, h.data?.history[s.symbol], d.quotes.data?.quotes[s.symbol], fx.data?.rates ?? {}, d.today) } }).sort((a, b) => (a.due < b.due ? -1 : 1))
  const book = useSave<{ s: SecurityDraft; t: TransactionDraft; plan: { id: string; due: string } }>((st, x) => st.addTransaction(x.s, x.t, x.plan), 'Kauf aus dem Sparplan gebucht')
  const close = useSave<PlanRun>((st, r) => st.closePlanDate(r), r => (r.status === 'skipped' ? 'Termin ausgelassen' : 'Vorhandener Kauf zugeordnet'))
  const reopen = useSave<PlanRun>((st, r) => st.reopenPlanDate(r.plan_id, r.due_date), 'Termin wieder offen')
  const toggle = useSave<PlanDraft>((st, p) => st.savePlan(p), p => (p.active ? 'Sparplan fortgesetzt' : 'Sparplan angehalten')), del = useSave<string>((st, id) => st.deletePlan(id), 'Sparplan gelöscht')
  if (!d.depot.data) return <Loading d={d} />
  if (!d.extended) return <><h1>Sparpläne</h1><p className="notice">{NOT_EXTENDED}</p></>
  const depot = (id: string) => d.depots.find(x => x.id === id)?.name, several = d.depots.length > 1
  const draft = ({ import_ref: _i, created_at: _c, ...p }: SavingsPlan): PlanDraft => p
  const tx = (plan: SavingsPlan, p: Proposal): TransactionDraft => ({ id: crypto.randomUUID(), depot_id: plan.depot_id, to_depot_id: null, kind: 'buy', trade_date: p.day, trade_time: null, quantity: p.quantity.toFixed(), price: String(p.price), amount: null, ratio: null, currency: p.currency, fx_rate: String(p.rate), fee: plan.fee, tax: '0', note: 'Sparplan', import_ref: null })
  return <>
    <div className="bar-head"><h1>Sparpläne</h1><button className="primary" onClick={() => setEdit('new')}>Neuer Sparplan</button></div>
    <p>StockWatch schlägt am Ausführungstag den Kauf vor. Gebucht wird er erst, wenn du ihn bestätigst. Einen Auftrag bei deinem Broker löst das nicht aus.</p>
    {rows.length > 0 && <section aria-labelledby="offen"><h2 id="offen">Offene Vorschläge</h2><ul className="entries">{rows.map(({ plan, due, s, p }) => {
      const twin = matchingBuy(plan, ready(p) ? p.day : due, d.every, d.runs)
      return <li key={plan.id + due}><div><a href={`#/aktie/${s.id}`}><b>{s.name}</b></a> <span className="quiet">Termin {day(due)}{several && `, ${depot(plan.depot_id)}`}</span>
        {ready(p) ? <p>{qty(p.quantity)} Stück × {money(p.price, p.currency)}{p.day !== due && <span className="quiet">, ausgeführt am {day(p.day)}</span>}</p> : <p className="quiet">{h.isPending || (currencies.length > 0 && fx.isPending) ? 'Kurs wird geladen …' : WAIT[p.wait]}</p>}
        {twin && <p className="hint">Am {day(twin.trade_date)} ist schon ein passender Kauf gebucht. <button className="link" disabled={close.isPending} onClick={() => close.mutate({ plan_id: plan.id, due_date: due, status: 'booked', transaction_id: twin.id })}>Diesen Kauf zuordnen</button></p>}</div>
        <div className="r"><b>{eur(plan.amount)}</b>{dec(plan.fee).gt(0) && <p className="hint">darin {eur(plan.fee)} Gebühr</p>}</div>
        <div className="row-actions">{ready(p) && <><button className="link" disabled={book.isPending} onClick={() => book.mutate({ s, t: tx(plan, p), plan: { id: plan.id, due } })}>Buchen</button><button className="link" onClick={() => setForm({ plan, p })}>Anpassen und buchen</button></>}<button className="link" disabled={close.isPending} onClick={() => close.mutate({ plan_id: plan.id, due_date: due, status: 'skipped', transaction_id: null })}>Auslassen</button></div></li> })}</ul>
      <p className="hint">Vorgeschlagen wird der Schlusskurs des Handelstags. Dein Broker kann zu einem anderen Kurs ausgeführt haben. Übernimm dann die Werte der Abrechnung über „Anpassen und buchen“.</p></section>}
    {!d.plans.length ? <div className="empty"><h2>Noch kein Sparplan</h2><p>Lege an, was du regelmäßig kaufst. Verpasste Termine bleiben stehen, bis du sie buchst oder auslässt.</p></div> :
      <section aria-labelledby="plaene"><h2 id="plaene">Deine Sparpläne</h2><ul className="entries">{d.plans.map(p => { const s = sec.get(p.security_id)!, own = d.runs.filter(r => r.plan_id === p.id), out = own.filter(r => r.status === 'skipped'), next = live(d, p) ? nextDue(p, d.today) : null; return <li key={p.id}>
        <div><b>{s.name}</b> <span className="quiet">{s.symbol}{several && `, ${depot(p.depot_id)}`}</span><p>{eur(p.amount)} {RHYTHMS[p.rhythm]}{dec(p.fee).gt(0) && `, darin ${eur(p.fee)} Gebühr`}</p>
          <p className="hint">{!p.active ? 'Angehalten' : next ? `Nächster Termin ${day(next)}` : live(d, p) ? 'Beendet' : 'Ruht, das Depot ist archiviert'}. {count(own.length - out.length, 'Ausführung', 'Ausführungen')} gebucht{out.length > 0 && <>, <button className="link" aria-expanded={skipped === p.id} onClick={() => setSkipped(skipped === p.id ? null : p.id)}>{out.length} ausgelassen</button></>}</p>
          {skipped === p.id && <ul className="bullets">{out.map(r => <li key={r.due_date}>{day(r.due_date)} <button className="link" onClick={() => reopen.mutate(r)}>Wieder anbieten</button></li>)}</ul>}</div>
        <div />
        <div className="row-actions"><button className="link" onClick={() => setEdit(p)}>Ändern</button>
          {/* Beim Fortsetzen beginnt der Plan beim nächsten Termin, damit die Pause nicht als verpasst gilt. */}
          <button className="link" disabled={toggle.isPending} onClick={() => toggle.mutate(p.active ? { ...draft(p), active: false } : { ...draft(p), active: true, start_date: nextDue(p, new Date(Date.parse(d.today) - 86_400_000).toISOString().slice(0, 10)) ?? p.start_date })}>{p.active ? 'Anhalten' : 'Fortsetzen'}</button><button className="link" onClick={() => setGone(p)}>Löschen</button></div></li> })}</ul></section>}
    {edit && <PlanForm d={d} plan={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    {form && <TransactionForm preset={{ security: sec.get(form.plan.security_id)!, draft: tx(form.plan, form.p), plan: { id: form.plan.id, due: form.p.due } }} onClose={() => setForm(null)} />}
    {gone && <Confirm title="Sparplan löschen?" action="Sparplan löschen" busy={del.isPending} onClose={() => setGone(null)} onYes={() => del.mutate(gone.id, { onSettled: () => setGone(null) })} text={`${sec.get(gone.security_id)!.name}, ${eur(gone.amount)} ${RHYTHMS[gone.rhythm]}. Schon gebuchte Käufe bleiben erhalten.`} />}
  </>
}

function PlanForm({ d, plan, onClose }: { d: DepotState; plan: SavingsPlan | null; onClose: () => void }) {
  const known = d.securities.find(s => s.id === plan?.security_id)
  const [id] = useState(() => plan?.id ?? crypto.randomUUID()), [security, setSecurity] = useState<SecurityDraft | null>(known ?? null), [tried, setTried] = useState(false)
  const [f, setF] = useState({ amount: toInput(plan?.amount), fee: plan && plan.fee !== '0' ? toInput(plan.fee) : '', rhythm: plan?.rhythm ?? 'month' as Rhythm, start: plan?.start_date ?? d.today, end: plan?.end_date ?? '', depot: plan?.depot_id ?? d.depotId ?? d.main })
  const save = useSave<{ s: SecurityDraft; p: Omit<PlanDraft, 'security_id'> }>(async (st, x) => {
    let sid = d.securities.find(y => y.symbol === x.s.symbol)?.id
    if (!sid) { await st.addSecurity({ symbol: x.s.symbol, name: x.s.name, currency: x.s.currency, exchange: x.s.exchange }); sid = (await st.load()).securities.find(y => y.symbol === x.s.symbol)!.id }
    await st.savePlan({ ...x.p, security_id: sid })
  }, 'Sparplan gespeichert')
  const err: Record<string, string> = {}, read = (k: 'amount' | 'fee') => { if (k === 'fee' && !f.fee.trim()) return '0'; const n = parseNumber(f[k]); if ('error' in n) { err[k] = n.error; return '0' } return n.value }
  const amount = read('amount'), fee = read('fee'), last = d.runs.filter(r => r.plan_id === id).map(r => r.due_date).sort().at(-1), moved = !!plan && (f.start !== plan.start_date || f.rhythm !== plan.rhythm)
  if (!security) err.security = 'Bitte eine Aktie oder einen ETF auswählen.'
  if (!err.amount && Number(amount) === 0) err.amount = 'Der Wert muss größer als 0 sein.'
  if (!err.fee && !err.amount && dec(fee).gte(amount)) err.fee = 'Die Gebühr muss kleiner als die Sparrate sein.'
  if (!f.start) err.start = 'Bitte ein Datum wählen.'
  // Sonst würden schon gebuchte Zeiträume mit neuen Terminen ein zweites Mal vorgeschlagen.
  else if (moved && last && f.start <= last) err.start = `Bis ${day(last)} ist schon alles erledigt. Bitte einen späteren Starttag wählen.`
  if (f.end && f.end < f.start) err.end = 'Das Ende liegt vor dem Start.'
  const show = (k: string) => (tried ? err[k] : undefined), past = !err.start && !err.end ? openDates({ id, rhythm: f.rhythm, start_date: f.start, end_date: f.end || null, active: true } as SavingsPlan, d.runs, d.today).length : 0
  return <Dialog title={plan ? 'Sparplan ändern' : 'Neuer Sparplan'} onClose={onClose}><form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!Object.keys(err).length && !save.isPending) save.mutate({ s: security!, p: { id, depot_id: f.depot, amount, fee, rhythm: f.rhythm, start_date: f.start, end_date: f.end || null, active: plan?.active ?? true } }, { onSuccess: onClose }) }}><div className="dialog-body tall">
    {security ? <div className="picked"><div><b>{security.name}</b><small>{security.symbol}{security.exchange && `, ${security.exchange}`}</small></div>{!plan && <button type="button" className="link" onClick={() => setSecurity(null)}>Andere wählen</button>}</div> : <><SecuritySearch autoFocus onPick={setSecurity} />{show('security') && <p className="hint error">{err.security}</p>}</>}
    <div className="cols"><Field label="Sparrate in EUR" error={show('amount')}>{p => <input {...p} className="secret" inputMode="decimal" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} />}</Field><Field label="Gebühr je Ausführung in EUR" hint="in der Sparrate enthalten" error={show('fee')}>{p => <input {...p} className="secret" inputMode="decimal" placeholder="0,00" value={f.fee} onChange={e => setF({ ...f, fee: e.target.value })} />}</Field></div>
    <div className="cols"><Field label="Rhythmus">{p => <select {...p} value={f.rhythm} onChange={e => setF({ ...f, rhythm: e.target.value as Rhythm })}>{Object.entries(RHYTHMS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</Field>
      {d.active.length > 1 && <Field label="Depot">{p => <select {...p} value={f.depot} onChange={e => setF({ ...f, depot: e.target.value })}>{d.active.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</Field>}</div>
    <div className="cols"><Field label="Erster Termin" error={show('start')}>{p => <input {...p} type="date" value={f.start} onChange={e => setF({ ...f, start: e.target.value })} />}</Field><Field label="Letzter Termin" hint="leer lassen, wenn offen" error={show('end')}>{p => <input {...p} type="date" value={f.end} onChange={e => setF({ ...f, end: e.target.value })} />}</Field></div>
    <p className="hint">Fällt ein Termin auf einen handelsfreien Tag, gilt der nächste Handelstag.{past > 0 && ` Zum Start ${past === 1 ? 'wartet ein Vorschlag' : `warten ${past} Vorschläge`}.`}</p>
  </div><footer className="dialog-foot"><button type="button" onClick={onClose}>Abbrechen</button><button className="primary" disabled={save.isPending}>Speichern</button></footer></form></Dialog>
}
