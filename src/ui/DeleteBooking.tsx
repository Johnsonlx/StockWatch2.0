import { Scroll } from './Scroll'
import { useMemo } from 'react'
import { day, qty } from '../core/format'
import { deletePreview } from '../core/ledger'
import type { Transaction } from '../core/types'
import { useDepot, useSave } from '../data/hooks'
import { Confirm, Gain } from './basics'
import { describe } from './describe'
import { KINDS } from './TransactionForm'

/** Rückfrage vor dem Löschen. Zeigt vorher, welche anderen Verkäufe sich ändern; gerechnet wird wie beim Ändern einer Buchung. */
export function DeleteBooking({ t, name, onClose }: { t: Transaction; name: string; onClose: () => void }) {
  const { every: transactions } = useDepot(), del = useSave<string>((s, x) => s.deleteTransaction(x), 'Buchung gelöscht')
  const p = useMemo(() => deletePreview(transactions.filter(x => x.security_id === t.security_id), t.id), [transactions, t])
  return <Confirm title="Buchung löschen?" action="Buchung löschen" busy={del.isPending || !!p.problem} onClose={onClose} onYes={() => del.mutate(t.id, { onSettled: onClose })}
    text={`${KINDS[t.kind]} ${name} vom ${day(t.trade_date)}: ${describe(t)}.`}
    detail={p.problem ? <p className="notice" role="alert">Diese Buchung lässt sich nicht löschen: Am {day(p.problem.tx.trade_date)} sind {qty(p.problem.wanted)} Stück verkauft oder übertragen, ohne sie wären nur {qty(p.problem.available)} im Depot. Lösche oder ändere zuerst diese spätere Buchung.</p> : <>
      <ul className="bullets">{t.kind !== 'dividend' && <li>Bestand danach: {qty(p.quantity)} Stück</li>}{p.removed && <li>Das Ergebnis dieses Verkaufs entfällt: <Gain v={p.removed} /></li>}{p.changes.length === 0 && <li>Kein anderer Verkauf ändert sich.</li>}</ul>
      {p.changes.length > 0 && <Scroll label="Geänderte Verkäufe"><table><caption>{p.changes.length === 1 ? 'Ein anderer Verkauf ändert' : `${p.changes.length} andere Verkäufe ändern`} sich, weil nach FIFO andere Käufe an der Reihe sind</caption><thead><tr><th>Verkauf vom</th><th className="r">Ergebnis bisher</th><th className="r">Ergebnis neu</th></tr></thead><tbody>{p.changes.map(c => <tr key={c.txId}><td>{day(c.date)}</td><td className="r"><Gain v={c.before} /></td><td className="r"><Gain v={c.after} /></td></tr>)}</tbody></table></Scroll>}</>} />
}
