import { ChangeLog } from '../ui/ChangeLog'
import { useMemo, useState } from 'react'
import { csvNum, toCsv } from '../core/csv'
import { day, eur } from '../core/format'
import { dec, eurValue, hasMoney, sortTx } from '../core/ledger'
import type { Transaction } from '../core/types'
import { download, Gain, Loading } from '../ui/basics'
import { DeleteBooking } from '../ui/DeleteBooking'
import { KINDS, TransactionForm } from '../ui/TransactionForm'
import { useDepotView } from '../ui/depotView'
import { depotText, describe } from '../ui/describe'

export function Bookings({ find = '' }: { find?: string }) {
  const d = useDepotView(), [kind, setKind] = useState('all'), [q, setQ] = useState(find), [shown, setShown] = useState(100), [edit, setEdit] = useState<Transaction | null>(null), [gone, setGone] = useState<Transaction | null>(null)
  const sec = useMemo(() => new Map(d.securities.map(s => [s.id, s])), [d.securities])
  // dieselben Ergebnisse wie unter „Trades“ und auf der Aktienseite
  const trades = useMemo(() => new Map(d.positions.flatMap(p => p.ledger.trades).map(t => [t.txId, t])), [d.positions])
  const rows = useMemo(() => { const x = q.trim().toLowerCase(); return sortTx(d.transactions).reverse().filter(t => (kind === 'all' || t.kind === kind) && (!x || `${sec.get(t.security_id)?.name} ${sec.get(t.security_id)?.symbol} ${t.note}`.toLowerCase().includes(x))) }, [d.transactions, kind, q, sec])
  if (!d.depot.data) return <Loading d={d} />
  const csv = () => download('stockwatch-buchungen.csv', toCsv([['Datum', 'Art', 'Symbol', 'Name', 'Stück', 'Kurs', 'Betrag', 'Split', 'Währung', 'Kurs 1 EUR', 'Gebühr EUR', 'Steuer EUR', 'Wert EUR', 'Notiz', 'Depot'],
    ...rows.map(t => { const s = sec.get(t.security_id)!, n = (v: string | null, k: number) => (v == null ? '' : csvNum(dec(v), k)); return [day(t.trade_date), KINDS[t.kind], s.symbol, s.name, n(t.quantity, 6), n(t.price, 4), n(t.amount, 2), n(t.ratio, 6), t.currency, n(t.fx_rate, 6), n(t.fee, 2), n(t.tax, 2), csvNum(eurValue(t)), t.note, depotText(t, d.depots)] })]), 'text/csv;charset=utf-8')
  return (
    <>
      <div className="bar-head"><h1>Buchungen</h1><div className="filters"><input type="search" aria-label="Buchungen durchsuchen" placeholder="Aktie oder Notiz" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Art" value={kind} onChange={e => setKind(e.target.value)}><option value="all">Alle Arten</option>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><a className="button" href="#/import">CSV importieren</a><button onClick={csv} disabled={!rows.length}>CSV herunterladen</button></div></div>
      {rows.length === 0 ? <p className="placeholder">{d.transactions.length ? 'Keine Buchung passt zu dieser Auswahl.' : 'Noch keine Buchungen.'}</p> :
        <ul className="entries">{rows.slice(0, shown).map(t => <li key={t.id}><div><a href={`#/aktie/${t.security_id}`}><b>{sec.get(t.security_id)?.name}</b></a> <span className="quiet">{day(t.trade_date)}{d.depots.length > 1 && `, ${depotText(t, d.depots)}`}</span><p>{KINDS[t.kind]}: {describe(t)}</p>{t.note && <p className="hint">{t.note}</p>}</div>
          <div className="r">{hasMoney(t) && <b>{eur(t.kind === 'buy' ? eurValue(t).neg() : eurValue(t))}</b>}{trades.has(t.id) && <p><small className="quiet">Ergebnis </small><Gain v={trades.get(t.id)!.profit} p={trades.get(t.id)!.roi} /></p>}</div>
          <div className="row-actions"><button className="link" onClick={() => setEdit(t)}>Ändern</button><button className="link" onClick={() => setGone(t)}>Löschen</button></div></li>)}</ul>}
      {rows.length > shown && <p className="center"><button onClick={() => setShown(shown + 200)}>Weitere {Math.min(200, rows.length - shown)} von {rows.length} anzeigen</button></p>}
      <ChangeLog />
      {edit && <TransactionForm preset={{ security: sec.get(edit.security_id)!, edit }} onClose={() => setEdit(null)} />}
      {gone && <DeleteBooking t={gone} name={sec.get(gone.security_id)?.name ?? ''} onClose={() => setGone(null)} />}
    </>)
}
