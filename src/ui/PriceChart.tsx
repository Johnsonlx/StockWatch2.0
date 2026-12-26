import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { day, money, pctSigned } from '../core/format'
import { change, RANGES, windowOf, type Range, type Window } from '../core/ranges'
import type { History, Intraday, Quote, Series } from '../core/types'
import { useStore } from '../data/hooks'
import { LineChart, Spark, type Mark } from './charts'

const START = '1970-01-15' // älter gibt es bei der Kursquelle praktisch nichts

interface Props { symbol: string; name: string; today: string; quote: Quote | null | undefined; marks: Mark[]; cost: number | null }

export function PriceChart({ symbol, name, today, quote, marks, cost }: Props) {
  const store = useStore(), [range, setRange] = useState<Range>('1J')
  const h = useQuery({ queryKey: ['history1', symbol, START], queryFn: () => store.history([symbol], START), staleTime: 3_600_000 })
  const d1 = useQuery({ queryKey: ['intraday', symbol, '1d'], queryFn: () => store.intraday(symbol, '1d'), staleTime: 60_000, refetchInterval: 120_000, retry: false })
  const d5 = useQuery({ queryKey: ['intraday', symbol, '5d'], queryFn: () => store.intraday(symbol, '5d'), staleTime: 300_000, retry: false })
  const hist: History | undefined = h.data?.history[symbol]

  // Alles auf den heutigen Split-Stand umrechnen, sonst springt die Linie am Split-Tag.
  const closes = useMemo<Series>(() => {
    const out: Series = (hist?.closes ?? []).map(([date, v]) => [date, v / hist!.splits.filter(s => s[0] > date).reduce((f, s) => f * s[1], 1)])
    // aktuellen Kurs anhängen, damit die Prozentzahl bis jetzt reicht
    const now = quote?.asOf.slice(0, 10)
    if (quote && now && out.length && quote.currency === hist!.currency) {
      if (out.at(-1)![0] < now) out.push([now, quote.price])
      else if (out.at(-1)![0] === now) out[out.length - 1] = [now, quote.price]
    }
    return out
  }, [hist, quote])

  const windows = useMemo(() => {
    const intra = (x: Intraday | null | undefined): Window | null => (x && x.points.length > 1 ? { points: x.points, base: x.previous ?? x.points[0]![1] } : null)
    // 1T mit demselben Vortagesschluss rechnen wie die Tagesänderung oben auf der Seite
    const day1 = intra(d1.data)
    if (day1 && quote?.previousClose && quote.currency === d1.data!.currency && d1.data!.points.at(-1)![0].slice(0, 10) === quote.asOf.slice(0, 10)) day1.base = quote.previousClose
    return Object.fromEntries(RANGES.map(r => [r, r === '1T' ? day1 : r === '1W' ? intra(d5.data) : windowOf(closes, r, today)])) as Record<Range, Window | null>
  }, [closes, d1.data, d5.data, today, quote])

  const w = windows[range]
  const short = range === '1T' || range === '1W'
  const currency = short ? (range === '1T' ? d1 : d5).data?.currency : hist?.currency
  const points = useMemo(() => (w?.points ?? []).map(([date, value]) => ({ date, value })), [w])
  const values = points.map(p => p.value)
  const lo = Math.min(...values), hi = Math.max(...values)
  // Einstand nur zeichnen, wenn er die Kurslinie nicht flach drückt
  const level = cost != null && currency === 'EUR' && cost >= lo - (hi - lo) && cost <= hi + (hi - lo) ? { value: cost, name: 'Einstand je Stück' } : null
  const loading = short ? (range === '1T' ? d1 : d5).isFetching : h.isFetching
  const retry = () => { void (short ? (range === '1T' ? d1 : d5) : h).refetch() }
  const stale = short && (range === '1T' ? d1 : d5).data?.stale

  return (
    <>
      {w && currency && points.length > 1 ? <>
        <p className="summary">{range === 'Max' ? `Seit ${day(points[0]!.date)}` : range === '1T' ? 'Am letzten Handelstag' : `Zeitraum ${range}`}: <b className={change(w) > 0 ? 'pos' : change(w) < 0 ? 'neg' : ''}>{pctSigned(change(w))}</b><span className="quiet">, Tief {money(lo, currency)}, Hoch {money(hi, currency)}</span>{stale && <em className="tag warn">Kurse veraltet</em>}</p>
        <LineChart points={points} marks={short ? [] : marks} intraday={short} format={v => money(v, currency)} label={`Kursverlauf ${name}, Zeitraum ${range}, ${pctSigned(change(w))}`} valueName={`${short ? 'Kurs' : 'Schlusskurs'} in ${currency}`} level={level} height={260} />
      </> : <p className="placeholder">{loading ? 'Kurshistorie wird geladen …' : !short && closes.length > 1 ? `Für ${range} reicht die Kurshistorie nicht weit genug zurück.` : <>Für diesen Zeitraum sind keine Kurse verfügbar.{short && (d1.error || d5.error) ? ' Falls das so bleibt, muss die Funktion „market“ in Supabase aktualisiert werden.' : ''} <button className="link" onClick={retry}>Erneut laden</button></>}</p>}
      <div className="ranges" role="group" aria-label="Zeitraum">{RANGES.map(r => { const x = windows[r], c = x ? change(x) : null; return (
        <button key={r} aria-pressed={r === range} onClick={() => setRange(r)}>
          <Spark values={x?.points.map(p => p[1])} tone={c == null || c >= 0 ? 'pos' : 'neg'} />
          <span className={`r-pct ${c == null ? 'quiet' : c > 0 ? 'pos' : c < 0 ? 'neg' : ''}`}>{c == null ? '–' : pctSigned(c)}</span>
          <span className="r-name">{r}</span></button>) })}</div>
      <p className="hint">Kursveränderung in der Handelswährung, ohne Dividenden.</p>
    </>)
}
