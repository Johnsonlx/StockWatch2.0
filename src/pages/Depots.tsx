import { useMemo, useState } from 'react'
import { cashLines, entryCash } from '../core/cash'
import { day, eur, eurSigned, parseNumber, toInput, tone } from '../core/format'
import { dec } from '../core/ledger'
import type { CashEntry, CashKind, DepotInfo } from '../core/types'
import { useDepot, useSave, type DepotState } from '../data/hooks'
import { NOT_EXTENDED, type CashDraft, type DepotDraft } from '../data/store'
import { Confirm, Dialog, Fact, Gain, Loading, Value } from '../ui/basics'
import { chooseDepot } from '../ui/depotView'
import { describe } from '../ui/describe'
import { Field, KINDS, TransactionForm } from '../ui/TransactionForm'

export const CASH_KINDS: Record<CashKind, string> = { deposit: 'Einzahlung', withdrawal: 'Auszahlung', interest: 'Zinsen', fee: 'Kontogebühr' }

/** Depots verwalten; zu jedem gehört auf Wunsch ein Verrechnungskonto. */
export function Depots() {
  const d = useDepot(), [edit, setEdit] = useState<DepotInfo | 'new' | null>(null), [move, setMove] = useState(false)
  if (!d.depot.data) return <Loading d={d} />
  if (!d.extended) return <><h1>Depots</h1><p className="notice">{NOT_EXTENDED}</p></>
  return <>
    <div className="bar-head"><h1>Depots</h1><div className="filters">{d.active.length > 1 && d.securities.length > 0 && <button onClick={() => setMove(true)}>Aktien übertragen</button>}<button className="primary" onClick={() => setEdit('new')}>Neues Depot</button></div></div>
    <p>Verkäufe verbrauchen die ältesten Stücke im selben Depot (FIFO). Ein Übertrag nimmt Kaufdatum und Kaufwert mit und zählt nicht als Verkauf.</p>
    {d.depots.map(x => <One key={x.id} id={x.id} info={x} onEdit={() => setEdit(x)} />)}
    {edit && <DepotForm d={d} info={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    {move && <TransactionForm preset={{ kind: 'transfer' }} onClose={() => setMove(false)} />}
  </>
}

function One({ id, info, onEdit }: { id: string; info: DepotInfo; onEdit: () => void }) {
  const d = useDepot(id), [account, setAccount] = useState(false), t = d.totals, balance = d.cash.byDepot.get(id)
  const save = useSave<DepotDraft>((s, x) => s.saveDepot(x), x => (x.archived ? 'Depot archiviert' : 'Depot wieder aktiv'))
  return <section aria-label={info.name}><div className="bar-head"><h2>{info.name}{info.is_main && info.name !== 'Hauptdepot' && <em className="tag mute">Hauptdepot</em>}{info.archived && <em className="tag mute">archiviert</em>}</h2>
    <div className="row-actions"><button className="link" onClick={onEdit}>Ändern</button>{!info.is_main && <button className="link" disabled={save.isPending} onClick={() => save.mutate({ id, name: info.name, cash_since: info.cash_since, archived: !info.archived })}>{info.archived ? 'Wieder aktivieren' : 'Archivieren'}</button>}<a href="#/portfolio" onClick={() => chooseDepot(id)}>Positionen zeigen</a></div></div>
    <dl className="facts"><Fact label="Wert der Aktien" hint={`${t.openCount} ${t.openCount === 1 ? 'Position' : 'Positionen'}`}>{t.openCount && !t.value.gt(0) ? <Value v={null} pricing={d.pricing} /> : eur(t.value)}</Fact>
      <Fact label="Nicht realisiert">{t.value.gt(0) ? <Gain v={t.unrealized} p={t.unrealizedPct} /> : eur(0)}</Fact><Fact label="Realisiert"><Gain v={t.realized} /></Fact>
      <Fact label="Verrechnungskonto" hint={info.cash_since ? `seit ${day(info.cash_since)}` : <button className="link" onClick={onEdit}>einschalten</button>}>{balance ? <span className={balance.lt(0) ? 'neg' : undefined}>{eur(balance)}</span> : 'ausgeschaltet'}</Fact></dl>
    {balance?.lt(0) && <p className="notice">Das Konto ist im Minus. Vermutlich fehlt eine Einzahlung.</p>}
    {info.cash_since && <details className="log" onToggle={e => setAccount(e.currentTarget.open)}><summary>Kontobewegungen</summary>{account && <Account d={d} info={info} />}</details>}
  </section>
}

function Account({ d, info }: { d: DepotState; info: DepotInfo }) {
  const lines = useMemo(() => cashLines(info, d.every, d.book.cash).reverse(), [info, d.every, d.book.cash]), [shown, setShown] = useState(30)
  const [form, setForm] = useState<CashEntry | 'new' | null>(null), [gone, setGone] = useState<CashEntry | null>(null)
  const del = useSave<string>((s, id) => s.deleteCash(id), 'Bewegung gelöscht'), name = useMemo(() => new Map(d.securities.map(s => [s.id, s.name])), [d.securities])
  const early = d.book.cash.filter(e => e.depot_id === info.id && e.entry_date < info.cash_since!).length
  return <><p className="actions"><button onClick={() => setForm('new')}>Bewegung erfassen</button></p>
    {early > 0 && <p className="hint">{early} {early === 1 ? 'Bewegung liegt' : 'Bewegungen liegen'} vor dem Starttag und {early === 1 ? 'zählt' : 'zählen'} deshalb nicht.</p>}
    {!lines.length ? <p className="placeholder">Noch keine Bewegung. Käufe, Verkäufe und Dividenden ab dem {day(info.cash_since!)} erscheinen hier von selbst.</p> :
      <ul className="entries">{lines.slice(0, shown).map(l => <li key={l.id}><div><b>{l.entry ? CASH_KINDS[l.entry.kind] : KINDS[l.tx!.kind]}</b> <span className="quiet">{day(l.date)}</span>{l.tx && <p>{name.get(l.tx.security_id)}: {describe(l.tx)}</p>}{l.entry && dec(l.entry.tax).gt(0) && <p className="hint">{eur(l.entry.amount)} abzüglich {eur(l.entry.tax)} Steuer</p>}{l.entry?.note && <p className="hint">{l.entry.note}</p>}</div>
        <div className="r"><b className={tone(l.amount)}>{eurSigned(l.amount)}</b><p className="quiet">Stand {eur(l.balance)}</p></div>
        {l.entry && <div className="row-actions"><button className="link" onClick={() => setForm(l.entry)}>Ändern</button><button className="link" onClick={() => setGone(l.entry)}>Löschen</button></div>}</li>)}</ul>}
    {lines.length > shown && <p className="center"><button onClick={() => setShown(shown + 100)}>Weitere anzeigen</button></p>}
    {form && <CashForm info={info} entry={form === 'new' ? null : form} today={d.today} onClose={() => setForm(null)} />}
    {gone && <Confirm title="Bewegung löschen?" action="Bewegung löschen" busy={del.isPending} onClose={() => setGone(null)} onYes={() => del.mutate(gone.id, { onSettled: () => setGone(null) })} text={`${CASH_KINDS[gone.kind]} vom ${day(gone.entry_date)}: ${eur(entryCash(gone).abs())}. Kontostand und Rendite werden neu berechnet.`} />}
  </>
}

function CashForm({ info, entry, today, onClose }: { info: DepotInfo; entry: CashEntry | null; today: string; onClose: () => void }) {
  const [id] = useState(() => entry?.id ?? crypto.randomUUID()), [kind, setKind] = useState<CashKind>(entry?.kind ?? 'deposit'), [f, setF] = useState({ date: entry?.entry_date ?? today, amount: toInput(entry?.amount), tax: entry && entry.tax !== '0' ? toInput(entry.tax) : '', note: entry?.note ?? '' }), [tried, setTried] = useState(false)
  const save = useSave<CashDraft>((s, e) => s.saveCash(e), e => `${CASH_KINDS[e.kind]} gespeichert`), err: Record<string, string> = {}
  const read = (k: 'amount' | 'tax', empty: string | null) => { if (!f[k].trim() && empty !== null) return empty; const n = parseNumber(f[k]); if ('error' in n) { err[k] = n.error; return '0' } return n.value }
  const amount = read('amount', null), tax = kind === 'interest' ? read('tax', '0') : '0'
  if (!err.amount && Number(amount) === 0) err.amount = 'Der Wert muss größer als 0 sein.'
  if (!err.tax && dec(tax).gt(amount)) err.tax = 'Die Steuer ist höher als die Zinsen.'
  if (!f.date || f.date > today) err.date = 'Bitte ein Datum bis heute wählen.'
  else if (f.date < info.cash_since!) err.date = `Das Konto beginnt am ${day(info.cash_since!)}. Frühere Bewegungen zählen nicht.`
  const show = (k: string) => (tried ? err[k] : undefined)
  return <Dialog title={entry ? 'Bewegung ändern' : `Bewegung in ${info.name}`} onClose={onClose}><form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!Object.keys(err).length && !save.isPending) save.mutate({ id, depot_id: info.id, kind, entry_date: f.date, amount, tax, note: f.note.trim() }, { onSuccess: onClose }) }}><div className="dialog-body">
    <div className="segments" role="radiogroup" aria-label="Art der Bewegung">{(Object.keys(CASH_KINDS) as CashKind[]).map(k => <button type="button" role="radio" key={k} aria-checked={k === kind} onClick={() => setKind(k)}>{CASH_KINDS[k]}</button>)}</div>
    <div className="cols"><Field label="Datum" error={show('date')}>{p => <input {...p} type="date" max={today} value={f.date} onChange={e => setF({ ...f, date: e.target.value })} />}</Field><Field label={kind === 'interest' ? 'Zinsen vor Steuern in EUR' : 'Betrag in EUR'} error={show('amount')}>{p => <input {...p} className="secret" inputMode="decimal" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} />}</Field></div>
    {kind === 'interest' && <Field label="Einbehaltene Steuer in EUR" error={show('tax')}>{p => <input {...p} className="secret" inputMode="decimal" placeholder="0,00" value={f.tax} onChange={e => setF({ ...f, tax: e.target.value })} />}</Field>}
    <Field label="Notiz">{p => <input {...p} maxLength={1000} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} />}</Field>
    <p className="hint">Käufe, Verkäufe und Dividenden musst du hier nicht erfassen. Sie verändern den Kontostand von selbst.</p>
  </div><footer className="dialog-foot"><button type="button" onClick={onClose}>Abbrechen</button><button className="primary" disabled={save.isPending}>Speichern</button></footer></form></Dialog>
}

