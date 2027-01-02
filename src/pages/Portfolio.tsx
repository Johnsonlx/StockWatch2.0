import { Scroll } from '../ui/Scroll'
import { useMemo, useState } from 'react'
import { eur, eurSigned, money, pctSigned, qty, tone } from '../core/format'
import { adjusted, change, lastDays } from '../core/ranges'
import type { Position } from '../core/valuation'
import { useSeries } from '../data/hooks'
import { Allocation } from '../ui/Allocation'
import { Fact, Gain, Icon, Loading, MarketNotice, Percent, Value } from '../ui/basics'
import { EmptyDepot, useDepotView } from '../ui/depotView'
import { Targets } from '../ui/Targets'
import { Spark } from '../ui/charts'
import { go } from '../ui/route'
import { ratioText, SplitNotice, useMissingSplits } from '../ui/Splits'
import { TransactionForm } from '../ui/TransactionForm'

type Filter = 'open' | 'win' | 'loss' | 'target' | 'closed'
const FILTERS: [Filter, string][] = [['open', 'Alle offenen'], ['win', 'Im Plus'], ['loss', 'Im Minus'], ['target', 'Ziel erreicht'], ['closed', 'Geschlossen']]
type Sort = 'value' | 'name' | 'gain' | 'gainPct' | 'day' | 'cost'
const SORTS: [Sort, string][] = [['value', 'Wert'], ['gain', 'Ergebnis in €'], ['gainPct', 'Ergebnis in %'], ['day', 'Tagesänderung'], ['cost', 'Kaufwert'], ['name', 'Name']]

