import { useMemo } from 'react'
import { forecast } from '../core/dividends'
import { day, eur, money } from '../core/format'
import { dec, type Dec } from '../core/ledger'
import type { History } from '../core/types'
import { useEarnings, type DepotState } from '../data/hooks'

const sum = (xs: Dec[]) => xs.reduce<Dec>((s, x) => s.add(x), dec(0))
const long = (m: string) => new Date(m + '-15T12:00').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })
const HOUR: Record<string, string> = { bmo: ', vor Börsenbeginn in den USA', amc: ', nach Börsenschluss in den USA' }
/** Schätzung der nächsten zwölf Monate und Termine für offene Aktien */
export function Forecast({ d, history, loading }: { d: DepotState; history: Record<string, History> | undefined; loading: boolean }) {
  const f = useMemo(() => forecast(d.positions, history ?? {}, d.today), [d.positions, history, d.today])
  const open = d.positions.filter(p => p.ledger.quantity.gt(0)), earnings = useEarnings(open.map(p => p.security.symbol))
  // der laufende Monat und die elf danach; der gleiche Monat im nächsten Jahr nur, wenn dann schon etwas erwartet wird
  const months = Array.from({ length: 13 }, (_, i) => new Date(Date.UTC(Number(d.today.slice(0, 4)), Number(d.today.slice(5, 7)) - 1 + i, 1)).toISOString().slice(0, 7)).map(m => ({ m, items: f.items.filter(i => i.date.startsWith(m)) })).filter((x, i) => i < 12 || x.items.length)
  const dates = [
    ...f.items.map(i => ({ date: i.date, name: i.position.security.name, id: i.position.security.id, what: i.source === 'market' ? 'Ex-Tag' : 'Zahlung', guess: true, text: `${money(i.perShare, i.currency)} je Aktie, zusammen ${eur(i.amount)}` })),
    ...open.flatMap(p => (earnings.data?.earnings[p.security.symbol] ?? []).filter(e => e.date >= d.today).map(e => ({ date: e.date, name: p.security.name, id: p.security.id, what: 'Quartalszahlen', guess: false, text: `angekündigt laut Finnhub${HOUR[e.hour ?? ''] ?? ''}` }))),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return <>
    <section aria-labelledby="vorschau"><h2 id="vorschau">Erwartet in den nächsten zwölf Monaten <span className="tag">Schätzung</span></h2>
      {loading ? <p className="placeholder loading">Ausschüttungen werden geladen …</p> : f.items.length === 0 ? <p className="placeholder">Im letzten Jahr gab es keine Ausschüttung für deine heutigen Aktien.</p> : <>
        <p className="estimate">rund {eur(f.total, 0)}</p><p className="quiet">brutto, vor Steuern</p>
        <ul className="cal" aria-label="Dividendenkalender">{months.map(({ m, items }) => <li key={m} className={items.length ? undefined : 'none'}><h3><span>{long(m)}</span>{items.length > 0 && <b>{eur(sum(items.map(i => i.amount)), 0)}</b>}</h3>
          {items.length ? items.map((i, n) => <p key={n}><a href={`#/aktie/${i.position.security.id}`}>{i.position.security.name}</a><span>{eur(i.amount)}</span></p>) : <p>nichts erwartet</p>}</li>)}</ul></>}
      <p className="hint">So wird geschätzt: Ausschüttungen des letzten Jahres je Aktie mal dein heutiger Bestand, ein Jahr später, zum heutigen Währungskurs. Unternehmen können Dividenden jederzeit ändern oder streichen. Einmalige Sonderzahlungen können enthalten sein.{f.items.some(i => i.source === 'own') && ' Wo die Kursquelle nichts liefert, gelten deine gebuchten Zahlungen.'}</p>
      {!loading && f.unknown.length > 0 && <p className="hint">Ohne Angaben, nicht enthalten: {f.unknown.map(p => p.security.name).join(', ')}.</p>}</section>
    <section aria-labelledby="termine"><h2 id="termine">Termine</h2>
      {dates.length === 0 ? <p className="placeholder">Keine Termine bekannt.</p> : <ul className="entries dates">{dates.map((x, i) => <li key={i}><div><b>{x.guess ? `um den ${day(x.date)}` : day(x.date)}</b> <span className="quiet">{x.what}</span>{x.guess && <> <span className="tag">Schätzung</span></>}<p><a href={`#/aktie/${x.id}`}>{x.name}</a></p><p className="hint">{x.text}</p></div></li>)}</ul>}
      <p className="hint">Künftige Ex-Tage sind aus dem Vorjahr abgeleitet, nicht angekündigt. Zahltage liefert keine kostenlose Quelle verlässlich, meist folgen sie einige Tage bis Wochen nach dem Ex-Tag. {earnings.data === null ? 'Termine für Quartalszahlen erscheinen, sobald der Betreiber den Kursdienst „market“ aktualisiert und einen Finnhub-Schlüssel hinterlegt hat.' : earnings.data && !earnings.data.keyed ? 'Termine für Quartalszahlen brauchen einen kostenlosen Finnhub-Schlüssel, den der Betreiber im Kursdienst hinterlegt.' : earnings.error ? 'Termine für Quartalszahlen sind gerade nicht erreichbar.' : 'Quartalszahlen gibt es kostenlos nur für Aktien an US-Börsen; Unternehmen können Termine verschieben.'}</p></section></>
}