function DepotForm({ d, info, onClose }: { d: DepotState; info: DepotInfo | null; onClose: () => void }) {
  const [id] = useState(() => info?.id ?? crypto.randomUUID()), [name, setName] = useState(info?.name ?? ''), [on, setOn] = useState(!!info?.cash_since), [since, setSince] = useState(info?.cash_since ?? d.today), [start, setStart] = useState(''), [tried, setTried] = useState(false)
  const fresh = on && !info?.cash_since, first = d.every.filter(t => t.depot_id === info?.id).map(t => t.trade_date).sort()[0]
  const save = useSave<{ depot: DepotDraft; opening: CashDraft | null }>(async (s, x) => { await s.saveDepot(x.depot); if (x.opening) await s.saveCash(x.opening) }, x => `Depot „${x.depot.name}“ gespeichert`)
  const err: Record<string, string> = {}, opening = start.trim() ? parseNumber(start) : { value: '0' }, clean = name.trim()
  if (!clean) err.name = 'Bitte einen Namen eingeben.'
  else if (d.depots.some(x => x.id !== id && x.name.trim().toLowerCase() === clean.toLowerCase())) err.name = 'Ein Depot mit diesem Namen gibt es schon.'
  if (on && (!since || since > d.today)) err.since = 'Bitte ein Datum bis heute wählen.'
  if (fresh && 'error' in opening) err.start = opening.error
  const [openingId] = useState(() => crypto.randomUUID()), show = (k: string) => (tried ? err[k] : undefined)
  return <Dialog title={info ? 'Depot ändern' : 'Neues Depot'} onClose={onClose}><form noValidate onSubmit={e => {
    e.preventDefault(); setTried(true); if (Object.keys(err).length || save.isPending) return
    save.mutate({ depot: { id, name: clean, archived: info?.archived ?? false, cash_since: on ? since : null }, opening: fresh && 'value' in opening && Number(opening.value) > 0 ? { id: openingId, depot_id: id, kind: 'deposit', entry_date: since, amount: opening.value, tax: '0', note: 'Anfangsbestand' } : null }, { onSuccess: onClose })
  }}><div className="dialog-body">
    <Field label="Name" hint="zum Beispiel der Name des Brokers" error={show('name')}>{p => <input {...p} autoFocus={!info} maxLength={60} value={name} onChange={e => setName(e.target.value)} />}</Field>
    <label className="check"><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} /> Verrechnungskonto führen</label>
    {on ? <><div className="cols"><Field label="Konto beginnt am" hint={first && since !== first ? <button type="button" className="link" onClick={() => setSince(first)}>Ab der ersten Buchung ({day(first)})</button> : undefined} error={show('since')}>{p => <input {...p} type="date" max={d.today} value={since} onChange={e => setSince(e.target.value)} />}</Field>
      {fresh && <Field label="Guthaben an diesem Tag in EUR" hint="wird als Einzahlung gebucht" error={show('start')}>{p => <input {...p} className="secret" inputMode="decimal" placeholder="0,00" value={start} onChange={e => setStart(e.target.value)} />}</Field>}</div>
      <p className="hint">Ab diesem Tag verändern Käufe, Verkäufe und Dividenden das Guthaben. Es zählt zum Depotwert. Für die Rendite gelten dann nur noch Ein- und Auszahlungen als Geldzufluss, deshalb kann sie von der bisherigen abweichen.</p></>
      : info?.cash_since ? <p className="hint">Erfasste Bewegungen bleiben gespeichert und zählen erst wieder, wenn du das Konto einschaltest.</p> : null}
  </div><footer className="dialog-foot"><button type="button" onClick={onClose}>Abbrechen</button><button className="primary" disabled={save.isPending}>Speichern</button></footer></form></Dialog>
}
