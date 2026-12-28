import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { moment } from '../core/format'
import { useDepot, useStore } from '../data/hooks'
import { explain, NOT_EXTENDED } from '../data/store'

const SOURCES = [['Yahoo', 'Kurse, Verlauf und Suche'], ['Finnhub', 'Ersatz und Land für US-Aktien, nur mit eigenem Schlüssel'], ['EZB', 'Umrechnungskurse, über Frankfurter']] as const
/** Zustand der Kursquellen, wie ihn der Kursdienst zuletzt gemeldet hat. */
export function Sources() {
  const store = useStore(), q = useQuery({ queryKey: ['safety'], queryFn: () => store.safety(), refetchInterval: 60_000 })
  // Nach jedem Kursabruf steht der neue Zustand bereit.
  const { quotes } = useDepot(), { refetch } = q, at = quotes.dataUpdatedAt + quotes.errorUpdatedAt
  useEffect(() => { if (at) void refetch() }, [at, refetch])
  return <section aria-labelledby="quellen"><h2 id="quellen">Kursquellen</h2>
    {q.error ? <p className="error">{explain(q.error)}</p> : q.isPending ? <p className="quiet">Wird geladen …</p> : !q.data ? <p className="notice">{NOT_EXTENDED}</p> : <>
      <ul className="entries">{SOURCES.map(([k, what]) => { const s = q.data!.sources.find(x => x.source === k), bad = !!s?.last_error_at && (!s.last_ok || Date.parse(s.last_error_at) > Date.parse(s.last_ok)); return <li key={k}>
        <div><b>{k}</b> <span className="quiet">{what}</span>{s ? <><p>Letzter Abruf: {s.last_ok ? moment(s.last_ok) : 'noch keiner erfolgreich'}</p>{s.last_error_at && <p className={bad ? 'error' : 'quiet'}>Letzter Fehler: {moment(s.last_error_at)}, {s.last_error}</p>}</> : <p className="quiet">Noch nicht abgefragt</p>}</div>
        <div className="r">{s && <b className={bad ? 'neg' : 'pos'}>{bad ? 'Gestört' : 'In Ordnung'}</b>}</div></li> })}</ul>
      <p className="hint">Abgefragt wird nur, während StockWatch offen ist oder Alarme geprüft werden. Fällt eine Quelle aus, bleibt der letzte Kurs mit seinem Datum stehen und ist als veraltet markiert.</p></>}
  </section>
}
