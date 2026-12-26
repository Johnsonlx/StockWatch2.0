import { useMemo, useState } from 'react'
import { eur, eurSigned, money, num, pctSigned, qty, todayIso, tone } from '../core/format'
import { period } from '../core/performance'
import type { Position } from '../core/valuation'
import { useDepot, useSeries } from '../data/hooks'
import { Fact, Gain, Loading, MarketNotice, Percent, Value } from '../ui/basics'
import { LineChart } from '../ui/charts'
import { go } from '../ui/route'
import { TransactionForm } from '../ui/TransactionForm'

const RANGES = [['1M', 31], ['6M', 183], ['Lfd. Jahr', -1], ['1J', 365], ['Gesamt', 0]] as const
type Filter = 'open' | 'win' | 'loss' | 'target' | 'closed'
const FILTERS: [Filter, string][] = [['open', 'Alle offenen'], ['win', 'Im Plus'], ['loss', 'Im Minus'], ['target', 'Ziel erreicht'], ['closed', 'Geschlossen']]
type Sort = 'value' | 'name' | 'gain' | 'gainPct' | 'day' | 'cost'
const SORTS: [Sort, string][] = [['value', 'Wert'], ['gain', 'Ergebnis in €'], ['gainPct', 'Ergebnis in %'], ['day', 'Tagesänderung'], ['cost', 'Einstand'], ['name', 'Name']]