/** Alle Positionen mit Filter und Sortierung, darunter die Aufteilung. */
export function Portfolio() {
  const d = useDepotView(), { history } = useSeries(d)
  const [filter, setFilter] = useState<Filter>('open'), [sort, setSort] = useState<Sort>('value'), [up, setUp] = useState(false)
  const splits = useMissingSplits(d, history.data?.history)
  const sparks = useMemo(() => new Map(d.positions.map(x => [x.security.id, lastDays(adjusted(history.data?.history[x.security.symbol], x.quote?.stale ? null : x.quote), 30, d.today)])), [d.positions, history.data, d.today])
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
  if (!d.transactions.length) return d.every.length || d.depotId ? <EmptyDepot /> : <NoBookings />
  const col = (k: Sort, label: string, cls = 'r') => <th className={cls} aria-sort={sort === k ? (up !== (k === 'name') ? 'ascending' : 'descending') : undefined}><button onClick={() => { if (sort === k) setUp(!up); else { setSort(k); setUp(false) } }}>{label}</button></th>
  return (
    <>
      <h1>Portfolio</h1>
      <MarketNotice d={d} />
      <SplitNotice missing={[...splits.values()].flat()} />
      {d.totals.openCount > 0 && <section aria-label="Kennzahlen"><dl className="facts strip">
        <Fact label="Wert der Aktien">{d.totals.value.gt(0) ? eur(d.totals.value) : <Value v={null} pricing={d.pricing} />}</Fact><Fact label="Kaufwert">{eur(d.totals.cost)}</Fact>
        <Fact label="Kursgewinn">{splits.size ? <span className="doubt">{eurSigned(d.totals.unrealized)}<small> vorläufig</small></span> : d.totals.value.gt(0) ? <Gain v={d.totals.unrealized} p={d.totals.unrealizedPct} /> : <Value v={null} pricing={d.pricing} />}</Fact>
        <Fact label="Letzter Handelstag">{d.totals.value.gt(0) ? <Gain v={d.totals.dayChange} p={d.totals.dayPct} /> : <Value v={null} pricing={d.pricing} />}</Fact></dl></section>}
      <section aria-labelledby="positionen">
        <div className="bar-head"><h2 id="positionen">Positionen</h2>
          <div className="filters"><select aria-label="Filter" value={filter} onChange={e => setFilter(e.target.value as Filter)}>{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <select className="only-small" aria-label="Sortierung" value={sort} onChange={e => { setSort(e.target.value as Sort); setUp(false) }}>{SORTS.map(([k, l]) => <option key={k} value={k}>Nach {l}</option>)}</select></div></div>
        {rows.length === 0 ? <p className="placeholder">Keine Position passt zu diesem Filter.</p> :
          <Scroll label="Positionen"><table className="positions"><thead><tr>{col('name', 'Aktie', '')}<th className="r">Stück</th><th className="r">Kurs</th>{col('day', 'Tag')}{filter !== 'closed' && <th className="r c-spark">30 Tage</th>}{col('cost', 'Kaufwert', 'r c-cost')}{col('value', 'Wert')}{col('gain', filter === 'closed' ? 'Realisiert' : 'Ergebnis')}</tr></thead>
            <tbody>{rows.map(x => <tr key={x.security.id} className={splits.has(x.security.id) ? 'attention' : undefined} onClick={() => go(`aktie/${x.security.id}`)}>
              <td className="c-name"><a href={`#/aktie/${x.security.id}`} onClick={e => e.stopPropagation()}>{x.security.name}</a><small>{x.security.symbol}{x.sellTargetHit && <em className="tag">Verkaufsziel erreicht</em>}{splits.has(x.security.id) && <em className="tag warn">Split {splits.get(x.security.id)!.map(s => ratioText(s.ratio)).join(', ')} fehlt</em>}{x.quote?.stale && <em className="tag warn">Kurs veraltet</em>}</small></td>
              <td className="r c-qty">{qty(x.ledger.quantity)}<span className="only-small"> Stück</span></td>
              <td className="r c-price">{x.quote ? money(x.quote.price, x.quote.currency) : <Value v={null} pricing={d.pricing} />}</td>
              <td className="r c-day"><Percent v={x.dayPct} /></td>
              {filter !== 'closed' && <td className="c-spark"><Trend w={sparks.get(x.security.id) ?? null} /></td>}
              <td className="r c-cost">{eur(x.ledger.cost)}</td>
              <td className="r c-value"><b><Value v={x.value} pricing={d.pricing} /></b></td>
              <td className="r c-gain">{filter === 'closed' ? <Gain v={x.ledger.realized} /> : splits.has(x.security.id) ? <span className="doubt" title="Stimmt erst, wenn der Aktiensplit gebucht ist">{eurSigned(x.unrealized)}<small> vorläufig</small></span> : <Gain v={x.unrealized} p={x.unrealizedPct} />}</td>
            </tr>)}</tbody></table></Scroll>}
        {d.cash.on && <p className="summary">Verrechnungskonto: <b className={d.cash.balance.lt(0) ? 'neg' : undefined}>{eur(d.cash.balance)}</b> <a href="#/depots">Bewegungen ansehen</a></p>}
      </section>
      {d.totals.openCount > 0 && <Allocation d={d} />}
      <Targets />
    </>)
}
/** Leerer Zustand für Dashboard und Portfolio */
export function NoBookings() {
  const [form, setForm] = useState(false)
  return <><div className="empty"><span className="empty-mark"><Icon name="line" /></span><h1>Noch keine Buchungen</h1><p>Erfasse deinen ersten Kauf. Depotwert, Ergebnis und Verlauf entstehen daraus automatisch.</p><button className="primary" onClick={() => setForm(true)}>Ersten Kauf erfassen</button><p>Du hast schon eine CSV-Datei deines Brokers? <a href="#/import">CSV importieren</a></p></div>
    {form && <TransactionForm onClose={() => setForm(false)} />}</>
}
/** Nutzt die ohnehin geladene Kurshistorie, es entsteht kein zusätzlicher Abruf. */
function Trend({ w }: { w: ReturnType<typeof lastDays> }) {
  if (!w) return <span className="quiet">–</span>
  const c = change(w)
  return <span className="trend"><Spark values={w.points.map(p => p[1])} tone={c >= 0 ? 'pos' : 'neg'} /><small className={tone(c)}>{pctSigned(c)}</small></span>
}
