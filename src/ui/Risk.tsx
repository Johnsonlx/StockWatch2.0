import { useMemo, useState } from 'react'
import { day, pct, pctSigned } from '../core/format'
import type { DayPoint } from '../core/performance'
import { MIN_DAYS, risk, type MonthReturn } from '../core/risk'
import { Fact } from './basics'

const NOT_YET = <span className="quiet">noch nicht genug Daten</span>
const monthName = (m: string) => new Date(m + '-15T12:00').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })
const OPEN = 'stockwatch.risiko'
/** Kennzahlen zum Zeitraum, der im Verlauf darüber gewählt ist */
export function Risk({ points }: { points: DayPoint[] }) {
  const r = useMemo(() => risk(points), [points]), d = r.drawdown
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN) !== '0' } catch { return true } })
  const month = (m: MonthReturn | null) => (m ? <span className={m.pct > 0 ? 'pos' : m.pct < 0 ? 'neg' : ''}>{pctSigned(m.pct)} <small>{monthName(m.month)}</small></span> : NOT_YET)
  return (
    <details className="more" open={open} onToggle={e => { const v = e.currentTarget.open; setOpen(v); try { localStorage.setItem(OPEN, v ? '1' : '0') } catch { /* nur Komfort */ } }}>
      <summary>Risiko im Zeitraum</summary>
      <dl className="facts">
        <Fact label="Größter Rückgang" hint={<>{d?.peak && <><b>{day(d.peak)} bis {day(d.low!)}, {d.recovered ? `erholt am ${day(d.recovered)}` : 'noch nicht erholt'}.</b> </>}So viel ging es höchstens vom Höchststand bis zum Tiefpunkt danach abwärts.</>}>{!d ? NOT_YET : d.peak ? <span className="neg">{pctSigned(d.pct)}</span> : 'kein Rückgang'}</Fact>
        <Fact label="Schwankung pro Jahr" hint="So stark schwankt die Rendite üblicherweise um ihren Durchschnitt, aus den Tagen aufs Jahr gerechnet.">{r.volatility === null ? NOT_YET : pct(r.volatility, 1)}</Fact>
        <Fact label="Bester Monat" hint="Höchste Rendite in einem vollen Kalendermonat.">{month(r.best)}</Fact>
        <Fact label="Schlechtester Monat" hint="Niedrigste Rendite in einem vollen Kalendermonat.">{month(r.worst)}</Fact>
      </dl>
      <p className="hint">Grundlage ist die zeitgewichtete Rendite, Einzahlungen verfälschen nichts.{r.days < MIN_DAYS || r.months < 2 ? ` Nötig sind mindestens ${MIN_DAYS} Handelstage und zwei volle Kalendermonate, im Zeitraum sind es ${r.days} und ${r.months}.` : ''} Vergangene Werte sagen nichts über künftige.</p>
    </details>)
}
