import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { clampView, panView, zoomView, type View } from '../core/alerts'
import { day, money, pctSigned } from '../core/format'
import { adjusted, change, RANGES, windowOf, type Range, type Window } from '../core/ranges'
import { unitOf } from '../core/markets'
import type { Intraday, Quote } from '../core/types'
import { useStore } from '../data/hooks'
import { Icon } from './basics'
import { LineChart, Spark, type ChartLine, type Mark, type Spot } from './charts'

const START = '1970-01-15' // älter gibt es bei der Kursquelle praktisch nichts
/** Tagesschlusskurse und Splits einer Aktie, für Chart und Alarme gemeinsam */
export function useHistory(symbol: string) {
  const store = useStore(), h = useQuery({ queryKey: ['history1', symbol, START], queryFn: () => store.history([symbol], START), staleTime: 3_600_000 })
  return { ...h, hist: h.data?.history[symbol] }
}

interface Props {
  symbol: string; name: string; today: string; quote: Quote | null | undefined; marks: Mark[]; cost: number | null
  /** Grenzen in `unit`; ist die Kurshistorie in einer anderen Währung, werden sie nicht gezeichnet */ lines?: ChartLine[]; unit?: string | undefined
  /** macht den Chart anklickbar */ onPick?: ((price: number, at: Spot, id?: string) => void) | undefined; menu?: ReactNode
  /** dieser Wert bleibt immer im Bild */ focus?: number | null | undefined
  /** steht direkt unter dem Chart */ children?: ReactNode
}
export function PriceChart({ symbol, name, today, quote, marks, cost, lines = [], unit, onPick, menu, focus, children }: Props) {
  const store = useStore(), [range, setRange] = useState<Range>('1J'), [zoom, setZoom] = useState<{ key: string; view: View }>({ key: '', view: null })
  const { hist, ...h } = useHistory(symbol)
  const d1 = useQuery({ queryKey: ['intraday', symbol, '1d'], queryFn: () => store.intraday(symbol, '1d'), staleTime: 60_000, refetchInterval: 120_000, retry: false })
  const d5 = useQuery({ queryKey: ['intraday', symbol, '5d'], queryFn: () => store.intraday(symbol, '5d'), staleTime: 300_000, retry: false })

  const closes = useMemo(() => adjusted(hist, quote), [hist, quote])

  const windows = useMemo(() => {
    const intra = (x: Intraday | null | undefined): Window | null => (x && x.points.length > 1 ? { points: x.points, base: x.previous ?? x.points[0]![1] } : null)
    // 1T mit demselben Vortagesschluss rechnen wie die Tagesänderung oben auf der Seite
    const day1 = intra(d1.data)
    if (day1 && quote?.previousClose && quote.currency === d1.data!.currency && d1.data!.points.at(-1)![0].slice(0, 10) === quote.asOf.slice(0, 10)) day1.base = quote.previousClose
    return Object.fromEntries(RANGES.map(r => [r, r === '1T' ? day1 : r === '1W' ? intra(d5.data) : windowOf(closes, r, today)])) as Record<Range, Window | null>
  }, [closes, d1.data, d5.data, today, quote])

  const w = windows[range]
  const short = range === '1T' || range === '1W'
  const given = short ? (range === '1T' ? d1 : d5).data?.currency : hist?.currency, currency = given && unitOf(symbol, given)
  const all = useMemo(() => (w?.points ?? []).map(([date, value]) => ({ date, value })), [w])
  // Ein Ausschnitt gilt nur für diese Aktie und diesen Zeitraum
  const key = `${symbol}|${range}`, view = zoom.key === key ? clampView(zoom.view, all.length) : null, from = view?.from ?? 0, to = view?.to ?? all.length - 1
  const points = useMemo(() => all.slice(from, to + 1), [all, from, to])
  const change2 = (f: (v: View) => View) => setZoom(z => ({ key, view: f(z.key === key ? clampView(z.view, all.length) : null) }))
  const shown = useMemo(() => (short ? [] : marks.filter(m => !points.length || (m.date >= points[0]!.date || !view) && m.date <= points.at(-1)!.date)), [marks, points, short, view])
  const { lo, hi } = useMemo(() => points.reduce((a, p) => ({ lo: Math.min(a.lo, p.value), hi: Math.max(a.hi, p.value) }), { lo: Infinity, hi: -Infinity }), [points])
  // Kaufwert nur zeichnen, wenn er die Kurslinie nicht flach drückt
  const level = cost != null && currency === 'EUR' && cost >= lo - (hi - lo) && cost <= hi + (hi - lo) ? { value: cost, name: 'Kaufwert je Stück' } : null
  const same = !unit || given === unit, drawn = same ? lines : []
  // Nahe Alarme gehören ins Bild, weit entfernte würden die Kurve flach drücken. Etwas Luft, damit sich auch ober- und unterhalb klicken lässt.
  const reachKey = useMemo(() => {
    const span = hi - lo || hi * 0.02, near = drawn.map(l => l.value).filter(v => v >= lo - span * 0.6 && v <= hi + span * 0.6)
    return JSON.stringify([...(onPick ? [Math.max(lo - span * 0.08, lo / 2), hi + span * 0.08] : []), ...near, ...(focus && same ? [focus] : [])])
  }, [lo, hi, drawn, onPick, focus, same])
  const reach = useMemo(() => JSON.parse(reachKey) as number[], [reachKey])
  const away = drawn.filter(l => l.id && !reach.includes(l.value))
  const loading = short ? (range === '1T' ? d1 : d5).isFetching : h.isFetching
  const retry = () => { void (short ? (range === '1T' ? d1 : d5) : h).refetch() }
  const stale = short && (range === '1T' ? d1 : d5).data?.stale
  const label = (d: string) => (short ? new Date(d).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : day(d))

  // Strg und Mausrad oder zwei Finger auf dem Touchpad; ohne Strg scrollt die Seite wie gewohnt
  const box = useRef<HTMLDivElement>(null), wheel = useRef(change2); wheel.current = change2
  const has = !!w && !!currency && points.length > 1
  useEffect(() => {
    const el = box.current; if (!el) return
    const turn = (e: WheelEvent) => { const plot = (e.target as Element).closest?.('.plot'); if (!e.ctrlKey && !e.metaKey || !plot) return; e.preventDefault(); const b = plot.getBoundingClientRect(), at = Math.min(1, Math.max(0, (e.clientX - b.left) / (b.width - 60))); wheel.current(v => zoomView(v, all.length, e.deltaY < 0 ? 0.8 : 1.25, at)) }
    el.addEventListener('wheel', turn, { passive: false }); return () => el.removeEventListener('wheel', turn)
  }, [has, all.length])

  return (
    <>
      {has ? <div ref={box}>
        <p className="summary">{view ? <>{label(points[0]!.date)} bis {label(points.at(-1)!.date)}</> : range === 'Max' ? `Seit ${day(points[0]!.date)}` : range === '1T' ? 'Am letzten Handelstag' : `Zeitraum ${range}`}: {(c => <b className={c > 0 ? 'pos' : c < 0 ? 'neg' : ''}>{pctSigned(c)}</b>)(view ? (points.at(-1)!.value / points[0]!.value - 1) * 100 : change(w))}<span className="quiet">, Tief {money(lo, currency)}, Hoch {money(hi, currency)}</span>{stale && <em className="tag warn">Kurse veraltet</em>}</p>
        <LineChart points={points} marks={shown} intraday={short} format={v => money(v, currency)} label={`Kursverlauf ${name}, Zeitraum ${range}, ${pctSigned(change(w))}`} valueName={`${short ? 'Kurs' : 'Schlusskurs'} in ${currency === 'Punkte' ? 'Punkten' : currency}`} level={level} height={typeof innerWidth === 'number' && innerWidth < 700 ? 280 : 350} lines={drawn} reach={reach} past={!!view && to < all.length - 1} onPick={same ? onPick : undefined} menu={menu} />
        <div className="chart-tools" role="group" aria-label="Ausschnitt">
          <button className="icon" aria-label="Vergrößern" title="Vergrößern" disabled={points.length <= 10} onClick={() => change2(v => zoomView(v, all.length, 0.5))}><Icon name="plus" /></button>
          <button className="icon" aria-label="Verkleinern" title="Verkleinern" disabled={!view} onClick={() => change2(v => zoomView(v, all.length, 2))}><Icon name="minus" /></button>
          <button className="icon" aria-label="Früher" title="Früher" disabled={!view || from === 0} onClick={() => change2(v => panView(v, all.length, -0.5))}><Icon name="left" /></button>
          <button className="icon" aria-label="Später" title="Später" disabled={!view || to === all.length - 1} onClick={() => change2(v => panView(v, all.length, 0.5))}><Icon name="right" /></button>
          {view && <button className="link" onClick={() => change2(() => null)}>Ganzer Zeitraum</button>}
        </div>
        {away.length > 0 && <p className="hint">Außerhalb des Bildes: {away.map(l => `${l.name} ${money(l.value, currency)}`).join(', ')}</p>}
        {!same && lines.length > 0 && <p className="hint">Die Kurshistorie kommt in {given}, deine Grenzen gelten in {unit}. Deshalb sind sie hier nicht eingezeichnet.</p>}
      </div> : <p className={`placeholder${loading ? " loading" : ""}`}>{loading ? 'Kurshistorie wird geladen …' : !short && closes.length > 1 ? `Für ${range} reicht die Kurshistorie nicht weit genug zurück.` : <>Für diesen Zeitraum sind keine Kurse verfügbar.{short && (d1.error || d5.error) ? ' Falls das so bleibt, muss der Betreiber den Kursdienst „market“ aktualisieren.' : ''} <button className="link" onClick={retry}>Erneut laden</button></>}</p>}
      {children}
      <div className="ranges" role="group" aria-label="Zeitraum">{RANGES.map(r => { const x = windows[r], c = x ? change(x) : null; return (
        <button key={r} aria-pressed={r === range} onClick={() => setRange(r)}>
          <Spark values={x?.points.map(p => p[1])} tone={c == null || c >= 0 ? 'pos' : 'neg'} />
          <span className={`r-pct ${c == null ? 'quiet' : c > 0 ? 'pos' : c < 0 ? 'neg' : ''}`}>{c == null ? '–' : pctSigned(c)}</span>
          <span className="r-name">{r}</span></button>) })}</div>
      <p className="hint">Kursveränderung in der Handelswährung, ohne Dividenden.</p>
    </>)
}
