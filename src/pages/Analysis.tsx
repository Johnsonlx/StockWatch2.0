import { Subnav } from '../ui/Subnav'
import { Scroll } from '../ui/Scroll'
import { useMemo, useState } from 'react'
import { csvNum, toCsv } from '../core/csv'
import { day, eur, eurSigned, money, num, pct, pctSigned, qty } from '../core/format'
import { irr } from '../core/performance'
import { buckets, tradeStats } from '../core/stats'
import { useDepot } from '../data/hooks'
import { useDepotView } from '../ui/depotView'
import { download, Fact, Gain, Loading, Percent } from '../ui/basics'
import { BarChart } from '../ui/charts'
import { Allowance } from './Allowance'
import { Dividends } from './Dividends'
import { Performance } from './Performance'
import { Report } from './Report'

const TABS = [['performance', 'Performance'], ['', 'Trades'], ['dividenden', 'Dividenden'], ['freibetrag', 'Freibetrag'], ['bericht', 'Jahresbericht']] as const
export function Analysis({ tab = '' }: { tab?: string }) {
  const d = useDepot()
  if (!d.depot.data) return <Loading d={d} />
  return <><Subnav label="Auswertung" tabs={TABS} tab={tab} base="auswertung" />
    {tab === 'performance' ? <Performance /> : tab === 'dividenden' ? <Dividends /> : tab === 'freibetrag' ? <Allowance /> : tab === 'bericht' ? <Report /> : <Sales />}</>
}
function Sales() {
  const d = useDepotView(), [span, setSpan] = useState('all'), [who, setWho] = useState('all'), [result, setResult] = useState('all'), [open, setOpen] = useState<string | null>(null)
  const name = useMemo(() => new Map(d.securities.map(s => [s.id, s])), [d.securities])
  const all = useMemo(() => d.positions.flatMap(p => p.ledger.trades).sort((a, b) => (a.date < b.date ? 1 : -1)), [d.positions])
  const income = useMemo(() => d.positions.flatMap(p => p.ledger.income), [d.positions])
  const years = useMemo(() => [...new Set([...all, ...income].map(t => t.date.slice(0, 4)))].sort().reverse(), [all, income])
  const start = `${Number(d.today.slice(0, 4)) - 1}${d.today.slice(4)}`
  const within = (x: { date: string }) => span === 'all' || (span === '12' ? x.date > start : x.date.startsWith(span))
  const trades = all.filter(within), inc = income.filter(within), s = tradeStats(trades)
  const bySec = [...new Set([...trades, ...inc].map(t => t.securityId))].map(id => ({ sec: name.get(id)!, s: tradeStats(trades.filter(t => t.securityId === id)), div: inc.filter(i => i.securityId === id).reduce((x, i) => x + Number(i.gross), 0) })).sort((a, b) => b.s.profit.cmp(a.s.profit))
  const list = trades.filter(t => (who === 'all' || t.securityId === who) && (result === 'all' || (result === 'win' ? t.profit.gt(0) : t.profit.lt(0))))
  const monthly = buckets(trades, inc, 'month', trades[0]?.date ?? d.today), unit = monthly.length > 36 ? 'year' as const : 'month' as const
  const bars = (unit === 'year' ? buckets(trades, inc, 'year', trades[0]?.date ?? d.today) : monthly).map(b => { const label = unit === 'year' ? b.key : `${b.key.slice(5)}/${b.key.slice(2, 4)}`; return { key: b.key, label, value: Number(b.profit), detail: <><b>{label}</b><span>Realisiert: {eurSigned(b.profit)}</span><span>Dividenden: {eur(b.income)}</span></>, row: [label, eurSigned(b.profit), eur(b.income)] } })
  const total = d.totals.missing.length || d.pricing ? null : irr(d.every, Number(d.totals.value.add(d.cash.balance)), d.today, d.book)

  const several = d.depots.length > 1 && d.depotId === null, place = (id: string) => d.depots.find(x => x.id === id)?.name, shifted = d.depotId !== null && d.transactions.some(t => t.kind === 'transfer')
  if (!all.length && !income.length) return <div className="empty"><h1>Noch keine abgeschlossenen Trades</h1><p>Sobald du einen Verkauf oder eine Dividende buchst, erscheint hier die Auswertung.</p><a href="#/">Zum Depot</a></div>
  const csv = () => download('stockwatch-trades.csv', toCsv([['Verkauft am', 'Symbol', 'Name', 'Stück', 'Kurs', 'Währung', 'Erlös EUR', 'Kaufwert EUR', 'Ergebnis EUR', 'Rendite %', 'Haltedauer Tage', 'Depot'],
    ...list.map(t => [day(t.date), name.get(t.securityId)!.symbol, name.get(t.securityId)!.name, csvNum(t.quantity, 6), csvNum(t.price, 4), t.currency, csvNum(t.proceeds), csvNum(t.cost), csvNum(t.profit), csvNum(t.roi), t.holdingDays, place(t.depotId) ?? ''])]), 'text/csv;charset=utf-8')
  return (
    <>
      <div className="bar-head"><h1>Trades</h1><select aria-label="Zeitraum" value={span} onChange={e => setSpan(e.target.value)}><option value="all">Gesamter Zeitraum</option><option value="12">Letzte 12 Monate</option>{years.map(y => <option key={y}>{y}</option>)}</select></div>
      <section className="lead"><div className="lead-main"><h2>Realisiertes Ergebnis</h2><p className="big"><Gain v={s.profit} /></p><p className="quiet">{s.count} {s.count === 1 ? 'Verkauf' : 'Verkäufe'}, Rendite auf den Kaufwert <Percent v={s.roi} /></p></div>
        <dl className="facts">
          <Fact label="Gewinnquote" hint={`${s.wins} im Plus, ${s.losses} im Minus${s.even ? `, ${s.even} ausgeglichen` : ''}`}>{pct(s.winRate, 1)}</Fact>
          <Fact label="Ø Gewinn"><Gain v={s.avgWin} /></Fact><Fact label="Ø Verlust"><Gain v={s.avgLoss} /></Fact>
          <Fact label="Profitfaktor" hint="Gewinne je 1 € Verlust">{s.profitFactor ? num(s.profitFactor) : 'keine Verluste'}</Fact>
          <Fact label="Ø Haltedauer">{s.avgHoldingDays == null ? '–' : `${num(s.avgHoldingDays, 0)} Tage`}</Fact>
          <Fact label="Dividenden" hint="vor Steuern">{eur(inc.reduce((x, i) => x + Number(i.gross), 0))}</Fact>
          <Fact label="Rendite pro Jahr" hint={shifted ? 'nur für alle Depots zusammen, weil hier Stücke übertragen wurden' : 'interner Zinsfuß, gesamtes Depot seit Beginn'}>{total == null ? <span className="quiet">{shifted ? '–' : 'ab 1 Jahr Laufzeit'}</span> : <Percent v={total} />}</Fact>
        </dl></section>
      <section aria-labelledby="zeit"><h2 id="zeit">Realisiertes Ergebnis je {unit === 'year' ? 'Jahr' : 'Monat'}</h2><BarChart sensitive bars={bars} head={[unit === 'year' ? 'Jahr' : 'Monat', 'Realisiert', 'Dividenden']} label={`Realisiertes Ergebnis je ${unit === 'year' ? 'Jahr' : 'Monat'}, Summe ${eurSigned(s.profit)}`} /></section>
      <section aria-labelledby="aktien"><h2 id="aktien">Nach Aktie</h2><Scroll label="Nach Aktie"><table><thead><tr><th>Aktie</th><th className="r">Realisiert</th><th className="r">Rendite</th><th className="r">Verkäufe</th><th className="r">Gewinnquote</th><th className="r">Kaufwert</th><th className="r">Dividenden</th></tr></thead>
        <tbody>{bySec.map(x => <tr key={x.sec.id}><td><a href={`#/aktie/${x.sec.id}`}>{x.sec.name}</a></td><td className="r"><Gain v={x.s.profit} /></td><td className="r"><Percent v={x.s.roi} /></td><td className="r">{x.s.count}</td><td className="r">{pct(x.s.winRate, 0)}</td><td className="r">{eur(x.s.cost)}</td><td className="r">{eur(x.div)}</td></tr>)}</tbody></table></Scroll></section>
      <section aria-labelledby="trades"><div className="bar-head"><h2 id="trades">Einzelne Verkäufe</h2><div className="filters">
        <select aria-label="Aktie" value={who} onChange={e => setWho(e.target.value)}><option value="all">Alle Aktien</option>{bySec.filter(x => x.s.count).map(x => <option key={x.sec.id} value={x.sec.id}>{x.sec.name}</option>)}</select>
        <select aria-label="Ergebnis" value={result} onChange={e => setResult(e.target.value)}><option value="all">Alle Ergebnisse</option><option value="win">Nur Gewinne</option><option value="loss">Nur Verluste</option></select>
        <button onClick={csv} disabled={!list.length}>CSV herunterladen</button></div></div>
        {list.length === 0 ? <p className="placeholder">Kein Verkauf passt zu dieser Auswahl.</p> : <ul className="entries">{list.map(t => <li key={t.txId}>
          <div><b>{name.get(t.securityId)!.name}</b> <span className="quiet">{day(t.date)}{several && `, ${place(t.depotId)}`}</span><p>{qty(t.quantity)} × {money(t.price, t.currency)}<span className="quiet">, {num(t.holdingDays, 0)} Tage gehalten</span></p></div>
          <div className="r"><b><Gain v={t.profit} /></b><p>{pctSigned(t.roi)}</p></div>
          <div className="row-actions"><button className="link" aria-expanded={open === t.txId} onClick={() => setOpen(open === t.txId ? null : t.txId)}>{open === t.txId ? 'Rechnung ausblenden' : 'Rechnung zeigen'}</button></div>
          {open === t.txId && <table className="calc"><tbody><tr><td>Erlös nach Gebühren</td><td className="r">{eur(t.proceeds)}</td></tr>{t.uses.map((u, i) => <tr key={i}><td>Kaufwert {qty(u.quantity)} Stück vom {day(u.buyDate)}</td><td className="r">{eur(u.cost.neg())}</td></tr>)}<tr className="sum"><td>Ergebnis</td><td className="r"><Gain v={t.profit} /></td></tr></tbody></table>}</li>)}</ul>}</section>
    </>)
}
