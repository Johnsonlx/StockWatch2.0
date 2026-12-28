import { useMemo, useState } from 'react'
import { eur, num, pct } from '../core/format'
import { allocation, concentration, levelOf, LIMITS, type Basis } from '../core/portfolio'
import { classify } from '../core/classify'
import { useClasses, type DepotState } from '../data/hooks'
import { SuggestionNote } from './Classes'

const VIEWS = [['securities', 'Aktien'], ['currencies', 'Währungen'], ['sectors', 'Branche'], ['countries', 'Land'], ['assets', 'Anlageklasse']] as const
type Order = 'big' | 'small' | 'name'
export function Allocation({ d }: { d: DepotState }) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('securities'), [basis, setBasis] = useState<Basis>('value'), [order, setOrder] = useState<Order>('big'), [all, setAll] = useState(false)
  const classes = useClasses(d.securities), { profiles } = classes, grouped = view !== 'securities' && view !== 'currencies'
  const a = useMemo(() => allocation(d.positions, basis, s => classify(s, profiles[s.symbol])), [d.positions, basis, profiles])
  const risk = useMemo(() => concentration(a), [a])
  const rows = useMemo(() => { const r = [...a[view]]; return order === 'small' ? r.reverse() : order === 'name' ? r.sort((x, y) => x.name.localeCompare(y.name, 'de')) : r }, [a, view, order])
  if (!a.securities.length) return null
  const shown = all ? rows : rows.slice(0, 10)
  return (
    <section aria-labelledby="aufteilung">
      <div className="bar-head"><h2 id="aufteilung">Aufteilung</h2><div className="filters">
        <div className="segments small five" role="group" aria-label="Aufteilung nach">{VIEWS.map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
        <select aria-label="Grundlage" value={basis} onChange={e => setBasis(e.target.value as Basis)}><option value="value">Aktueller Wert</option><option value="cost">Eingesetztes Kapital</option></select>
        <select aria-label="Reihenfolge" value={order} onChange={e => setOrder(e.target.value as Order)}><option value="big">Größter Anteil zuerst</option><option value="small">Kleinster Anteil zuerst</option><option value="name">Nach Name</option></select></div></div>
      <ul className="shares">{shown.map(r => { const level = view === 'securities' ? levelOf(r.share) : null; return <li key={r.key}>
        <div className="share-name">{r.symbol ? <a href={`#/aktie/${r.key}`}>{r.name}</a> : <b>{r.name}</b>}{r.symbol && <small> {r.symbol}</small>}{level && <em className={`tag${level === 'high' ? ' warn' : ''}`}>{level === 'high' ? 'großer Anteil' : 'erhöhter Anteil'}</em>}</div>
        <div className="share-num"><b>{pct(r.share, 1)}</b> <span className="quiet">{eur(r.amount)}</span></div>
        <div className="share-bar" aria-hidden="true"><i className={level === 'high' ? 'high' : ''} style={{ width: `${Math.max(0.5, r.share)}%` }} /></div>
        {r.members && <p className="members">{r.members.map((m, i) => <span key={m.id}>{i > 0 && ', '}<a href={`#/aktie/${m.id}`}>{m.name}</a></span>)}</p>}</li> })}</ul>
      {rows.length > 10 && <p><button className="link" onClick={() => setAll(!all)}>{all ? 'Nur die ersten 10 zeigen' : `Alle ${rows.length} zeigen`}</button></p>}
      {view === 'currencies' && <p className="hint">Es zählt die Währung, in der die Aktie gehandelt wird, umgerechnet in Euro zum letzten EZB-Kurs. Ein ETF in Euro kann trotzdem Aktien aus vielen Währungen enthalten.</p>}
      {grouped && <><p className="hint">Tippe auf eine Aktie, um die Angabe zu ändern. {view === 'countries' ? 'Gemeint ist der Sitz des Unternehmens, nicht die Börse. ' : ''}{view !== 'assets' && '„ETF, gemischt“ steht, weil keine verlässliche Quelle zur Zusammensetzung vorliegt. '}Vorschläge zu Branche und Anlageklasse kommen von Yahoo, zum Land nur für Aktien an US-Börsen von Finnhub, wenn dafür ein eigener Schlüssel hinterlegt ist.</p><SuggestionNote c={classes} /></>}
      {a.missing.length > 0 && <p className="hint">Ohne aktuellen Kurs nicht enthalten: {a.missing.join(', ')}.</p>}
      {a.securities.length > 1 && <div className="risk"><h3>Klumpenrisiko</h3>
        <p>{a.securities.length} Positionen, so verteilt wie <b>{num(risk.effective, 1)}</b> gleich große. Die drei größten: <b>{pct(risk.top3, 0)}</b>.</p>
        {risk.notes.length ? <ul>{risk.notes.map(n => <li key={n}>{n}</li>)}</ul> : <p>Keine Position erreicht {LIMITS.raised}{'\u00a0'}%.</p>}
        <p className="hint">Die Schwellen von {LIMITS.raised} und {LIMITS.high}{'\u00a0'}% sind Orientierungswerte. Ein breit gestreuter ETF darf deutlich größer sein als eine einzelne Aktie.</p></div>}
    </section>)
}
