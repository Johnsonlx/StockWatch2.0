import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { moment } from '../core/format'
import { useStore } from '../data/hooks'
import { explain, NOT_EXTENDED } from '../data/store'
import { toast } from './basics'

export function ErrorLog() {
  const store = useStore(), qc = useQueryClient(), [open, setOpen] = useState(false), q = useQuery({ queryKey: ['errors'], queryFn: () => store.errors(), enabled: open })
  const clear = async () => { try { await store.clearErrors(); toast('Fehlerprotokoll geleert'); void qc.invalidateQueries({ queryKey: ['errors'] }) } catch (e) { toast(explain(e), 'error') } }
  return <section aria-labelledby="fehler"><h2 id="fehler">Version und Fehlerprotokoll</h2><p>StockWatch {__VERSION__}</p>
    <p className="hint">Tritt ein Programmfehler auf, speichert StockWatch Zeitpunkt, Bereich, Programmstelle und Browser, damit er behoben werden kann. Beträge, Aktiennamen und eigene Texte werden vorher entfernt. Nach 30 Tagen werden Einträge gelöscht.</p>
    <details className="log" onToggle={e => setOpen(e.currentTarget.open)}><summary>Einträge anzeigen</summary>{!open ? null : q.isPending ? <p className="quiet">Wird geladen …</p> : q.error ? <p className="error">{explain(q.error)}</p> : !q.data ? <p className="notice">{NOT_EXTENDED}</p> : q.data.length === 0 ? <p className="hint">Keine Fehler in den letzten 30 Tagen.</p> : <>
      <ul className="entries">{q.data.map(e => <li key={e.id}><div><b>{e.message}</b><p className="hint">{[e.page || 'Dashboard', `Version ${e.version}`, e.browser, e.place].filter(Boolean).join(', ')}</p></div><div className="r quiet">{moment(e.at)}</div></li>)}</ul><p className="actions"><button onClick={clear}>Protokoll leeren</button></p></>}</details></section>
}
