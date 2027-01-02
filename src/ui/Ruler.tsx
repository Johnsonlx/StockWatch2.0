import { useMemo } from 'react'
import { direction } from '../core/alerts'
import { day, money } from '../core/format'
import { adjusted, placeIn, yearSpan } from '../core/ranges'
import type { AlertKind, History, Quote } from '../core/types'

/** Lineal vom Jahrestief zum Jahreshoch mit dem aktuellen Kurs und aktiven Alarmen. Ohne Historie erscheint nichts. */
export function Ruler({ symbol, name, history, quote, today, alerts }: { symbol: string; name: string; history: History | undefined; quote: Quote | null; today: string; alerts: { kind: AlertKind; limit: number }[] }) {
  const r = useMemo(() => yearSpan(adjusted(history, quote?.stale ? null : quote), today), [history, quote, today])
  if (!r || !history) return <div className="ruler" />
  const cur = history.currency, fits = !quote || quote.currency === cur, low = r.since ? `Tief seit ${day(r.since)}` : 'Jahrestief', high = r.since ? 'Hoch' : 'Jahreshoch'
  return <div className="ruler" role="img" data-symbol={symbol} aria-label={`${name}: Kurs ${money(r.now, cur)}, ${low} ${money(r.low, cur)}, ${high} ${money(r.high, cur)}`}>
    <div>{fits && alerts.filter(a => a.limit >= r.low && a.limit <= r.high).map((a, i) => <i key={i} className={direction(a.kind)} style={{ left: `${placeIn(a.limit, r.low, r.high)}%` }} title={`Alarm bei ${money(a.limit, cur)}`} />)}<b style={{ left: `${r.at}%` }} /></div>
    <small><span>{low} {money(r.low, cur)}</span><span>{high} {money(r.high, cur)}</span></small></div>
}
