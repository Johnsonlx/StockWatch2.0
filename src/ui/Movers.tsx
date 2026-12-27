import { useMemo } from 'react'
import { eur, eurSigned, money, pct, pctSigned, tone } from '../core/format'
import { moves, type Move } from '../core/portfolio'
import type { DepotState } from '../data/hooks'
import { Icon, type IconName } from './basics'

export function Movers({ d }: { d: DepotState }) {
  const m = useMemo(() => moves(d.positions), [d.positions])
  if (d.pricing || !d.totals.openCount) return null
  const day = m.date === d.today ? 'heute' : m.date ? `am ${m.date.slice(8)}.${m.date.slice(5, 7)}.` : ''
  const list = (title: string, icon: IconName, rows: Move[], none: string) => <div><h3><Icon name={icon} />{title}</h3>{rows.length === 0 ? <p className="quiet">{none}</p> : <ul className="moves">{rows.map(({ position: p, pct, change }) => <li key={p.security.id}>
    <a href={`#/aktie/${p.security.id}`}>{p.security.name}</a><b className={tone(pct)}>{pctSigned(pct)}</b>
    <small className="quiet">{p.security.symbol}, {money(p.quote!.price, p.quote!.currency)}</small><small className={tone(pct)}>{eurSigned(change)}</small></li>)}</ul>}</div>
  return (
    <section aria-labelledby="bewegung"><h2 id="bewegung">Tagesbewegungen {day}</h2>
      {m.date ? <div className="two">{list('Stärkste Gewinner', 'up', m.winners, 'Keine Aktie im Plus.')}{list('Stärkste Verlierer', 'down', m.losers, 'Keine Aktie im Minus.')}</div> : <p className="placeholder">Gerade liegen keine aktuellen Kurse vor.</p>}
      {m.date && m.excluded.length > 0 && <p className="hint">Nicht berücksichtigt: {m.excluded.map(x => `${x.symbol} (${x.why})`).join(', ')}.</p>}
    </section>)
}
/** Die fünf größten Positionen; die vollständige Liste steht im Portfolio. */
export function Largest({ d }: { d: DepotState }) {
  const top = d.positions.filter(p => p.ledger.quantity.gt(0) && p.value).sort((a, b) => Number(b.value) - Number(a.value)).slice(0, 5)
  if (d.pricing || !top.length) return null
  return (
    <section aria-labelledby="groesste"><div className="bar-head"><h2 id="groesste">Größte Positionen</h2><a href="#/portfolio">Alle anzeigen</a></div>
      <ul className="moves">{top.map(p => <li key={p.security.id}><a href={`#/aktie/${p.security.id}`}>{p.security.name}</a><b>{eur(p.value!)}</b>
        <small className="quiet">{pct(Number(p.value) / Number(d.totals.value) * 100, 1)} des Depotwerts</small><small className={tone(p.unrealizedPct)}>{pctSigned(p.unrealizedPct)}</small></li>)}</ul></section>)
}
