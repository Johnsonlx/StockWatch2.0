import { Scroll } from '../ui/Scroll'
import { useMemo, useState } from 'react'
import { cashOn } from '../core/cash'
import { eur, parseNumber, pct, toInput } from '../core/format'
import { CHECKED, emptyYear, legalAllowance, rules, SOURCES, TAX_KINDS, taxKind, taxYears } from '../core/tax'
import type { TaxYear } from '../core/types'
import { useClasses, useDepot, useExtras, useSave } from '../data/hooks'
import { NOT_EXTENDED } from '../data/store'
import { Fact, toast } from '../ui/basics'
import { Field } from '../ui/TransactionForm'

export function Allowance() {
  const d = useDepot(), extras = useExtras(), now = Number(d.today.slice(0, 4)), [year, setYear] = useState(now)
  const trades = useMemo(() => d.positions.flatMap(p => p.ledger.trades), [d.positions]), income = useMemo(() => d.positions.flatMap(p => p.ledger.income), [d.positions])
  // nur Konten, die eingeschaltet sind
  const cash = useMemo(() => d.book.cash.filter(e => cashOn(d.depots.find(x => x.id === e.depot_id), e.entry_date)), [d.book, d.depots])
  const { profiles } = useClasses(d.securities), own = extras.data?.taxYears
  const kinds = useMemo(() => new Map(d.securities.map(s => [s.id, taxKind(s, profiles[s.symbol])])), [d.securities, profiles])
  const all = useMemo(() => taxYears({ trades, income, cash, own: own ?? [], kindOf: id => kinds.get(id) ?? 'share', until: now }), [trades, income, cash, own, kinds, now])
  // ein Jahr davor zusätzlich, damit sich ein Verlustübertrag der Bank eintragen lässt
  const known = [...all.keys()].sort((a, b) => b - a), years = [...known, known.at(-1)! - 1].filter(y => y >= 2009)
  const y: TaxYear = own?.find(x => x.year === year) ?? emptyYear(year), t = all.get(year) ?? taxYears({ trades: [], income: [], cash: [], own: [], kindOf: () => 'share', until: year }).get(year)!, full = t.pct ?? 0, law = rules(year)
  const used = [...new Set([...trades, ...income].filter(x => x.date.startsWith(String(year))).map(x => x.securityId))].map(id => ({ s: d.securities.find(x => x.id === id)!, k: kinds.get(id)! })), funds = used.filter(x => x.k === 'fund' && x.s.tax_class === null)
  return (
    <>
      <div className="bar-head"><h1>Freibetrag</h1><select aria-label="Jahr" value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(x => <option key={x}>{x}</option>)}</select></div>
      <p className="quiet lede">So viel deines Sparer-Pauschbetrags ist nach deinen Buchungen noch frei.</p>
      <p className="notice">Nur zur Orientierung, keine Steuerberechnung. Verbindlich ist, was deine Bank und dein Steuerbescheid ausweisen.</p>
      {extras.data === null && <p className="notice">{NOT_EXTENDED} Bis dahin gilt der gesetzliche Betrag für eine Person.</p>}
      <section className="lead"><div className="lead-main"><h2>{t.bankUsed ? 'Noch frei laut Bank' : 'Noch frei nach erfassten Erträgen'}</h2><p className="big">{eur(t.left)}</p>
        <div className="meter" role="img" aria-label={`Auslastung ${pct(full, 0)}`}><i className={full >= 100 ? 'full' : ''} style={{ width: `${Math.min(100, full)}%` }} /></div>
        <p>{pct(t.pct, 0)} ausgeschöpft{t.over.gt(0) && <>, {eur(t.over)} darüber</>}</p></div>
        <dl className="facts"><Fact label="Persönlicher Freibetrag" hint={`gesetzlich ${legalAllowance(year)} € je Person`}>{eur(t.allowance)}</Fact><Fact label="Erfasste Erträge" hint={`im Jahr ${year}, nach Verlustverrechnung`}>{eur(t.income)}</Fact>
          <Fact label="Laut Bank ausgeschöpft" hint={t.bankUsed ? `hat Vorrang; nach StockWatch noch frei: ${eur(t.calcLeft)}` : 'unten eintragen, falls bekannt'}>{t.bankUsed ? eur(t.bankUsed) : 'nicht erfasst'}</Fact>
          {y.orders != null && <Fact label="Freistellungsaufträge" hint={Number(y.orders) > Number(y.allowance) ? <span className="error">mehr als dein Freibetrag, bitte bei den Banken anpassen</span> : `noch nicht verteilt: ${eur(Number(y.allowance) - Number(y.orders))}`}>{eur(y.orders)}</Fact>}{y.foreign_tax != null && <Fact label="Ausländische Quellensteuer" hint="zur Information, nicht verrechnet">{eur(y.foreign_tax)}</Fact>}</dl></section>
      {funds.length > 0 && <p className="notice">Ohne Teilfreistellung gerechnet, weil die Fondsart fehlt: {funds.map((x, i) => <span key={x.s.id}>{i > 0 && ', '}<a href={`#/aktie/${x.s.id}`}>{x.s.name}</a></span>)}. Du kannst sie dort unter „Einordnung“ wählen.</p>}
      <section aria-labelledby="wie"><h2 id="wie">So setzen sich die erfassten Erträge zusammen</h2><table className="calc wide"><tbody>
        <tr><td>Gewinne aus Aktienverkäufen</td><td className="r">{eur(t.gains)}</td></tr><tr><td>Verluste aus Aktienverkäufen</td><td className="r">{eur(t.losses.neg())}</td></tr>
        {t.inShares.gt(0) && <tr><td>Aktienverluste aus {year - 1}</td><td className="r">{eur(t.inShares.neg())}</td></tr>}<tr className="total"><td>Aktien zusammen, mindestens 0 €</td><td className="r">{eur(t.shares)}</td></tr>
        {!t.other.eq(0) && <tr><td>Verkäufe von Fonds und Sonstigem, steuerpflichtiger Teil</td><td className="r">{eur(t.other)}</td></tr>}<tr><td>Dividenden, brutto{t.exempt.eq(0) ? '' : ', steuerpflichtiger Teil'}</td><td className="r">{eur(t.dividends)}</td></tr>{t.interest.gt(0) && <tr><td>Zinsen auf Verrechnungskonten, brutto</td><td className="r">{eur(t.interest)}</td></tr>}<tr><td>Erträge außerhalb von StockWatch</td><td className="r">{eur(t.external)}</td></tr>
        {t.inOther.gt(0) && <tr><td>Übrige Verluste aus {year - 1}</td><td className="r">{eur(t.inOther.neg())}</td></tr>}<tr className="sum"><td>Erfasste Erträge</td><td className="r">{eur(t.income)}</td></tr></tbody></table>
        {t.offset.gt(0) && <p className="hint">{eur(t.offset)} Aktiengewinn sind mit übrigen Verlusten verrechnet.</p>}{!t.exempt.eq(0) && <p className="hint">Durch die Teilfreistellung nicht angesetzt: {eur(t.exempt)}.</p>}{!t.skipped.eq(0) && <p className="hint">Nicht mitgerechnet, weil kein Kapitalertrag: {eur(t.skipped)}.</p>}
        {used.length > 0 && <p className="hint">So eingeordnet: {used.map(x => `${x.s.name} (${TAX_KINDS[x.k]})`).join(', ')}. Ohne Angabe gilt ein Wertpapier als Aktie.</p>}</section>
      <section aria-labelledby="toepfe"><h2 id="toepfe">Verlusttöpfe Ende {year}{year === now && ', bisher'}</h2><dl className="facts"><Fact label="Aktien" hint={y.bank_loss_shares != null ? `laut Bank; nach StockWatch ${eur(t.calcShares)}` : 'mindert nur spätere Gewinne aus Aktien'}>{eur(t.potShares)}</Fact><Fact label="Übrige" hint={y.bank_loss_other != null ? `laut Bank; nach StockWatch ${eur(t.calcOther)}` : 'mindert alle späteren Kapitalerträge'}>{eur(t.potOther)}</Fact></dl>
        <p className="hint">Nicht verrechnete Verluste gehen ins nächste Jahr über.{law.open ? ' Wie Aktienverluste ab 2028 behandelt werden, ist noch nicht geregelt. StockWatch rechnet vorerst weiter getrennt.' : ''} Jede Bank führt eigene Töpfe, StockWatch rechnet alle Depots zusammen.</p></section>
      {extras.data && <Form key={`${year}${JSON.stringify(y)}`} y={y} taxed={d.taxed} />}
      <section aria-labelledby="fehlt"><h2 id="fehlt">Was StockWatch nicht weiß</h2><ul className="bullets">
        <li>Was deine Banken tatsächlich schon verbraucht haben und wie deine Freistellungsaufträge verteilt sind. Beides kannst du oben eintragen.</li>
        <li>Nicht realisierte Kursgewinne sind nicht enthalten. Sie zählen erst beim Verkauf.</li>
        <li>Bei Fonds kann Anfang des Jahres eine Vorabpauschale anfallen. Sie fehlt hier; du kannst sie nach Teilfreistellung unter „Weitere Kapitalerträge“ eintragen.</li>
        <li>Aktien, die du vor 2009 gekauft hast, und Fonds aus der Zeit vor 2018 haben eigene Übergangsregeln. Sie sind nicht berücksichtigt.</li>
        <li>Ausländische Quellensteuer kann angerechnet werden. Deshalb zählen Dividenden hier brutto.</li></ul></section>
      <section aria-labelledby="quellen"><h2 id="quellen">Regeln und Fundstellen</h2><p className="hint">Für {year}: Pauschbetrag {law.allowance} € je Person, Teilfreistellung {law.exempt.equity ? `${law.exempt.equity} % Aktienfonds, ${law.exempt.mixed} % Mischfonds, ${law.exempt.realestate} % Immobilienfonds, ${law.exempt.realestate_foreign} % Auslands-Immobilienfonds` : 'gab es noch nicht'}.</p>
        <ul className="bullets">{SOURCES.map(q => <li key={q.where}>{q.what}: <a href={q.url} target="_blank" rel="noreferrer">{q.where}</a></li>)}</ul><p className="hint">An den amtlichen Seiten geprüft am {CHECKED}. Spätere Änderungen kennt StockWatch erst nach einem Update.</p></section>
      {known.length > 1 && <section aria-labelledby="jahre"><h2 id="jahre">Alle Jahre</h2><Scroll label="Alle Jahre"><table><thead><tr><th>Jahr</th><th className="r">Freibetrag</th><th className="r">Erfasste Erträge</th><th className="r">Noch frei</th><th className="r">Auslastung</th><th className="r">Verlusttopf Aktien</th><th className="r">Verlusttopf übrige</th></tr></thead><tbody>{known.map(x => { const o = all.get(x)!; return <tr key={x}><td>{x}</td><td className="r">{eur(o.allowance)}</td><td className="r">{eur(o.income)}</td><td className="r">{eur(o.left)}</td><td className="r">{pct(o.pct, 0)}</td><td className="r">{eur(o.potShares)}</td><td className="r">{eur(o.potOther)}</td></tr> })}</tbody></table></Scroll></section>}
    </>)
}
function Form({ y, taxed }: { y: TaxYear; taxed: boolean }) {
  const [f, setF] = useState({ allowance: toInput(y.allowance), external: y.external === '0' ? '' : toInput(y.external), bank: toInput(y.bank_used), orders: toInput(y.orders), foreign: toInput(y.foreign_tax), shares: toInput(y.bank_loss_shares), other: toInput(y.bank_loss_other), note: y.note })
  const save = useSave<TaxYear>((s, x) => s.saveTaxYear(x), x => `Angaben für ${x.year} gespeichert`)
  const read = (t: string, empty: string | null) => (t.trim() ? parseNumber(t) : { value: empty })
  const a = read(f.allowance, '0'), e = read(f.external, '0'), b = read(f.bank, null), o = read(f.orders, null), q = read(f.foreign, null), ls = read(f.shares, null), lo = read(f.other, null), bad = (x: typeof a) => ('error' in x ? x.error : undefined)
  return <section aria-labelledby="angaben"><h2 id="angaben">Deine Angaben für {y.year}</h2><p className="quiet">Alle Beträge in Euro. Leere Felder zählen nicht mit.</p><form noValidate className="notes wide" onSubmit={ev => { ev.preventDefault(); if ('error' in a || 'error' in e || 'error' in b || 'error' in o || 'error' in q || 'error' in ls || 'error' in lo) return toast('Bitte die Beträge prüfen.', 'error'); save.mutate({ year: y.year, allowance: a.value!, external: e.value!, bank_used: b.value, orders: o.value, foreign_tax: q.value, ...(taxed ? { bank_loss_shares: ls.value, bank_loss_other: lo.value } : {}), note: f.note.trim() }) }}>
    <div className="cols"><Field label="Freibetrag" hint={`${legalAllowance(y.year)} € für eine Person, ${2 * legalAllowance(y.year)} € bei gemeinsamer Veranlagung`} error={bad(a)}>{p => <input {...p} className="secret" inputMode="decimal" value={f.allowance} onChange={x => setF({ ...f, allowance: x.target.value })} />}</Field>
      <Field label="Weitere Kapitalerträge" hint="zum Beispiel Zinsen oder Erträge nach Teilfreistellung, die nicht in StockWatch gebucht sind" error={bad(e)}>{p => <input {...p} className="secret" inputMode="decimal" placeholder="0,00" value={f.external} onChange={x => setF({ ...f, external: x.target.value })} />}</Field>
      <Field label="Laut Bank ausgeschöpft" hint="aus der Steuerübersicht deiner Bank; hat Vorrang vor der Berechnung" error={bad(b)}>{p => <input {...p} className="secret" inputMode="decimal" value={f.bank} onChange={x => setF({ ...f, bank: x.target.value })} />}</Field>
      <Field label="Freistellungsaufträge" hint="erteilte Aufträge, Summe über alle Banken" error={bad(o)}>{p => <input {...p} className="secret" inputMode="decimal" value={f.orders} onChange={x => setF({ ...f, orders: x.target.value })} />}</Field>
      <Field label="Ausländische Quellensteuer" hint="nur zur Information, verändert die Rechnung nicht" error={bad(q)}>{p => <input {...p} className="secret" inputMode="decimal" value={f.foreign} onChange={x => setF({ ...f, foreign: x.target.value })} />}</Field>
      {taxed && <><Field label="Verlusttopf Aktien laut Bank" hint={`Stand Ende ${y.year}, ohne Minuszeichen; hat Vorrang`} error={bad(ls)}>{p => <input {...p} className="secret" inputMode="decimal" value={f.shares} onChange={x => setF({ ...f, shares: x.target.value })} />}</Field>
      <Field label="Übriger Verlusttopf laut Bank" hint={`Stand Ende ${y.year}, auch „allgemeiner“ oder „sonstiger“ Topf`} error={bad(lo)}>{p => <input {...p} className="secret" inputMode="decimal" value={f.other} onChange={x => setF({ ...f, other: x.target.value })} />}</Field></>}</div>{!taxed && <p className="hint">Verlusttöpfe laut Bank lassen sich eintragen, sobald die Datenbank für Version 5.7 erweitert ist.</p>}
    <Field label="Notiz">{p => <input {...p} maxLength={1000} value={f.note} onChange={x => setF({ ...f, note: x.target.value })} />}</Field><button className="primary" disabled={save.isPending}>Angaben speichern</button></form></section>
}
