import { useQuery } from '@tanstack/react-query'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { amount, day, eur, eurSigned, money, num, parseNumber, pctSigned, qty, toInput, todayIso, tone } from '../core/format'
import { sharesBefore, similarDividend } from '../core/dividends'
import { buildLedger, changedTrades, D, OversoldError, sellable, eurValue } from '../core/ledger'
import type { Kind, SecurityDraft, Transaction, TransactionDraft } from '../core/types'
import { fxAt, lookup } from '../core/valuation'
import { useDepot, useSave, useStore } from '../data/hooks'
import { explain } from '../data/store'
import { Dialog, toast } from './basics'
import { SecuritySearch } from './SecuritySearch'

export const KINDS: Record<Kind, string> = { buy: 'Kauf', sell: 'Verkauf', dividend: 'Dividende', split: 'Aktiensplit' }
const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'DKK', 'SEK', 'NOK', 'CAD', 'AUD', 'JPY', 'HKD', 'PLN', 'CZK', 'ZAR', 'SGD', 'ILS']

export function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: string; children: (p: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label>{children({ id, ...(error ? { 'aria-invalid': true as const } : {}), ...(error || hint ? { 'aria-describedby': id + 'h' } : {}) })}
    {(error || hint) && <div id={id + 'h'}>{error && <p className="hint error">{error}</p>}{hint && <p className="hint">{hint}</p>}</div>}</div>
}
interface Preset { security?: SecurityDraft; kind?: Kind; edit?: Transaction; date?: string; ratio?: string }

