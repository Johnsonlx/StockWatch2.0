import { Scroll } from '../ui/Scroll'
import { useMemo, useState } from 'react'
import { csvNum, toCsv } from '../core/csv'
import { dividendRows, entitledShares } from '../core/dividends'
import { amount, day, eur, money, pct } from '../core/format'
import { dec, type Dec } from '../core/ledger'
import { buckets } from '../core/stats'
import { useHistory } from '../data/hooks'
import { download, Fact } from '../ui/basics'
import { BarChart } from '../ui/charts'
import { useDepotView } from '../ui/depotView'
import { Forecast } from '../ui/Forecast'
import { TransactionForm } from '../ui/TransactionForm'

const sum = (xs: Dec[]) => xs.reduce<Dec>((s, x) => s.add(x), dec(0))
export function Dividends() {
  const d = useDepotView(), history = useHistory(d), [span, setSpan] = useState('all'), [form, setForm] = useState(false)
  const income = useMemo(() => d.positions.flatMap(p => p.ledger.income).sort((a, b) => (a.date < b.date ? 1 : -1)), [d.positions])
  const years = useMemo(() => [...new Set([...income.map(i => i.date.slice(0, 4)), d.today.slice(0, 4)])].sort().reverse(), [income, d.today])
  const within = (i: { date: string }) => span === 'all' || i.date.startsWith(span)
  const inc = income.filter(within), rows = dividendRows(d.positions, history.data?.history ?? {}, d.today, within)
  const sec = new Map(d.securities.map(s => [s.id, s]))
  const byYear = [...buckets([], income, 'year', d.today)].reverse().map(b => { const own = income.filter(i => i.date.startsWith(b.key)); return { year: b.key, gross: b.income, net: sum(own.map(i => i.net)), count: own.length } })
  const unit = span === 'all' ? 'year' as const : 'month' as const
  // Im gewählten Jahr immer alle zwölf Monate zeigen
  const parts = span === 'all' ? buckets([], income, 'year', d.today).map(b => ({ key: b.key, label: b.key, value: b.income })) : Array.from({ length: 12 }, (_, i) => { const m = String(i + 1).padStart(2, '0'); return { key: `${span}-${m}`, label: m, value: sum(inc.filter(x => x.date.startsWith(`${span}-${m}`)).map(x => x.gross)) } })
  const bars = parts.map(b => ({ key: b.key, label: b.label, value: Number(b.value), detail: <><b>{unit === 'year' ? b.label : `${b.label}/${span}`}</b><span>Brutto: {eur(b.value)}</span></>, row: [b.label, eur(b.value)] }))
  const gross = sum(inc.map(i => i.gross)), net = sum(inc.map(i => i.net)), open = d.positions.filter(p => p.ledger.quantity.gt(0))
  const lastYear = rows.filter(r => r.perShare && r.position.ledger.quantity.gt(0)), yearly = sum(lastYear.map(r => r.perShare!.mul(r.position.ledger.quantity))), cost = sum(open.map(p => p.ledger.cost))
  const paid = (i: (typeof inc)[number]) => { const p = d.positions.find(x => x.security.id === i.securityId)!, t = p.transactions.find(x => x.id === i.txId)!, q = entitledShares(p.transactions, i.date, history.data?.history[p.security.symbol], i.depotId); return [q.gt(0) && `${money(i.gross.div(q), 'EUR')} je Aktie`, t.currency !== 'EUR' && `gezahlt ${amount(t.amount, t.currency)}`].filter(Boolean).join(', ') }
  const csv = () => download('stockwatch-dividenden.csv', toCsv([['Zahlungsdatum', 'Symbol', 'Name', 'Brutto EUR', 'Netto EUR'], ...inc.map(i => [day(i.date), sec.get(i.securityId)!.symbol, sec.get(i.securityId)!.name, csvNum(i.gross), csvNum(i.net)])]), 'text/csv;charset=utf-8')
  return (
    <>
      <div className="bar-head"><h1>Dividenden</h1><div className="filters"><select aria-label="Zeitraum" value={span} onChange={e => setSpan(e.target.value)}><option value="all">Alle Jahre</option>{years.map(y => <option key={y}>{y}</option>)}</select><button onClick={() => setForm(true)}>Dividende erfassen</button></div></div>
      {income.length === 0 ? <div className="empty"><p>Noch keine Dividende gebucht. Erfasse eine Zahlung oder übernimm sie per <a href="#/import">CSV-Import</a>.</p></div> : <>
        <section className="lead"><div className="lead-main"><h2>Erhalten, brutto</h2><p className="big">{eur(gross)}</p><p className="quiet">{inc.length} {inc.length === 1 ? 'Zahlung' : 'Zahlungen'}</p></div>
          <dl className="facts"><Fact label="Netto" hint="nach erfassten Steuern und Gebühren">{eur(net)}</Fact><Fact label="Steuern auf Dividenden" hint="soweit erfasst">{eur(gross.sub(net))}</Fact>
            <Fact label="Rendite auf Kaufwert" hint="offene Aktien, Zahlungen des letzten Jahres">{cost.gt(0) ? pct(yearly.div(cost).mul(100)) : '–'}</Fact></dl></section>
        <section aria-labelledby="dz"><h2 id="dz">{unit === 'year' ? 'Entwicklung je Jahr' : `Monate ${span}`}</h2><BarChart sensitive bars={bars} head={[unit === 'year' ? 'Jahr' : 'Monat', 'Brutto']} label={`Dividenden je ${unit === 'year' ? 'Jahr' : 'Monat'}, Summe ${eur(gross)}`} /></section></>}
      {open.length > 0 && <Forecast d={d} history={history.data?.history} loading={history.isPending} />}
      {rows.length > 0 && <section aria-labelledby="da"><h2 id="da">Nach Aktie</h2><Scroll label="Nach Aktie"><table><thead><tr><th>Aktie</th><th className="r">Zahlungen</th><th className="r">Brutto</th><th className="r">Netto</th><th className="r">Je Aktie im letzten Jahr</th><th className="r">Rendite auf Kaufwert</th><th className="r">Rendite am Kurs</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.position.security.id}><td><a href={`#/aktie/${r.position.security.id}`}>{r.position.security.name}</a>{!r.position.ledger.quantity.gt(0) && <small className="quiet"> verkauft</small>}</td><td className="r">{r.count}</td><td className="r">{eur(r.gross)}</td><td className="r">{eur(r.net)}</td><td className="r">{r.perShare ? money(r.perShare, 'EUR') : '–'}</td><td className="r">{pct(r.yieldOnCost)}</td><td className="r">{pct(r.marketYield)}</td></tr>)}</tbody></table></Scroll>
        <p className="hint"><b>Rendite auf Kaufwert:</b> deine Brutto-Dividenden je Aktie im letzten Jahr geteilt durch deinen Kaufwert je Aktie. Teilverkäufe verfälschen den Wert nicht, weil je Aktie gerechnet wird. <b>Rendite am Kurs:</b> Ausschüttung des letzten Jahres laut Yahoo Finance geteilt durch den aktuellen Kurs.
          {Object.values(history.data?.history ?? {}).some(h => !h.dividends) && ' Der Kursdienst liefert noch keine Ausschüttungen. Der Betreiber muss ihn aktualisieren (Funktion „market“).'}</p></section>}
      {income.length > 0 && <section aria-labelledby="dj"><h2 id="dj">Nach Kalenderjahr</h2><Scroll label="Nach Kalenderjahr"><table><thead><tr><th>Jahr</th><th className="r">Zahlungen</th><th className="r">Brutto</th><th className="r">Netto</th></tr></thead><tbody>{byYear.map(y => <tr key={y.year}><td>{y.year}</td><td className="r">{y.count}</td><td className="r">{eur(y.gross)}</td><td className="r">{eur(y.net)}</td></tr>)}</tbody></table></Scroll></section>}
      {inc.length > 0 && <section aria-labelledby="de"><div className="bar-head"><h2 id="de">Zahlungen</h2><button onClick={csv}>CSV herunterladen</button></div><ul className="entries">{inc.slice(0, 100).map(i => <li key={i.txId}><div><a href={`#/aktie/${i.securityId}`}><b>{sec.get(i.securityId)?.name}</b></a> <span className="quiet">{day(i.date)}</span><p className="hint">{paid(i)}</p></div><div className="r"><b>{eur(i.gross)}</b>{!i.net.eq(i.gross) && <p className="hint">netto {eur(i.net)}</p>}</div></li>)}</ul>
        {inc.length > 100 && <p className="hint">Die neuesten 100 von {inc.length}. Alle stehen unter Buchungen.</p>}</section>}
      {form && <TransactionForm preset={{ kind: 'dividend' }} onClose={() => setForm(false)} />}
    </>)
}
