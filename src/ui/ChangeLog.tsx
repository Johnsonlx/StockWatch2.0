import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { day, eur, moment, num } from '../core/format'
import { dec, hasMoney } from '../core/ledger'
import type { ImportPayload } from '../core/transfer'
import type { LogEntry, Transaction } from '../core/types'
import { useDepot, useSave, useStore } from '../data/hooks'
import { explain, NOT_EXTENDED } from '../data/store'
import { depotText, describe } from './describe'
import { KINDS } from './TransactionForm'

const full = (t: Transaction) => [`${KINDS[t.kind]} vom ${day(t.trade_date)}`, describe(t), hasMoney(t) && t.currency !== 'EUR' && `Kurs 1 EUR = ${num(t.fx_rate, 4, 6)} ${t.currency}`, dec(t.fee).gt(0) && `Gebühr ${eur(t.fee)}`, dec(t.tax).gt(0) && `Steuer ${eur(t.tax)}`, t.note && `„${t.note}“`].filter(Boolean).join(', ')

/** Wird erst beim Aufklappen geladen. */
export function ChangeLog() {
  const [open, setOpen] = useState(false), store = useStore(), d = useDepot()
  const q = useQuery({ queryKey: ['log'], queryFn: () => store.log(), enabled: open })
  // Über den Import: gleiche Kennung, deshalb kann dieselbe Buchung nicht doppelt zurückkommen.
  const restore = useSave<LogEntry>((s, e) => {
    const { id, security_id: _s, created_at: _c, updated_at: _u, import_ref, ...t } = e.before
    const keep = Object.fromEntries(Object.entries(t).filter(([k]) => k !== 'user_id')) as unknown as Omit<ImportPayload['transactions'][number], 'symbol' | 'import_ref'>
    return s.importData({ securities: [e.security], transactions: [{ ...keep, symbol: e.security.symbol, import_ref: import_ref ?? `tx:${id}` }] })
  }, 'Buchung wiederhergestellt')
  const where = (t: Transaction) => (d.depots.length > 1 && t.depot_id ? `, ${depotText(t, d.depots)}` : '')
  const back = (e: LogEntry) => d.every.some(t => t.id === e.transaction_id || t.import_ref === (e.before.import_ref ?? `tx:${e.transaction_id}`))
  return <details className="log" onToggle={e => setOpen(e.currentTarget.open)}><summary>Geänderte und gelöschte Buchungen</summary>
    {!open ? null : q.isPending ? <p className="quiet">Wird geladen …</p> : q.error ? <p className="error">{explain(q.error)} <button className="link" onClick={() => q.refetch()}>Erneut laden</button></p> : !q.data ? <p className="notice">{NOT_EXTENDED}</p>
      : !q.data.length ? <p className="hint">Noch keine Änderungen. Ab jetzt wird hier jede geänderte oder gelöschte Buchung mit ihren alten Werten festgehalten.</p>
        : <><ul className="entries">{q.data.map(e => <li key={e.id}><div><b>{e.action === 'delete' ? 'Gelöscht' : 'Geändert'}: {e.security.name}</b> <span className="quiet">{moment(e.at)}</span><p>{e.after && 'Vorher: '}{full(e.before)}{where(e.before)}</p>{e.after && <p>Nachher: {full(e.after)}{where(e.after)}</p>}</div>
          {e.action === 'delete' && <div className="row-actions">{back(e) ? <small className="quiet">Wieder vorhanden</small> : <button className="link" disabled={restore.isPending} onClick={() => restore.mutate(e)}>Wiederherstellen</button>}</div>}</li>)}</ul>{q.data.length === 200 && <p className="hint">Angezeigt werden die neuesten 200 Einträge.</p>}</>}</details>
}
