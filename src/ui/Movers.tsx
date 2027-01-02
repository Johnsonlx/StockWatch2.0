import { useMemo } from 'react'
import { eur, eurSigned, money, pct, pctSigned, tone } from '../core/format'
import { moves, type Move } from '../core/portfolio'
import { adjusted, change, lastDays } from '../core/ranges'
import type { History } from '../core/types'
import type { DepotState } from '../data/hooks'
import { Icon, type IconName } from './basics'
import { Spark } from './charts'

export function Movers({ d }: { d: DepotState }) {
  const m = useMemo(() => moves(d.positions), [d.positions])
  if (d.pricing || !d.totals.openCount) return null
  const day = m.date === d.today ? 'heute' : m.date ? `am ${m.date.slice(8)}.${m.date.slice(5, 7)}.` : ''
  const list = (title: string, icon: IconName, rows: Move[], none: string) => <div><h3><Icon name={icon} />{title}</h3>{rows.length === 0 ? <p className="quiet">{none}</p> : <ul className="moves">{rows.map(({ position: p, pct, change: by }) => <li key={p.security.id}>
    <a href={`#/aktie/${p.security.id}`}>{p.security.name}</a><b className={tone(pct)}>{pctSigned(pct)}</b>
    <small className="quiet">{p.security.symbol}, {money(p.quote!.price, p.quote!.currency)}</small><small className={tone(pct)}>{eurSigned(by)}</small></li>)}</ul>}</div>
  return (
    <section aria-labelledby="bewegung"><h2 id="bewegung">Tagesbewegungen {day}</h2>
      {m.date ? <div className="two">{list('Stärkste Gewinner', 'up', m.winners, 'Keine Aktie im Plus.')}{list('Stärkste Verlierer', 'down', m.losers, 'Keine Aktie im Minus.')}</div> : <p className="placeholder">Gerade liegen keine aktuellen Kurse vor.</p>}
      {m.date && m.excluded.length > 0 && <p className="hint">Nicht berücksichtigt: {m.excluded.map(x => `${x.symbol} (${x.why})`).join(', ')}.</p>}
    </section>)
}
/** Die vier größten Positionen; die vollständige Liste steht im Portfolio. */
export function Largest({ d, history }: { d: DepotState; history: Record<string, History> | undefined }) {
  const top = d.positions.filter(p => p.ledger.quantity.gt(0) && p.value).sort((a, b) => Number(b.value) - Number(a.value)).slice(0, 4)
  if (d.pricing || !top.length) return null
  return (
    <section aria-labelledby="groesste"><div className="bar-head"><h2 id="groesste">Größte Positionen</h2><a href="#/portfolio">Alle anzeigen</a></div>
      <ul className="pcs">{top.map(p => { const w = lastDays(adjusted(history?.[p.security.symbol], p.quote?.stale ? null : p.quote), 90, d.today); return <li key={p.security.id}><a href={`#/aktie/${p.security.id}`}><b>{p.security.name}</b>
        {w ? <Spark values={w.points.map(x => x[1])} tone={change(w) >= 0 ? 'pos' : 'neg'} /> : <span />}<strong>{eur(p.value!)}</strong>
        <small>{pct(Number(p.value) / Number(d.totals.value) * 100, 1)} des Depots, <span className={tone(p.unrealizedPct)}>{pctSigned(p.unrealizedPct)}</span></small></a></li> })}</ul>
      <p className="hint">Kurven: letzte 90 Tage. Prozent: Kursgewinn auf deinen Kaufwert.</p></section>)
}
