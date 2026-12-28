import { useMemo, useState } from 'react'
import { eur, num, parseNumber, pct, qty, toInput } from '../core/format'
import { dec } from '../core/ledger'
import { distribute, targetRows, targetSum } from '../core/targets'
import { useDepot, useSave, type DepotState } from '../data/hooks'
import { NOT_EXTENDED } from '../data/store'
import { Dialog } from './basics'
import { Field } from './TransactionForm'

/** Zielgewichte gelten für alle Depots zusammen, unabhängig von der Depotauswahl darüber. */
export function Targets() {
  const d = useDepot(), [edit, setEdit] = useState(false), [money, setMoney] = useState(''), [whole, setWhole] = useState(true)
  const rows = useMemo(() => targetRows(d.positions), [d.positions])
  const sum = targetSum(d.securities), any = d.securities.some(s => s.target_weight !== null)
  const read = money.trim() ? parseNumber(money) : null, value = read && 'value' in read && Number(read.value) > 0 ? dec(read.value) : null
  const plan = useMemo(() => {
    if (!rows || !value) return null
    return distribute(rows.map(r => ({ id: r.position.security.id, value: r.value, target: r.target, price: r.position.quote && r.position.fx ? dec(r.position.quote.price).div(r.position.fx) : null })), value, whole)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, String(value), whole])
  const buys = new Map(plan?.buys.map(b => [b.id, b]))
  return (
    <section aria-labelledby="zielgewichte">
      <div className="bar-head"><h2 id="zielgewichte">Zielgewichte</h2>{d.classified && <button onClick={() => setEdit(true)}>{any ? 'Ziele ändern' : 'Ziele festlegen'}</button>}</div>
      {!d.classified ? <p className="placeholder">{NOT_EXTENDED}</p> : !any ? <p className="placeholder">Lege je Aktie einen Zielanteil fest. StockWatch zeigt dann die Abweichung und rechnet aus, wie du einen neuen Betrag verteilen könntest.</p>
        : !rows ? <p className={`placeholder${d.pricing ? ' loading' : ''}`}>{d.pricing ? 'Kurse werden geladen …' : 'Für mindestens eine Position fehlt der Kurs. Die Anteile lassen sich erst mit allen Kursen berechnen.'}</p> : <>
          <p className="summary">Ziele zusammen <b>{pct(sum, sum.isInteger() ? 0 : 2)}</b>{sum.lt(100) && <span className="quiet">, {pct(dec(100).sub(sum), sum.isInteger() ? 0 : 2)} ohne Ziel</span>}{d.depots.length > 1 && <span className="quiet">. Gilt für alle Depots zusammen.</span>}</p>
          <div className="risk"><h3>Neuen Betrag verteilen</h3>
            {sum.gt(100) ? <p>Die Ziele ergeben zusammen mehr als 100 %. Bitte zuerst anpassen.</p> : <>
              <div className="cols"><Field label="Betrag in EUR" error={read && 'error' in read ? read.error : undefined}>{p => <input {...p} inputMode="decimal" placeholder="z. B. 500" value={money} onChange={e => setMoney(e.target.value)} />}</Field>
                <label className="check whole"><input type="checkbox" checked={whole} onChange={e => setWhole(e.target.checked)} /> Nur ganze Stücke</label></div>
              {plan && <p role="status">{plan.buys.length ? <>Verteilt auf {plan.buys.length === 1 ? 'eine Aktie' : `${plan.buys.length} Aktien`}: <b>{eur(value!.sub(plan.rest))}</b>, siehe unten bei den Aktien. </> : 'Mit diesem Betrag ergibt sich kein Kauf. '}{plan.rest.gt(0) && <>Übrig bleiben <b>{eur(plan.rest)}</b>, {whole ? 'weil nur ganze Stücke zählen oder kein Ziel mehr offen ist' : 'weil kein Ziel mehr offen ist'}.</>}</p>}</>}
            <p className="hint">Rechenhilfe, keine Empfehlung. Es wird nichts verkauft und nichts gebucht. Gebühren sind nicht berücksichtigt, Kurse können verzögert sein.</p></div>
          <ul className="shares targets">{rows.map(r => { const s = r.position.security, b = buys.get(s.id); return <li key={s.id}>
            <div className="share-name"><a href={`#/aktie/${s.id}`}>{s.name}</a><small> {s.symbol}</small></div>
            <div className="share-num"><b>{pct(r.share, 1)}</b> <span className="quiet">{r.target ? `Ziel ${num(r.target, 0, 2)}\u00a0%` : 'ohne Ziel'}</span></div>
            <div className="share-bar" aria-hidden="true"><i style={{ width: `${Math.max(0.5, r.share)}%` }} />{r.target && <span style={{ left: `${r.target}%` }} />}</div>
            {r.diff !== null && <p className="gap quiet">{Math.abs(r.diff) < 0.05 ? 'genau im Ziel' : `${num(Math.abs(r.diff), 1)} Prozentpunkte ${r.diff > 0 ? 'über' : 'unter'} dem Ziel`}</p>}
            {b && <p className="add-money"><b>{eur(b.amount)}</b>{b.quantity && <> für {whole ? '' : 'etwa '}{qty(whole ? b.quantity : b.quantity.toDecimalPlaces(3))} Stück</>}<span className="quiet">, danach {pct(plan!.after[s.id]!, 1)}</span></p>}</li> })}</ul></>}
      {edit && <EditTargets d={d} onClose={() => setEdit(false)} />}
    </section>)
}
function EditTargets({ d, onClose }: { d: DepotState; onClose: () => void }) {
  // Die Liste steht beim Öffnen fest, damit sich unter dem Finger nichts verschiebt.
  const [list] = useState(() => d.positions.filter(p => p.ledger.quantity.gt(0) || p.security.watched || p.security.target_weight !== null).map(p => p.security).sort((a, b) => a.name.localeCompare(b.name, 'de')))
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(list.map(s => [s.id, toInput(s.target_weight)])))
  const parsed = list.map(s => { const t = text[s.id]!.trim(), v = t ? parseNumber(t) : { value: null }; return { s, v: 'value' in v && v.value !== null && Number(v.value) > 100 ? { error: 'Höchstens 100 %.' } : v } })
  const wrong = parsed.some(p => 'error' in p.v), sum = parsed.reduce((s, p) => s.add('value' in p.v ? dec(p.v.value) : 0), dec(0))
  const save = useSave<{ id: string; target_weight: string | null }[]>(async (x, l) => { for (const { id, target_weight } of l) await x.updateSecurity(id, { target_weight }) }, 'Zielgewichte gespeichert')
  const go = () => save.mutate(parsed.flatMap(({ s, v }) => { const n = 'value' in v ? v.value : null; return (n === null) !== (s.target_weight === null) || !dec(n).eq(dec(s.target_weight)) ? [{ id: s.id, target_weight: n }] : [] }), { onSuccess: onClose })
  return <Dialog title="Zielgewichte" onClose={onClose}><form noValidate onSubmit={e => { e.preventDefault(); if (!wrong && !sum.gt(100)) go() }}>
    <div className="dialog-body"><p className="hint">Zielanteil am gesamten Depot in Prozent. Leer heißt kein Ziel. Aktien von der Watchlist kannst du mit aufnehmen.</p>
      {parsed.map(({ s, v }) => <Field key={s.id} label={<>{s.name} <small className="quiet">{s.symbol}</small></>} error={'error' in v ? v.error : undefined}>{p => <input {...p} inputMode="decimal" placeholder="kein Ziel" value={text[s.id]} onChange={e => setText({ ...text, [s.id]: e.target.value })} />}</Field>)}</div>
    <footer className="dialog-foot"><p className={`sum${sum.gt(100) ? ' neg' : ''}`} role="status">Zusammen <b>{num(sum, 0, 2)} %</b>{sum.gt(100) && ', höchstens 100 %'}</p><button className="primary" disabled={wrong || sum.gt(100) || save.isPending}>Speichern</button></footer></form></Dialog>
}
