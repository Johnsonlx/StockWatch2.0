import { useEffect, useMemo, useState } from 'react'
import { eur, eurSigned, pctSigned, todayIso, tone } from '../core/format'
import { headline } from '../core/headline'
import { gainCurve, period } from '../core/performance'
import { useSeries } from '../data/hooks'
import { Changed, Fact, Gain, Loading, MarketNotice, Value } from '../ui/basics'
import { BackupReminder } from '../ui/Backups'
import { LineChart } from '../ui/charts'
import { Compare } from '../ui/Compare'
import { EmptyDepot, useDepotView } from '../ui/depotView'
import { Largest, Movers } from '../ui/Movers'
import { LatestMessages } from '../ui/Inbox'
import { LatestNews } from '../ui/News'
import { NearAlerts } from '../ui/NearAlerts'
import { usePrivate } from '../ui/privacy'
import { SplitNotice, useMissingSplits } from '../ui/Splits'
import { PlanNotice } from './Plans'
import { NoBookings } from './Portfolio'

/** Zeiträume für Verlauf und Performance */
export const PERIODS = [['1M', 31], ['3M', 92], ['6M', 183], ['Lfd. Jahr', -1], ['1J', 365], ['Gesamt', 0]] as const
/** Beginn des gewählten Zeitraums, null = seit der ersten Buchung */
export const periodStart = (range: number, today: string) => { const n = PERIODS[range]![1]; return n === 0 ? null : n < 0 ? `${today.slice(0, 4)}-01-01` : todayIso(new Date(Date.now() - n * 86_400_000)) }
const VIEWS = [['gain', 'Gewinn'], ['value', 'Depotwert'], ['compare', 'Marktvergleich']] as const
type View = (typeof VIEWS)[number][0]
let seen = false
/** Dashboard: Depotwert, Tagesveränderung, Gesamtergebnis und Verlauf; alle Positionen stehen im Portfolio. */
export function Overview() {
  const d = useDepotView(), { history, series } = useSeries(d)
  const [range, setRange] = useState(5)
  const [view, setView] = useState(readView)
  // Das ruhige Einblenden gibt es nur einmal je Sitzung, nicht bei jedem Wechsel zum Dashboard.
  const [first] = useState(() => !seen)
  useEffect(() => { seen = true }, [])
  const nameOf = (list: string[]) => list.map(s => d.securities.find(x => x.symbol === s)?.name ?? s).join(', ')
  const hidden = usePrivate(), t = d.totals, splits = useMissingSplits(d, history.data?.history)
  const from = useMemo(() => periodStart(range, d.today), [range, d.today])
  const p = useMemo(() => (series ? period(series.points, from) : null), [series, from])
  const whole = useMemo(() => (series ? period(series.points, null) : null), [series])
  const line = useMemo(() => p?.points.map(x => ({ date: x.date, value: x.value, base: x.invested })) ?? [], [p])
  const earned = useMemo(() => (p ? gainCurve(p) : []), [p])
  if (!d.depot.data) return <Loading d={d} />
  const cash = d.cash, worth = t.value.add(cash.balance), extra = cash.interest.sub(cash.fees)
  if (!d.transactions.length && !cash.on) return d.every.length || d.depotId ? <EmptyDepot /> : <NoBookings />
  const complete = !d.pricing && t.missing.length === 0, result = t.unrealized.add(t.realized).add(t.dividends).add(extra)
  const say = headline({ gain: complete && !splits.size ? Number(result) : null, pct: t.unrealizedPct == null ? null : Number(t.unrealizedPct), hidden, shares: d.positions.filter(x => x.transactions.length).map(x => ({ name: x.security.name, gain: Number(x.total ?? 0) })) })
  return (
    <div className={`dash${first ? ' first' : ''}`}>
      <MarketNotice d={d} />
      <BackupReminder />
      <PlanNotice />
      <SplitNotice missing={[...splits.values()].flat()} />
      <h1 className="say">{say}</h1>
      <div className="bento">
      <div className="hero night">
      <section aria-label="Depotwert">
        <div className="lead-main"><h2>Depotwert</h2><p className="big">{t.openCount && !t.value.gt(0) ? <Value v={null} pricing={d.pricing} /> : <Changed on={String(worth)}>{eur(worth)}</Changed>}</p>{cash.on && <p className="quiet">davon Guthaben <span className={cash.balance.lt(0) ? 'neg' : undefined}>{eur(cash.balance)}</span></p>}
          <dl><Fact label="Tagesveränderung" hint={t.openCount ? 'am letzten Handelstag' : 'keine offenen Positionen'}>{t.openCount > 0 && t.value.gt(0) ? <Changed on={String(t.dayChange)}><Gain v={t.dayChange} p={t.dayPct} /></Changed> : t.openCount ? <Value v={null} pricing={d.pricing} /> : eur(0)}</Fact></dl></div>
      </section>
      <section aria-labelledby="verlauf">
        <div className="bar-head"><h2 id="verlauf">Verlauf</h2><div className="filters"><div className="segments small" role="group" aria-label="Darstellung">{VIEWS.map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => { setView(k); saveView(k) }}>{l}</button>)}</div><div className="segments small" role="group" aria-label="Zeitraum">{PERIODS.map(([l], i) => <button key={l} aria-pressed={i === range} onClick={() => setRange(i)}>{l}</button>)}</div></div></div>
        {view === 'compare' && series && p && line.length > 1 ? <Compare d={d} series={series} from={from} /> : p && line.length > 1 ? <>
          {series!.missing.length > 0 && <p className="notice">Der Verlauf hat Lücken: Für {nameOf(series!.missing)} fehlen Kurse. Diese Tage sind ausgelassen, die Linie dazwischen ist nur verbunden.</p>}
          <p className="summary">Im Zeitraum <b className={tone(p.gain)}>{eurSigned(p.gain)}</b>, zeitgewichtete Rendite <b className={tone(p.ttwror)}>{pctSigned(p.ttwror)}</b></p>
          {view === 'gain' ? <><LineChart sensitive gain points={earned} format={v => eurSigned(v)} label={`Gewinn im Verlauf, zuletzt ${eurSigned(earned.at(-1)!.value)}`} valueName="Gewinn" />
            <p className="hint">So viel hast du {range === 5 ? 'seit der ersten Buchung' : 'im gewählten Zeitraum'} verdient: Kursgewinne, Verkäufe{cash.on ? ', Dividenden und Zinsen' : ' und Dividenden'}, abzüglich Gebühren, vor Steuern. Käufe und Einzahlungen verändern die Kurve nicht.</p></>
            : <><LineChart sensitive points={line} format={v => eur(v)} label={`Depotwert im Verlauf, zuletzt ${eur(line.at(-1)!.value)} bei ${eur(line.at(-1)!.base)} eingesetztem Kapital`} valueName="Depotwert" baseName="Eingesetztes Kapital" />
              <p className="hint">So viel war dein Depot wert. Käufe und Verkäufe siehst du als Stufen im eingesetzten Kapital.</p></>}
          {cash.on && <p className="hint">Mit Verrechnungskonto zählt das Guthaben zum Depotwert und zum eingesetzten Kapital. Für die Rendite gelten nur Ein- und Auszahlungen als Geldzufluss, Steuern mindern sie.</p>}
          {series!.negative && <p className="notice">Das Verrechnungskonto war zeitweise höher im Minus, als die Aktien wert waren. Die Rendite stimmt erst, wenn die fehlenden Einzahlungen erfasst sind.</p>}
          {series!.own.length > 0 && <p className="hint">Für {nameOf(series!.own)} liefert die Kursquelle keinen durchgehenden Verlauf. Im Diagramm zählt an diesen Tagen dein letzter eigener Kauf- oder Verkaufskurs. Der heutige Depotwert ist davon nicht betroffen.</p>}
        </> : <p className={`placeholder${history.isFetching || d.pricing ? " loading" : ""}`}>{history.isFetching || d.pricing ? 'Kurshistorie wird geladen …' : history.error || series?.missing.length ? <>Der Verlauf lässt sich gerade nicht berechnen, weil die Kurshistorie fehlt. <button className="link" onClick={() => history.refetch()}>Erneut laden</button></> : 'Der Verlauf erscheint ab dem zweiten Handelstag.'}</p>}
        {p && line.length > 1 && <p className="hint"><a href="#/auswertung/performance">Monatsrenditen und Risiko ansehen</a></p>}
      </section>
      </div>
      <div className="headline">
        <section aria-label="Gesamtergebnis"><dl>
          <Fact label="Gesamtergebnis" hint={<>{splits.size > 0 ? 'vorläufig, ein Aktiensplit fehlt' : complete ? cash.on ? 'Kursgewinne, Verkäufe, Dividenden, Zinsen' : 'Kursgewinne, Verkäufe und Dividenden' : 'ohne Positionen ohne Kurs'}{!splits.size && whole && whole.points.length > 1 && !series!.missing.length && !series!.negative && <>, Rendite <span className={tone(whole.ttwror)}>{pctSigned(whole.ttwror)}</span> zeitgewichtet</>}</>}>{splits.size > 0 ? <span className="doubt">{eurSigned(result)}</span> : <Gain v={result} />}</Fact></dl></section>
        <section aria-label="Kennzahlen"><dl className="facts">
          <Fact label="Nicht realisiert" hint="Kursgewinn offener Stücke">{t.value.gt(0) ? <Gain v={t.unrealized} p={t.unrealizedPct} /> : t.openCount ? <Value v={null} pricing={d.pricing} /> : eur(0)}</Fact>
          <Fact label="Realisiert" hint={<a href="#/auswertung">aus Verkäufen</a>}><Gain v={t.realized} /></Fact>
          <Fact label="Dividenden" hint={<a href="#/auswertung/dividenden">vor Steuern</a>}>{eur(t.dividends)}</Fact>
          <Fact label="Eingesetztes Kapital" hint="Kaufwert offener Stücke">{eur(t.cost)}</Fact>
          {cash.on && <Fact label="Zinsen und Kontogebühren" hint={<a href="#/depots">vom Verrechnungskonto</a>}><Gain v={extra} /></Fact>}
        </dl></section>
      </div>
      </div>
      <div className="row"><Largest d={d} history={history.data?.history} /><NearAlerts d={d} /></div>
      <div className="row"><LatestNews /><LatestMessages /></div>
      <Movers d={d} />
    </div>)
}
const VIEW = 'stockwatch.verlauf'
const readView = (): View => { try { return VIEWS.find(v => v[0] === localStorage.getItem(VIEW))?.[0] ?? 'gain' } catch { return 'gain' } }
const saveView = (v: View) => { try { localStorage.setItem(VIEW, v) } catch { /* nur Komfort */ } }
