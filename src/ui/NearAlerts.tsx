import { direction, nearest } from '../core/alerts'
import { money, pctSigned } from '../core/format'
import { useExtras, type DepotState } from '../data/hooks'
import { chartPath } from '../pages/Charts'

/** Aktive Kursalarme, die ihrem Ziel am nächsten sind. */
export function NearAlerts({ d }: { d: DepotState }) {
  const x = useExtras()
  if (!x.data) return null
  const by = new Map(d.positions.map(p => [p.security.id, p])), all = nearest(x.data.alerts, id => by.get(id))
  return <section aria-labelledby="nah"><div className="bar-head"><h2 id="nah">Alarme kurz vor dem Ziel</h2><a href="#/watchlist/alarme">Alle Alarme</a></div>
    {all.length === 0 ? <p className="placeholder">{x.data.alerts.length ? 'Gerade ist kein Alarm aktiv oder es fehlt ein aktueller Kurs.' : 'Noch kein Alarm. Klicke unter Charts auf einen Kurs, um einen zu setzen.'}</p>
      : <ul className="near">{all.slice(0, 4).map(({ alert: a, limit, gap }) => { const s = by.get(a.security_id)!.security, dir = direction(a.kind); return <li key={a.id}><div><a href={`#/${chartPath(s.symbol)}`}>{s.name}</a><small>{dir === 'down' ? 'fällt auf' : 'steigt auf'} {money(limit, s.currency)}</small></div><b>{pctSigned(gap)}</b><i className={dir} style={{ '--w': `${Math.max(4, 100 - Math.abs(gap) * 5)}%` } as React.CSSProperties} aria-hidden="true" /></li> })}</ul>}
  </section>
}
