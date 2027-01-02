import { useMemo, useState } from 'react'
import { num, pctSigned, tone } from '../core/format'
import { period } from '../core/performance'
import { monthTable } from '../core/risk'
import { useSeries } from '../data/hooks'
import { Loading, MarketNotice } from '../ui/basics'
import { Compare } from '../ui/Compare'
import { EmptyDepot, useDepotView } from '../ui/depotView'
import { Risk } from '../ui/Risk'
import { Scroll } from '../ui/Scroll'
import { SplitNotice, useMissingSplits } from '../ui/Splits'
import { PERIODS, periodStart } from './Overview'
import { NoBookings } from './Portfolio'

const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']
/** Rendite gegen den Markt, je Monat und mit Risiko. Rechnet mit derselben Reihe wie das Dashboard. */
export function Performance() {
  const d = useDepotView(), { history, series } = useSeries(d), [range, setRange] = useState(4), splits = useMissingSplits(d, history.data?.history)
  const from = useMemo(() => periodStart(range, d.today), [range, d.today]), p = useMemo(() => (series ? period(series.points, from) : null), [series, from])
  const years = useMemo(() => (series ? monthTable(period(series.points, null)?.points ?? []) : []), [series]), most = Math.max(1, ...years.flatMap(y => y.months.map(m => Math.abs(m?.pct ?? 0))))
  if (!d.depot.data) return <Loading d={d} />
  if (!d.transactions.length && !d.cash.on) return d.every.length || d.depotId ? <EmptyDepot /> : <NoBookings />
  const ready = series && !series.negative && series.points.length > 1, wait = history.isFetching || d.pricing
  return <>
    <h1>Performance</h1>
    <MarketNotice d={d} /><SplitNotice missing={[...splits.values()].flat()} />
    {!ready ? <p className={`placeholder${wait ? ' loading' : ''}`}>{wait ? 'Kurshistorie wird geladen …' : series?.negative ? 'Das Verrechnungskonto war zeitweise stark im Minus. Die Rendite stimmt erst, wenn die fehlenden Einzahlungen erfasst sind.' : 'Die Rendite erscheint ab dem zweiten Handelstag.'}</p> : <>
      <section aria-labelledby="markt"><div className="bar-head"><h2 id="markt">Depot gegen den Markt</h2><div className="segments small" role="group" aria-label="Zeitraum">{PERIODS.map(([l], i) => <button key={l} aria-pressed={i === range} onClick={() => setRange(i)}>{l}</button>)}</div></div>
        <Compare d={d} series={series} from={from} />{p && <Risk points={p.points} />}</section>
      <section aria-labelledby="monate"><h2 id="monate">Rendite je Monat in Prozent</h2>
        <Scroll label="Rendite je Monat"><table className="heat"><thead><tr><th>Jahr</th>{MONTHS.map(m => <th key={m}>{m}</th>)}<th>Gesamt</th></tr></thead><tbody>{years.map(y => <tr key={y.year}><th scope="row">{y.year}</th>{y.months.map((m, i) => m ? <td key={i} className={`${m.pct > 0.05 ? 'up-m' : m.pct < -0.05 ? 'down-m' : ''}${m.part ? ' part' : ''}`} style={{ '--w': `${Math.round(10 + (Math.abs(m.pct) / most) * 26)}%` } as React.CSSProperties}>{Math.abs(m.pct) < 0.05 ? '0,0' : `${m.pct > 0 ? '+' : '−'}${num(Math.abs(m.pct), 1)}`}</td> : <td key={i}><span className="quiet">–</span></td>)}<td className={tone(y.pct)}>{pctSigned(y.pct)}</td></tr>)}</tbody></table></Scroll>
        <p className="hint">Zeitgewichtete Rendite, Ein- und Auszahlungen verfälschen nichts. Gestrichelt umrandet: erster oder laufender Monat, noch nicht vollständig.{series.missing.length > 0 && ` Für ${series.missing.join(', ')} fehlen Kurse, einzelne Tage sind ausgelassen.`}</p></section></>}
  </>
}