export function Overview() {
  const d = useDepot(), { history, series } = useSeries(d)
  const [range, setRange] = useState(4), [filter, setFilter] = useState<Filter>('open'), [sort, setSort] = useState<Sort>('value'), [up, setUp] = useState(false)
  const [form, setForm] = useState(false)
  const t = d.totals
  const from = useMemo(() => { const n = RANGES[range]![1]; return n === 0 ? null : n < 0 ? `${d.today.slice(0, 4)}-01-01` : todayIso(new Date(Date.now() - n * 86_400_000)) }, [range, d.today])
  const p = useMemo(() => (series ? period(series.points, from) : null), [series, from])
  const line = useMemo(() => p?.points.map(x => ({ date: x.date, value: x.value, base: x.invested })) ?? [], [p])
  const rows = useMemo(() => {
    const open = (x: Position) => x.ledger.quantity.gt(0)
    const pick: Record<Filter, (x: Position) => boolean> = { open, win: x => open(x) && !!x.unrealized?.gt(0), loss: x => open(x) && !!x.unrealized?.lt(0), target: x => x.sellTargetHit, closed: x => !open(x) && (x.transactions.length > 0 || !x.security.watched) }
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
      <section className="lead" aria-label="Depotwert">
        <div className="lead-main"><h1>Depotwert</h1><p className="big">{t.openCount && !t.value.gt(0) ? <Value v={null} pricing={d.pricing} /> : eur(t.value)}</p>
          <p>{t.openCount > 0 && t.value.gt(0) ? <><Gain v={t.dayChange} p={t.dayPct} /> <span className="quiet">am letzten Handelstag</span></> : <span className="quiet">Keine offenen Positionen</span>}</p></div>
        <dl className="facts">
          <Fact label="Eingesetztes Kapital" hint="Einstand offener Stücke">{eur(t.cost)}</Fact>
          <Fact label="Nicht realisiert" hint="Kursgewinn offener Stücke">{t.value.gt(0) ? <Gain v={t.unrealized} p={t.unrealizedPct} /> : t.openCount ? <Value v={null} pricing={d.pricing} /> : eur(0)}</Fact>
          <Fact label="Realisiert" hint={<a href="#/auswertung">aus Verkäufen</a>}><Gain v={t.realized} /></Fact>
          <Fact label="Dividenden" hint="vor Steuern">{eur(t.dividends)}</Fact>
          <Fact label="Gesamtergebnis" hint={complete ? 'Summe der drei Werte' : 'ohne Positionen ohne Kurs'}><Gain v={t.unrealized.add(t.realized).add(t.dividends)} /></Fact>
        </dl>
      </section>
      <MarketNotice d={d} />
      <section aria-labelledby="verlauf">
        <div className="bar-head"><h2 id="verlauf">Verlauf</h2><div className="segments small" role="group" aria-label="Zeitraum">{RANGES.map(([l], i) => <button key={l} aria-pressed={i === range} onClick={() => setRange(i)}>{l}</button>)}</div></div>
        {p && line.length > 1 ? <>
          <p className="summary">Im Zeitraum <b className={tone(p.gain)}>{eurSigned(p.gain)}</b>, zeitgewichtete Rendite <b className={tone(p.ttwror)}>{pctSigned(p.ttwror)}</b></p>
          <LineChart points={line} format={v => eur(v)} label={`Depotwert im Verlauf, zuletzt ${eur(line.at(-1)!.value)} bei ${eur(line.at(-1)!.base)} eingesetztem Kapital`} valueName="Depotwert" baseName="Eingesetztes Kapital" />
          {series!.missing.length > 0 && <p className="hint">Tage ohne Kurs sind ausgelassen, betroffen: {series!.missing.join(', ')}.</p>}
        </> : <p className="placeholder">{history.isFetching || d.pricing ? 'Kurshistorie wird geladen …' : history.error || series?.missing.length ? <>Der Verlauf lässt sich gerade nicht berechnen, weil die Kurshistorie fehlt. <button className="link" onClick={() => history.refetch()}>Erneut laden</button></> : 'Der Verlauf erscheint ab dem zweiten Handelstag.'}</p>}
      </section>
      <section aria-labelledby="positionen">
        <div className="bar-head"><h2 id="positionen">Positionen</h2>
          <div className="filters"><select aria-label="Filter" value={filter} onChange={e => setFilter(e.target.value as Filter)}>{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <select className="only-small" aria-label="Sortierung" value={sort} onChange={e => { setSort(e.target.value as Sort); setUp(false) }}>{SORTS.map(([k, l]) => <option key={k} value={k}>Nach {l}</option>)}</select></div></div>
        {rows.length === 0 ? <p className="placeholder">Keine Position passt zu diesem Filter.</p> :
          <table className="positions"><thead><tr>{col('name', 'Aktie', '')}<th className="r">Stück</th><th className="r">Kurs</th>{col('day', 'Tag')}{col('cost', 'Einstand')}{col('value', 'Wert')}{col('gain', filter === 'closed' ? 'Realisiert' : 'Ergebnis')}</tr></thead>
            <tbody>{rows.map(x => <tr key={x.security.id} onClick={() => go(`aktie/${x.security.id}`)}>
              <td className="c-name"><a href={`#/aktie/${x.security.id}`} onClick={e => e.stopPropagation()}>{x.security.name}</a><small>{x.security.symbol}{x.sellTargetHit && <em className="tag">Verkaufsziel erreicht</em>}{x.quote?.stale && <em className="tag warn">Kurs veraltet</em>}</small></td>
              <td className="r c-qty">{qty(x.ledger.quantity)}<span className="only-small"> Stück</span></td>
              <td className="r c-price">{x.quote ? money(x.quote.price, x.quote.currency) : <Value v={null} pricing={d.pricing} />}</td>
              <td className="r c-day"><Percent v={x.dayPct} /></td>
              <td className="r c-cost">{eur(x.ledger.cost)}</td>
              <td className="r c-value"><b><Value v={x.value} pricing={d.pricing} /></b></td>
              <td className="r c-gain">{filter === 'closed' ? <Gain v={x.ledger.realized} /> : <Gain v={x.unrealized} p={x.unrealizedPct} />}</td>
            </tr>)}</tbody></table>}
        {rows.length > 1 && filter !== 'closed' && t.value.gt(0) && <Allocation rows={rows} total={Number(t.value)} />}
      </section>
    </>)
}
function Allocation({ rows, total }: { rows: Position[]; total: number }) {
  const top = rows.filter(r => r.value).sort((a, b) => b.value!.cmp(a.value!))[0]
  if (!top) return null
  const share = (Number(top.value) / total) * 100
  return share >= 25 ? <p className="hint">Größte Position: {top.security.name} mit {num(share, 0)} % des Depotwerts.</p> : null
}