export function TransactionForm({ onClose, preset = {} }: { onClose: () => void; preset?: Preset }) {
  const store = useStore(), { securities, transactions, quotes } = useDepot(), e = preset.edit
  const [id] = useState(() => e?.id ?? crypto.randomUUID())
  const [security, setSecurity] = useState<SecurityDraft | null>(preset.security ?? null)
  const [kind, setKind] = useState<Kind>(e?.kind ?? preset.kind ?? 'buy')
  const [date, setDate] = useState(e?.trade_date ?? preset.date ?? todayIso())
  const [time, setTime] = useState(e?.trade_time?.slice(0, 5) ?? '')
  const [f, setF] = useState({ quantity: toInput(e?.quantity), price: toInput(e?.price), amount: toInput(e?.amount), ratio: toInput(e?.ratio ?? preset.ratio), fee: e && e.fee !== '0' ? toInput(e.fee) : '', tax: e && e.tax !== '0' ? toInput(e.tax) : '', note: e?.note ?? '' })
  const [currency, setCurrency] = useState(e?.currency ?? preset.security?.currency ?? '')
  const [ownRate, setOwnRate] = useState<string | null>(e && e.currency !== 'EUR' ? toInput(e.fx_rate) : null)
  const [tried, setTried] = useState(false), [again, setAgain] = useState(false), [loadingPrice, setLoadingPrice] = useState(false)
  const put = (k: keyof typeof f) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value })
  const save = useSave<TransactionDraft>((s, t) => (e ? s.updateTransaction(e, t) : s.addTransaction({ symbol: security!.symbol, name: security!.name, exchange: security!.exchange, currency: security!.currency || currency }, t)),
    t => (e ? 'Buchung geändert' : `${KINDS[t.kind]} gebucht: ${security?.symbol}`))

  const dateOk = /^\d{4}-\d\d-\d\d$/.test(date) && date <= todayIso() && date >= '1970-01-01'
  const foreign = kind !== 'split' && currency !== '' && currency !== 'EUR'
  const fx = useQuery({ queryKey: ['fx-day', currency, date], queryFn: () => store.fx([currency], date), enabled: foreign && dateOk, staleTime: 3_600_000, retry: 0 })
  const ecb = foreign ? fxAt(fx.data?.rates ?? {}, currency, date) : 1
  const rateText = ownRate ?? (ecb ? toInput(String(ecb)) : '')

  const err: Record<string, string> = {}
  const read = (k: string, text: string, optional = false): string => {
    if (optional && !text.trim()) return '0'
    const r = parseNumber(text)
    if ('error' in r) { err[k] = r.error; return '0' }
    if (!optional && Number(r.value) === 0) err[k] = 'Der Wert muss größer als 0 sein.'
    return r.value
  }
  const trade = kind === 'buy' || kind === 'sell'
  const draft: TransactionDraft = {
    id, kind, trade_date: date, trade_time: time || null, note: f.note.trim(), import_ref: e?.import_ref ?? null,
    quantity: trade ? read('quantity', f.quantity) : null, price: trade ? read('price', f.price) : null,
    amount: kind === 'dividend' ? read('amount', f.amount) : null, ratio: kind === 'split' ? read('ratio', f.ratio) : null,
    currency: kind === 'split' ? 'EUR' : currency, fx_rate: foreign ? read('rate', rateText) : '1',
    fee: kind === 'split' ? '0' : read('fee', f.fee, true), tax: kind === 'split' || kind === 'buy' ? '0' : read('tax', f.tax, true),
  }
  if (!security) err.security = 'Bitte eine Aktie auswählen.'
  if (!dateOk) err.date = date > todayIso() ? 'Das Datum liegt in der Zukunft.' : 'Bitte ein gültiges Datum wählen.'
  if (kind !== 'split' && !currency) err.currency = 'Bitte die Währung wählen.'
  if (foreign && !rateText) err.rate = fx.isFetching ? 'EZB-Kurs wird geladen …' : 'Kein EZB-Kurs gefunden. Bitte aus der Abrechnung eintragen.'
  if (kind === 'split' && !err.ratio && draft.ratio === '1') err.ratio = 'Ein Verhältnis von 1 ändert nichts.'

  const known = securities.find(s => s.symbol === security?.symbol)
  const others = useMemo(() => transactions.filter(t => t.security_id === known?.id && t.id !== id), [transactions, known, id])
  const key = JSON.stringify(draft)
  const outcome = useMemo(() => {
    const t: Transaction = { ...(JSON.parse(key) as TransactionDraft), security_id: known?.id ?? 'neu', created_at: e?.created_at ?? '9999', updated_at: '' }
    try { return { ledger: buildLedger([...others, t]), t } } catch (x) { return { problem: x instanceof OversoldError ? `Am ${day(x.tx.trade_date)} sind nur ${qty(x.available)} Stück vorhanden, verkauft würden ${qty(x.wanted)}.` : null, t } }
  }, [key, others, known, e])
  const free = useMemo(() => sellable(others, { id, kind: 'sell', trade_date: date, trade_time: time || null, created_at: e?.created_at ?? '9999' }), [others, id, date, time, e])
  // Was die Buchung an schon gebuchten Verkäufen verändert: Nachträge verschieben, welche Kauflots an der Reihe sind.
  const changes = useMemo(() => { if (!outcome.ledger) return []; try { return changedTrades(buildLedger(e ? [...others, e] : others), outcome.ledger).filter(c => c.txId !== id) } catch { return [] } }, [outcome, others, e, id])
  if (kind === 'sell' && !err.quantity && !err.date && known && new D(draft.quantity!).gt(free.max)) err.quantity = free.max.gt(0) ? `Hier kannst du höchstens ${qty(free.max)} Stück verkaufen.` : `Am ${day(date)} gibt es keine Stücke, die du verkaufen kannst.`
  else if (!Object.keys(err).length && outcome.problem) err.quantity = outcome.problem
  // Dieselbe Dividende nicht versehentlich zweimal buchen, etwa von Hand und per Import.
  const twin = kind === 'dividend' && !e && !err.amount && dateOk ? similarDividend(others, draft) : null
  if (twin && !again) err.twin = 'Bitte bestätigen, dass es eine weitere Zahlung ist.'
  const held = kind === 'dividend' && dateOk ? sharesBefore(others.filter(t => t.kind !== 'split' || t.trade_date <= date), date) : null
  const show = (k: string) => (tried || (k === 'quantity' && outcome.problem && f.quantity) ? err[k] : undefined)

  async function takeClose() {
    if (!security) return
    setLoadingPrice(true)
    try {
      const { history, errors } = await store.history([security.symbol], date)
      const h = history[security.symbol], hit = h?.closes.filter(c => c[0] <= date).at(-1), live = date === todayIso() ? quotes.data?.quotes[security.symbol] : undefined
      const price = live?.price ?? (h ? lookup(h.closes, date) : null)
      if (!price) throw new Error(errors[security.symbol] ?? 'Kein Kurs')
      setF(x => ({ ...x, price: toInput(String(price)) })); setCurrency(live?.currency ?? h!.currency); setOwnRate(null)
      toast(live ? 'Aktueller Kurs übernommen' : `Schlusskurs vom ${day(hit![0])} übernommen`)
    } catch (x) { toast(x instanceof Error && /Kurs/.test(x.message) ? 'Für dieses Datum gibt es keinen Kurs. Bitte von Hand eintragen.' : explain(x), 'error') } finally { setLoadingPrice(false) }
  }
  const valid = Object.keys(err).length === 0
  const trade1 = kind === 'sell' && valid ? outcome.ledger?.trades.find(t => t.txId === id) : undefined

  return (
    <Dialog title={e ? 'Buchung ändern' : 'Buchung erfassen'} onClose={onClose}>
      <form noValidate onSubmit={ev => { ev.preventDefault(); setTried(true); if (valid && !save.isPending) save.mutate(draft, { onSuccess: onClose }) }}>
        <div className="dialog-body">
          {!e && <div className="segments" role="radiogroup" aria-label="Art der Buchung">{(Object.keys(KINDS) as Kind[]).map(k => <button type="button" role="radio" key={k} aria-checked={k === kind} onClick={() => setKind(k)}>{KINDS[k]}</button>)}</div>}
          {security
            ? <div className="picked"><div><b>{security.name}</b><small>{security.symbol}{security.exchange && `, ${security.exchange}`}</small></div>{!e && !preset.security && <button type="button" className="link" onClick={() => { setSecurity(null); setCurrency(''); setOwnRate(null) }}>Andere wählen</button>}</div>
            : <><SecuritySearch autoFocus onPick={s => { setSecurity(s); setCurrency(s.currency); setOwnRate(null) }} />{show('security') && <p className="hint error">{err.security}</p>}</>}
          <div className="cols">
            <Field label={kind === 'dividend' ? 'Zahlungsdatum' : 'Datum'} error={show('date')}>{p => <input {...p} type="date" max={todayIso()} value={date} onChange={x => { setDate(x.target.value); if (!e) setOwnRate(null) }} />}</Field>
            {trade && <Field label="Stück" error={show('quantity')} hint={kind === 'sell' && security ? <>Verfügbar: {qty(free.max)}{free.max.gt(0) && <> <button type="button" className="link" onClick={() => setF({ ...f, quantity: toInput(free.max.toFixed()) })}>Alle verkaufen</button></>}{free.limit && <><br />Am {day(date)} waren {qty(free.held)} Stück im Depot, {qty(free.held.sub(free.max))} davon sind für den späteren Verkauf vom {day(free.limit)} schon vergeben.</>}</> : undefined}>{p => <input {...p} className="secret" inputMode="decimal" value={f.quantity} onChange={put('quantity')} />}</Field>}
            {kind === 'split' && <Field label="Neue Stücke je altem Stück" hint="4 bei einem Split 4:1, 0,1 bei einer Zusammenlegung 1:10" error={show('ratio')}>{p => <input {...p} inputMode="decimal" value={f.ratio} onChange={put('ratio')} />}</Field>}
          </div>
          {kind !== 'split' && <>
            <div className="cols">
              {trade ? <Field label="Kurs je Stück" error={show('price')} hint={security && <button type="button" className="link" disabled={loadingPrice || !dateOk} onClick={takeClose}>{loadingPrice ? 'Wird geladen …' : 'Schlusskurs des Tages übernehmen'}</button>}>{p => <input {...p} inputMode="decimal" value={f.price} onChange={put('price')} />}</Field>
                : <Field label="Bruttobetrag gesamt" error={show('amount')}>{p => <input {...p} className="secret" inputMode="decimal" value={f.amount} onChange={put('amount')} />}</Field>}
              <Field label="Währung" error={show('currency')}>{p => <select {...p} value={currency} onChange={x => { setCurrency(x.target.value); setOwnRate(null) }}><option value="">Bitte wählen</option>{[...new Set([...(currency ? [currency] : []), ...CURRENCIES])].map(c => <option key={c}>{c}</option>)}</select>}</Field>
            </div>
            {foreign && <Field label={`Umrechnung: 1 EUR in ${currency}`} error={rateText ? show('rate') : err.rate} hint={ownRate !== null ? <>Eigener Wert. {ecb && <button type="button" className="link" onClick={() => setOwnRate(null)}>EZB-Kurs {num(ecb, 4)} verwenden</button>}</> : 'Referenzkurs der EZB. Für centgenaue Werte den Kurs der Abrechnung eintragen.'}>{p => <input {...p} inputMode="decimal" value={rateText} onChange={x => setOwnRate(x.target.value)} />}</Field>}
            <div className="cols">
              <Field label="Gebühren in EUR" error={show('fee')}>{p => <input {...p} className="secret" inputMode="decimal" placeholder="0,00" value={f.fee} onChange={put('fee')} />}</Field>
              {kind !== 'buy' && <Field label="Steuern in EUR" error={show('tax')}>{p => <input {...p} className="secret" inputMode="decimal" placeholder="0,00" value={f.tax} onChange={put('tax')} />}</Field>}
            </div></>}
          {twin && <div className="notice"><p>Am {day(twin.trade_date)} ist schon eine Dividende von {amount(twin.amount, twin.currency)} für diese Aktie gebucht.</p><label className="check"><input type="checkbox" checked={again} onChange={x => setAgain(x.target.checked)} /> Das ist eine weitere Zahlung</label>{show('twin') && <p className="hint error">{err.twin}</p>}</div>}
          <details open={!!(e?.note || e?.trade_time)}><summary>Uhrzeit und Notiz</summary>
            <div className="cols">{trade && <Field label="Uhrzeit">{p => <input {...p} type="time" value={time} onChange={x => setTime(x.target.value)} />}</Field>}
              <Field label="Notiz">{p => <input {...p} maxLength={1000} value={f.note} onChange={put('note')} />}</Field></div></details>
          <div className="preview" aria-live="polite">
            {!valid ? 'Die Vorschau erscheint, sobald alle Angaben vollständig sind.' : kind === 'buy' ? <>Kosten inkl. Gebühren <b>{eur(eurValue(outcome.t))}</b></>
              : kind === 'dividend' ? <>Gutschrift nach Gebühren und Steuern <b>{eur(eurValue(outcome.t).sub(draft.tax))}</b>{held && (held.gt(0) ? <small>{money(new D(draft.amount!).div(held), currency)} brutto je Stück bei {qty(held)} Stück am Zahlungstag</small> : <small>Vor diesem Tag war keine Aktie im Bestand. Bitte das Datum prüfen, falls das nicht stimmt.</small>)}</>
                : kind === 'split' ? <>Bestand danach <b>{qty(outcome.ledger?.quantity)} Stück</b>, der Einstand bleibt gleich</>
                  : trade1 && <>Erlös <b>{eur(trade1.proceeds)}</b>, Einstand nach FIFO <b>{eur(trade1.cost)}</b>, Ergebnis <b className={tone(trade1.profit)}>{eurSigned(trade1.profit)} ({pctSigned(trade1.roi)})</b>
                    {trade1.uses.length > 1 && <small>Verbraucht {trade1.uses.map(u => `${qty(u.quantity)} Stück vom ${day(u.buyDate)}`).join(', ')}</small>}</>}
            {valid && changes.length > 0 && <small>Ändert auch {changes.length === 1 ? 'einen späteren Verkauf' : `${changes.length} spätere Verkäufe`}, weil nach FIFO andere Käufe an der Reihe sind: {changes.slice(0, 3).map(c => `${day(c.date)} von ${eurSigned(c.before)} auf ${eurSigned(c.after)}`).join('; ')}{changes.length > 3 && ` und ${changes.length - 3} weitere`}</small>}
            {valid && foreign && trade && <small>{amount(new D(draft.quantity!).mul(draft.price!), currency)} zu 1 EUR = {num(draft.fx_rate, 4, 6)} {currency}</small>}
          </div>
        </div>
        <footer className="dialog-foot"><button type="button" onClick={onClose}>Abbrechen</button><button className="primary" disabled={save.isPending}>{save.isPending ? 'Wird gespeichert …' : e ? 'Änderung speichern' : `${KINDS[kind]} buchen`}</button></footer>
      </form>
    </Dialog>)
}
