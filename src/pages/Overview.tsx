import { useMemo, useState } from 'react'
import { eur, eurSigned, money, pctSigned, qty, todayIso, tone } from '../core/format'
import { period } from '../core/performance'
import { adjusted, change, lastDays } from '../core/ranges'
import type { Position } from '../core/valuation'
import { useDepot, useSeries } from '../data/hooks'
import { Fact, Gain, Loading, MarketNotice, Percent, Value } from '../ui/basics'
import { Allocation } from '../ui/Allocation'
import { LineChart, Spark } from '../ui/charts'
import { Compare } from '../ui/Compare'
import { Movers } from '../ui/Movers'
import { go } from '../ui/route'
import { ratioText, SplitNotice, useMissingSplits } from '../ui/Splits'
import { TransactionForm } from '../ui/TransactionForm'

const RANGES = [['1M', 31], ['3M', 92], ['6M', 183], ['Lfd. Jahr', -1], ['1J', 365], ['Gesamt', 0]] as const
type Filter = 'open' | 'win' | 'loss' | 'target' | 'closed'
const FILTERS: [Filter, string][] = [['open', 'Alle offenen'], ['win', 'Im Plus'], ['loss', 'Im Minus'], ['target', 'Ziel erreicht'], ['closed', 'Geschlossen']]
type Sort = 'value' | 'name' | 'gain' | 'gainPct' | 'day' | 'cost'
const SORTS: [Sort, string][] = [['value', 'Wert'], ['gain', 'Ergebnis in €'], ['gainPct', 'Ergebnis in %'], ['day', 'Tagesänderung'], ['cost', 'Einstand'], ['name', 'Name']]

