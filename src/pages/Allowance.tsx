import { useMemo, useState } from 'react'
import { cashOn } from '../core/cash'
import { eur, parseNumber, pct, toInput } from '../core/format'
import { emptyYear, legalAllowance, taxOverview } from '../core/tax'
import type { TaxYear } from '../core/types'
import { useDepot, useExtras, useSave } from '../data/hooks'
import { NOT_EXTENDED } from '../data/store'
import { Fact, toast } from '../ui/basics'
import { Field } from '../ui/TransactionForm'

export function Allowance() {
  const d = useDepot(), extras = useExtras(), now = Number(d.today.slice(0, 4)), [year, setYear] = useState(now)
  const trades = useMemo(() => d.positions.flatMap(p => p.ledger.trades), [d.positions]), income = useMemo(() => d.positions.flatMap(p => p.ledger.income), [d.positions])
  // nur Konten, die eingeschaltet sind
  const cash = d.book.cash.filter(e => cashOn(d.depots.find(x => x.id === e.depot_id), e.entry_date))
  const years = [...new Set([now, ...cash.filter(e => e.kind === 'interest').map(e => Number(e.entry_date.slice(0, 4))), ...trades.map(t => Number(t.date.slice(0, 4))), ...income.map(i => Number(i.date.slice(0, 4))), ...(extras.data?.taxYears.map(y => y.year) ?? [])])].filter(y => y >= 2009).sort((a, b) => b - a)
  const settings = (y: number): TaxYear => extras.data?.taxYears.find(x => x.year === y) ?? emptyYear(y)
  const y = settings(year), t = taxOverview(trades, income, y, cash), full = t.pct ?? 0
  return (
    <>
      <div className="bar-head"><h1>Sparer-Pauschbetrag</h1><select aria-label="Jahr" value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(x => <option key={x}>{x}</option>)}</select></div>
      <p className="notice">Nur zur Orientierung, keine Steuerberechnung. Verbindlich ist, was deine Bank und dein Steuerbescheid ausweisen.</p>
      {extras.data === null && <p className="notice">{NOT_EXTENDED} Bis dahin gilt der gesetzliche Betrag für eine Person.</p>}
      <section className="lead"><div className="lead-main"><h2>Noch frei nach erfassten Erträgen</h2><p className="big">{eur(t.left)}</p>
        <div className="meter" role="img" aria-label={`Auslastung ${pct(full, 0)}`}><i className={full >= 100 ? 'full' : ''} style={{ width: `${Math.min(100, full)}%` }} /></div>
        <p>{pct(t.pct, 0)} ausgeschöpft{t.over.gt(0) && <>, {eur(t.over)} darüber</>}</p></div>
        <dl className="facts"><Fact label="Persönlicher Freibetrag" hint={`gesetzlich ${legalAllowance(year)} € je Person`}>{eur(t.allowance)}</Fact><Fact label="Erfasste Erträge" hint={`im Jahr ${year}`}>{eur(t.income)}</Fact>
          <Fact label="Laut Bank ausgeschöpft" hint={t.bankLeft ? `danach noch frei: ${eur(t.bankLeft)}` : 'unten eintragen, falls bekannt'}>{t.bankUsed ? eur(t.bankUsed) : 'nicht erfasst'}</Fact>
          {y.orders != null && <Fact label="Freistellungsaufträge" hint={Number(y.orders) > Number(y.allowance) ? <span className="error">mehr als dein Freibetrag, bitte bei den Banken anpassen</span> : `noch nicht verteilt: ${eur(Number(y.allowance) - Number(y.orders))}`}>{eur(y.orders)}</Fact>}{y.foreign_tax != null && <Fact label="Ausländische Quellensteuer" hint="zur Information, nicht verrechnet">{eur(y.foreign_tax)}</Fact>}</dl></section>
      <section aria-labelledby="wie"><h2 id="wie">So setzen sich die erfassten Erträge zusammen</h2><table className="calc wide"><tbody>
        <tr><td>Gewinne aus Verkäufen</td><td className="r">{eur(t.gains)}</td></tr><tr><td>Verluste aus Verkäufen</td><td className="r">{eur(t.losses.neg())}</td></tr>
        <tr><td>Verkäufe zusammen, mindestens 0 €</td><td className="r">{eur(t.sales)}</td></tr><tr><td>Dividenden, brutto</td><td className="r">{eur(t.dividends)}</td></tr>{t.interest.gt(0) && <tr><td>Zinsen auf Verrechnungskonten, brutto</td><td className="r">{eur(t.interest)}</td></tr>}<tr><td>Erträge außerhalb von StockWatch</td><td className="r">{eur(t.external)}</td></tr><tr className="sum"><td>Erfasste Erträge</td><td className="r">{eur(t.income)}</td></tr></tbody></table>
        {t.openLoss.gt(0) && <p className="hint">{eur(t.openLoss)} Verlust sind hier nicht mit Dividenden verrechnet. Verluste aus Aktien dürfen nach bisheriger Regel nur Gewinne aus Aktien mindern.</p>}</section>
      {extras.data && <Form key={`${year}${JSON.stringify(y)}`} y={y} />}
      <section aria-labelledby="fehlt"><h2 id="fehlt">Was StockWatch nicht weiß</h2><ul className="bullets">
        <li>Was deine Banken tatsächlich schon verbraucht haben und wie deine Freistellungsaufträge verteilt sind. Beides kannst du oben eintragen.</li>
        <li>Nicht realisierte Kursgewinne sind nicht enthalten. Sie zählen erst beim Verkauf.</li>
        <li>Verluste aus Aktien und aus Fonds werden steuerlich getrennt behandelt. Das Bundesverfassungsgericht hat die Beschränkung bei Aktienverlusten am 8. Dezember 2026 für verfassungswidrig erklärt. Sie gilt bis zu einer Neuregelung weiter, längstens bis Ende 2027. Verlusttöpfe aus Vorjahren kennt StockWatch nicht.</li>
        <li>Bei Aktien-ETFs ist ein Teil der Erträge steuerfrei, außerdem kann eine Vorabpauschale anfallen. Beides fehlt hier.</li>
        <li>Ausländische Quellensteuer kann angerechnet werden. Deshalb zählen Dividenden hier brutto.</li></ul></section>
      {years.length > 1 && <section aria-labelledby="jahre"><h2 id="jahre">Alle Jahre</h2><div className="scroll"><table><thead><tr><th>Jahr</th><th className="r">Freibetrag</th><th className="r">Erfasste Erträge</th><th className="r">Noch frei</th><th className="r">Auslastung</th></tr></thead><tbody>{years.map(x => { const o = taxOverview(trades, income, settings(x), cash); return <tr key={x}><td>{x}</td><td className="r">{eur(o.allowance)}</td><td className="r">{eur(o.income)}</td><td className="r">{eur(o.left)}</td><td className="r">{pct(o.pct, 0)}</td></tr> })}</tbody></table></div></section>}
    </>)
}
function Form({ y }: { y: TaxYear }) {
  const [f, setF] = useState({ allowance: toInput(y.allowance), external: y.external === '0' ? '' : toInput(y.external), bank: toInput(y.bank_used), orders: toInput(y.orders), foreign: toInput(y.foreign_tax), note: y.note })
  const save = useSave<TaxYear>((s, x) => s.saveTaxYear(x), x => `Angaben für ${x.year} gespeichert`)
  const read = (t: string, empty: string | null) => (t.trim() ? parseNumber(t) : { value: empty })
  const a = read(f.allowance, '0'), e = read(f.external, '0'), b = read(f.bank, null), o = read(f.orders, null), q = read(f.foreign, null), bad = (x: typeof a) => ('error' in x ? x.error : undefined)
  return <section aria-labelledby="angaben"><h2 id="angaben">Deine Angaben für {y.year}</h2><form noValidate className="notes" onSubmit={ev => { ev.preventDefault(); if ('error' in a || 'error' in e || 'error' in b || 'error' in o || 'error' in q) return toast('Bitte die Beträge prüfen.', 'error'); save.mutate({ year: y.year, allowance: a.value!, external: e.value!, bank_used: b.value, orders: o.value, foreign_tax: q.value, note: f.note.trim() }) }}>
    <div className="cols"><Field label="Freibetrag in EUR" hint={`${legalAllowance(y.year)} € für eine Person, ${2 * legalAllowance(y.year)} € bei gemeinsamer Veranlagung`} error={bad(a)}>{p => <input {...p} className="secret" inputMode="decimal" value={f.allowance} onChange={x => setF({ ...f, allowance: x.target.value })} />}</Field>
      <Field label="Weitere Kapitalerträge in EUR" hint="zum Beispiel Zinsen oder Erträge, die nicht in StockWatch gebucht sind" error={bad(e)}>{p => <input {...p} className="secret" inputMode="decimal" placeholder="0,00" value={f.external} onChange={x => setF({ ...f, external: x.target.value })} />}</Field>
      <Field label="Laut Bank ausgeschöpft in EUR" hint="aus der Steuerübersicht deiner Bank, freiwillig" error={bad(b)}>{p => <input {...p} className="secret" inputMode="decimal" value={f.bank} onChange={x => setF({ ...f, bank: x.target.value })} />}</Field>
      <Field label="Erteilte Freistellungsaufträge in EUR" hint="Summe über alle Banken" error={bad(o)}>{p => <input {...p} className="secret" inputMode="decimal" value={f.orders} onChange={x => setF({ ...f, orders: x.target.value })} />}</Field>
      <Field label="Ausländische Quellensteuer in EUR" hint="nur zur Information, verändert die Rechnung nicht" error={bad(q)}>{p => <input {...p} className="secret" inputMode="decimal" value={f.foreign} onChange={x => setF({ ...f, foreign: x.target.value })} />}</Field></div>
    <Field label="Notiz">{p => <input {...p} maxLength={1000} value={f.note} onChange={x => setF({ ...f, note: x.target.value })} />}</Field><button disabled={save.isPending}>Speichern</button></form></section>
}
