import { Scroll } from '../ui/Scroll'
import { useMemo, useState } from 'react'
import { cashOn } from '../core/cash'
import { count, day, eur, money, pct, qty } from '../core/format'
import { yearReport } from '../core/report'
import { useSeries } from '../data/hooks'
import { Fact, Gain, Percent } from '../ui/basics'
import { useDepotView } from '../ui/depotView'

const asDec = (v: { value: number } | null) => (v ? eur(v.value) : '–')
export function Report() {
  const d = useDepotView(), { series, history } = useSeries(d), now = Number(d.today.slice(0, 4)), first = Math.min(now, Number(d.from.slice(0, 4))), [year, setYear] = useState(now)
  const cash = useMemo(() => d.book.cash.filter(e => (d.depotId === null || e.depot_id === d.depotId) && cashOn(d.depots.find(x => x.id === e.depot_id), e.entry_date)), [d.book, d.depotId, d.depots])
  const r = useMemo(() => yearReport({ year, trades: d.positions.flatMap(p => p.ledger.trades), income: d.positions.flatMap(p => p.ledger.income), transactions: d.transactions, cash, points: series?.points ?? [] }), [year, d.positions, d.transactions, cash, series])
  const sec = new Map(d.securities.map(s => [s.id, s])), depot = d.depots.find(x => x.id === d.depotId)?.name ?? (d.depots.length > 1 ? 'Alle Depots' : d.depots[0]?.name ?? 'Depot')
  const loading = !series && (history.isPending || d.pricing), line = (label: string, v: typeof r.feeSum) => v.gt(0) && <tr><td>{label}</td><td className="r">{eur(v)}</td></tr>
  const print = () => {
    // Der Dateiname beim Sichern als PDF kommt aus dem Seitentitel.
    const old = document.title; document.title = `StockWatch Jahresbericht ${year}`; window.addEventListener('afterprint', () => { document.title = old }, { once: true }); window.print()
  }
  return (
    <>
      <div className="bar-head"><h1>Jahresbericht {year}</h1><div className="filters no-print"><select aria-label="Jahr" value={year} onChange={e => setYear(Number(e.target.value))}>{Array.from({ length: now - first + 1 }, (_, i) => now - i).map(y => <option key={y}>{y}</option>)}</select><button className="primary" onClick={print} disabled={loading}>Drucken oder als PDF sichern</button></div></div>
      <p className="quiet">{depot}, {year === now ? `1. Januar bis ${day(d.today)}, das Jahr läuft noch` : '1. Januar bis 31. Dezember'}. Erstellt am {day(d.today)}. Alle Beträge in EUR.</p>
      <p className="notice">Eigene Übersicht aus deinen Buchungen, keine Steuerbescheinigung. Verbindlich sind die Unterlagen deiner Bank.</p>
      {series && series.missing.length > 0 && <p className="notice">Für {series.missing.join(', ')} fehlen Kurse. Tage ohne vollständige Kurse sind im Depotwert nicht berücksichtigt.</p>}
      <section aria-labelledby="jb-wert"><h2 id="jb-wert">Depotwert</h2>{loading ? <p className="placeholder loading">Kurse werden geladen …</p> : <dl className="facts">
        <Fact label="Zu Beginn" hint={r.start ? `Stand ${day(r.start.date)}` : 'vor dem ersten Kauf'}>{r.start ? asDec(r.start) : eur(0)}</Fact><Fact label="Am Ende" hint={r.end ? `Stand ${day(r.end.date)}` : 'keine Kurse in diesem Jahr'}>{asDec(r.end)}</Fact>
        <Fact label="Ergebnis im Jahr" hint="Wertänderung ohne Zu- und Abflüsse">{r.end ? <Gain v={r.change} /> : '–'}</Fact><Fact label="Rendite" hint="zeitgewichtet">{r.end && !series?.negative ? <Percent v={r.ttwror} /> : '–'}</Fact></dl>}
        {!loading && <p className="hint">Zuflüsse {eur(r.inflow)}, Abflüsse {eur(r.outflow)}{d.depots.some(x => x.cash_since) ? '. Mit Verrechnungskonto sind das Ein- und Auszahlungen, sonst Käufe, Verkäufe und Dividenden.' : ' aus Käufen, Verkäufen und Dividenden.'}</p>}</section>
      <section aria-labelledby="jb-verk"><h2 id="jb-verk">Verkäufe</h2>{r.trades.length === 0 ? <p className="quiet">Kein Verkauf in diesem Jahr.</p> : <><p className="summary">Ergebnis <b><Gain v={r.stats.profit} /></b> aus {count(r.stats.count, 'Verkauf', 'Verkäufen')}</p><Scroll label="Verkäufe"><table><thead><tr><th>Datum</th><th>Aktie</th><th className="r">Stück</th><th className="r">Kurs</th><th className="r">Erlös</th><th className="r">Kaufwert</th><th className="r">Ergebnis</th></tr></thead>
        <tbody>{r.trades.map(t => <tr key={t.txId}><td>{day(t.date)}</td><td>{sec.get(t.securityId)?.name}</td><td className="r">{qty(t.quantity)}</td><td className="r">{money(t.price, t.currency)}</td><td className="r">{eur(t.proceeds)}</td><td className="r">{eur(t.cost)}</td><td className="r"><Gain v={t.profit} /></td></tr>)}</tbody>
        <tfoot><tr><td colSpan={4}>Summe</td><td className="r">{eur(r.stats.proceeds)}</td><td className="r">{eur(r.stats.cost)}</td><td className="r"><Gain v={r.stats.profit} /></td></tr></tfoot></table></Scroll></>}
        {r.trades.length > 0 && <p className="hint">Erlös nach Gebühren, Kaufwert samt Kaufgebühren, vor Steuern. {r.stats.roi && <>Rendite auf den Kaufwert {pct(r.stats.roi)}.</>}</p>}</section>
      <section aria-labelledby="jb-div"><h2 id="jb-div">Dividenden</h2>{r.income.length === 0 ? <p className="quiet">Keine Dividende in diesem Jahr.</p> : <><p className="summary">Brutto <b>{eur(r.gross)}</b> aus {count(r.income.length, 'Zahlung', 'Zahlungen')}</p><Scroll label="Dividenden"><table><thead><tr><th>Datum</th><th>Aktie</th><th className="r">Brutto</th><th className="r">Netto</th></tr></thead>
        <tbody>{r.income.map(i => <tr key={i.txId}><td>{day(i.date)}</td><td>{sec.get(i.securityId)?.name}</td><td className="r">{eur(i.gross)}</td><td className="r">{eur(i.net)}</td></tr>)}</tbody><tfoot><tr><td colSpan={2}>Summe</td><td className="r">{eur(r.gross)}</td><td className="r">{eur(r.net)}</td></tr></tfoot></table></Scroll></>}</section>
      <section aria-labelledby="jb-geb"><h2 id="jb-geb">Gebühren und Steuern</h2><table className="calc wide"><tbody>
        {r.interest.gt(0) && <tr><td>Zinsen auf Verrechnungskonten, brutto</td><td className="r">{eur(r.interest)}</td></tr>}
        {line('Gebühren bei Käufen', r.fees.buy)}{line('Gebühren bei Verkäufen', r.fees.sell)}{line('Gebühren bei Dividenden', r.fees.dividend)}{line('Gebühren auf Verrechnungskonten', r.fees.cash)}<tr className="total"><td>Gebühren zusammen</td><td className="r">{eur(r.feeSum)}</td></tr>
        {line('Steuern bei Käufen', r.taxes.buy)}{line('Steuern bei Verkäufen', r.taxes.sell)}{line('Steuern auf Dividenden', r.taxes.dividend)}{line('Steuern auf Zinsen', r.taxes.cash)}<tr className="total"><td>Steuern zusammen</td><td className="r">{eur(r.taxSum)}</td></tr></tbody></table>
        <p className="hint">Nur Gebühren und Steuern, die du bei den Buchungen erfasst hast. Die Gebühren sind in Kaufwert, Erlös und Dividenden oben schon berücksichtigt.</p></section>
    </>)
}