export function Overview() {
  const d = useDepot(), { history, series } = useSeries(d)
  const [range, setRange] = useState(5), [filter, setFilter] = useState<Filter>('open'), [sort, setSort] = useState<Sort>('value'), [up, setUp] = useState(false)
  const [form, setForm] = useState(false), [versus, setVersus] = useState(false), [more, setMore] = useState(readMore)
  const t = d.totals, splits = useMissingSplits(d, history.data?.history)
  const from = useMemo(() => { const n = RANGES[range]![1]; return n === 0 ? null : n < 0 ? `${d.today.slice(0, 4)}-01-01` : todayIso(new Date(Date.now() - n * 86_400_000)) }, [range, d.today])
  const p = useMemo(() => (series ? period(series.points, from) : null), [series, from])
  const whole = useMemo(() => (series ? period(series.points, null) : null), [series])
  const sparks = useMemo(() => new Map(d.positions.map(x => [x.security.id, lastDays(adjusted(history.data?.history[x.security.symbol], x.quote?.stale ? null : x.quote), 30, d.today)])), [d.positions, history.data, d.today])
  const line = useMemo(() => p?.points.map(x => ({ date: x.date, value: x.value, base: x.invested })) ?? [], [p])
  const rows = useMemo(() => {
    const open = (x: Position) => x.ledger.quantity.gt(0)
    const pick: Record<Filter, (x: Position) => boolean> = { open, win: x => open(x) && !!x.unrealized?.gt(0), loss: x => open(x) && !!x.unrealized?.lt(0), target: x => x.sellTargetHit, closed: x => !open(x) && x.transactions.length > 0 }
    const val = (x: Position): number | null => {
      const v = { value: x.value, gain: filter === 'closed' ? x.ledger.realized : x.unrealized, gainPct: x.unrealizedPct, day: x.dayPct, cost: x.ledger.cost, name: null }[sort]
      return v == null ? null : Number(v)
    }
    return d.positions.filter(pick[filter]).sort((a, b) => {
      const byName = a.security.name.localeCompare(b.security.name, 'de')
      if (sort === 'name') return up ? -byName : byName
      const x = val(a), y = val(b)
      if (x == null || y == null) return x === y ? byName : x == null ? 1 : -1 // ohne Kurs immer ans Ende
      return (up ? x - y : y - x) || byName
    })
  }, [d.positions, filter, sort, up])

  if (!d.depot.data) return <Loading d={d} />
  if (!d.transactions.length) return <>
    <div className="empty"><h1>Noch keine Buchungen</h1><p>Erfasse deinen ersten Kauf. Depotwert, Ergebnis und Verlauf entstehen daraus automatisch.</p><button className="primary" onClick={() => setForm(true)}>Ersten Kauf erfassen</button><p>Du hast schon Daten in der alten StockWatch-Version? <a href="#/einstellungen">Altdaten übernehmen</a></p></div>
    {form && <TransactionForm onClose={() => setForm(false)} />}</>
  const col = (k: Sort, label: string, cls = 'r') => <th className={cls} aria-sort={sort === k ? (up !== (k === 'name') ? 'ascending' : 'descending') : undefined}><button onClick={() => { if (sort === k) setUp(!up); else { setSort(k); setUp(false) } }}>{label}</button></th>
  const complete = !d.pricing && t.missing.length === 0
  return (
    <>
      <section className="lead top-lead" aria-label="Depotwert">
        <div className="lead-main"><h1>Depotwert</h1><p className="big">{t.openCount && !t.value.gt(0) ? <Value v={null} pricing={d.pricing} /> : eur(t.value)}</p></div>
        <dl className="headline">
          <Fact label="Tagesveränderung" hint={t.openCount ? 'am letzten Handelstag' : 'keine offenen Positionen'}>{t.openCount > 0 && t.value.gt(0) ? <Gain v={t.dayChange} p={t.dayPct} /> : t.openCount ? <Value v={null} pricing={d.pricing} /> : eur(0)}</Fact>
          <Fact label="Gesamtergebnis" hint={<>{splits.size > 0 ? 'vorläufig, ein Aktiensplit fehlt' : complete ? 'Kursgewinne, Verkäufe und Dividenden' : 'ohne Positionen ohne Kurs'}{!splits.size && whole && whole.points.length > 1 && !series!.missing.length && <>, Rendite <span className={tone(whole.ttwror)}>{pctSigned(whole.ttwror)}</span> zeitgewichtet</>}</>}>{splits.size > 0 ? <span className="doubt">{eurSigned(t.unrealized.add(t.realized).add(t.dividends))}</span> : <Gain v={t.unrealized.add(t.realized).add(t.dividends)} />}</Fact>
        </dl>
        <details className="more" open={more} onToggle={e => { setMore(e.currentTarget.open); saveMore(e.currentTarget.open) }}><summary>Weitere Kennzahlen</summary><dl className="facts">
          <Fact label="Eingesetztes Kapital" hint="Einstand offener Stücke">{eur(t.cost)}</Fact>
          <Fact label="Nicht realisiert" hint="Kursgewinn offener Stücke">{t.value.gt(0) ? <Gain v={t.unrealized} p={t.unrealizedPct} /> : t.openCount ? <Value v={null} pricing={d.pricing} /> : eur(0)}</Fact>
          <Fact label="Realisiert" hint={<a href="#/auswertung">aus Verkäufen</a>}><Gain v={t.realized} /></Fact>
          <Fact label="Dividenden" hint={<a href="#/auswertung/dividenden">vor Steuern</a>}>{eur(t.dividends)}</Fact>
        </dl></details>
      </section>
      <MarketNotice d={d} />
      <SplitNotice missing={[...splits.values()].flat()} />
      <Movers d={d} />
      <section aria-labelledby="verlauf">
        <div className="bar-head"><h2 id="verlauf">Verlauf</h2><div className="filters"><div className="segments small" role="group" aria-label="Darstellung">{[['Wert', false], ['Marktvergleich', true]].map(([l, v]) => <button key={String(l)} aria-pressed={versus === v} onClick={() => setVersus(v as boolean)}>{l}</button>)}</div><div className="segments small" role="group" aria-label="Zeitraum">{RANGES.map(([l], i) => <button key={l} aria-pressed={i === range} onClick={() => setRange(i)}>{l}</button>)}</div></div></div>
        {versus && series && p && line.length > 1 ? <Compare d={d} series={series} from={from} /> : p && line.length > 1 ? <>
          <p className="summary">Im Zeitraum <b className={tone(p.gain)}>{eurSigned(p.gain)}</b>, zeitgewichtete Rendite <b className={tone(p.ttwror)}>{pctSigned(p.ttwror)}</b></p>
          <LineChart sensitive points={line} format={v => eur(v)} label={`Depotwert im Verlauf, zuletzt ${eur(line.at(-1)!.value)} bei ${eur(line.at(-1)!.base)} eingesetztem Kapital`} valueName="Depotwert" baseName="Eingesetztes Kapital" />
          {series!.missing.length > 0 && <p className="hint">Tage ohne Kurs sind ausgelassen, betroffen: {series!.missing.join(', ')}.</p>}
        </> : <p className="placeholder">{history.isFetching || d.pricing ? 'Kurshistorie wird geladen …' : history.error || series?.missing.length ? <>Der Verlauf lässt sich gerade nicht berechnen, weil die Kurshistorie fehlt. <button className="link" onClick={() => history.refetch()}>Erneut laden</button></> : 'Der Verlauf erscheint ab dem zweiten Handelstag.'}</p>}
      </section>
      <section aria-labelledby="positionen">
        <div className="bar-head"><h2 id="positionen">Positionen</h2>
          <div className="filters"><select aria-label="Filter" value={filter} onChange={e => setFilter(e.target.value as Filter)}>{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <select className="only-small" aria-label="Sortierung" value={sort} onChange={e => { setSort(e.target.value as Sort); setUp(false) }}>{SORTS.map(([k, l]) => <option key={k} value={k}>Nach {l}</option>)}</select></div></div>
        {rows.length === 0 ? <p className="placeholder">Keine Position passt zu diesem Filter.</p> :
          <div className="scroll"><table className="positions"><thead><tr>{col('name', 'Aktie', '')}<th className="r">Stück</th><th className="r">Kurs</th>{col('day', 'Tag')}{filter !== 'closed' && <th className="r">30 Tage</th>}{col('cost', 'Einstand', 'r c-cost')}{col('value', 'Wert')}{col('gain', filter === 'closed' ? 'Realisiert' : 'Ergebnis')}</tr></thead>
            <tbody>{rows.map(x => <tr key={x.security.id} className={splits.has(x.security.id) ? 'attention' : undefined} onClick={() => go(`aktie/${x.security.id}`)}>
              <td className="c-name"><a href={`#/aktie/${x.security.id}`} onClick={e => e.stopPropagation()}>{x.security.name}</a><small>{x.security.symbol}{x.sellTargetHit && <em className="tag">Verkaufsziel erreicht</em>}{splits.has(x.security.id) && <em className="tag warn">Split {splits.get(x.security.id)!.map(s => ratioText(s.ratio)).join(', ')} fehlt</em>}{x.quote?.stale && <em className="tag warn">Kurs veraltet</em>}</small></td>
              <td className="r c-qty">{qty(x.ledger.quantity)}<span className="only-small"> Stück</span></td>
              <td className="r c-price">{x.quote ? money(x.quote.price, x.quote.currency) : <Value v={null} pricing={d.pricing} />}</td>
              <td className="r c-day"><Percent v={x.dayPct} /></td>
              {filter !== 'closed' && <td className="c-spark"><Trend w={sparks.get(x.security.id) ?? null} /></td>}
              <td className="r c-cost">{eur(x.ledger.cost)}</td>
              <td className="r c-value"><b><Value v={x.value} pricing={d.pricing} /></b></td>
              <td className="r c-gain">{filter === 'closed' ? <Gain v={x.ledger.realized} /> : splits.has(x.security.id) ? <span className="doubt" title="Stimmt erst, wenn der Aktiensplit gebucht ist">{eurSigned(x.unrealized)}<small> vorläufig</small></span> : <Gain v={x.unrealized} p={x.unrealizedPct} />}</td>
            </tr>)}</tbody></table></div>}
      </section>
      {t.openCount > 0 && <Allocation d={d} />}
    </>)
}
const MORE = 'stockwatch.kennzahlen'
const readMore = () => { try { return localStorage.getItem(MORE) === '1' } catch { return false } }
const saveMore = (v: boolean) => { try { localStorage.setItem(MORE, v ? '1' : '0') } catch { /* nur Komfort */ } }
/** Nutzt die ohnehin geladene Kurshistorie, es entsteht kein zusätzlicher Abruf. */
function Trend({ w }: { w: ReturnType<typeof lastDays> }) {
  if (!w) return <span className="quiet">–</span>
  const c = change(w)
  return <span className="trend"><Spark values={w.points.map(p => p[1])} tone={c >= 0 ? 'pos' : 'neg'} /><small className={tone(c)}>{pctSigned(c)}</small></span>
}
