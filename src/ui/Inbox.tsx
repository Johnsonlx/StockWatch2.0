import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { amount, count, day, moment } from '../core/format'
import { inbox, INBOX_DAYS, isNew, unread, type Message } from '../core/inbox'
import { useDepot, useExtras, useStore } from '../data/hooks'
import { explain } from '../data/store'
import { Icon } from './basics'
import { NewsPage } from './News'
import { Subnav } from './Subnav'
import { usePageTitle } from './title'

/** Nur dieses Gerät merkt sich, wann zuletzt gelesen wurde. */
const KEY = 'stockwatch.gelesen', watchers = new Set<() => void>()
let memory: string | null = null
const seenAt = () => { try { return localStorage.getItem(KEY) ?? memory } catch { return memory } }
const markSeen = () => { memory = new Date().toISOString(); try { localStorage.setItem(KEY, memory) } catch { /* gilt nur für diese Sitzung */ } watchers.forEach(f => f()) }
const useSeen = () => useSyncExternalStore(f => { watchers.add(f); return () => { watchers.delete(f) } }, seenAt)

function useInbox(all: boolean) {
  const d = useDepot(), x = useExtras(), store = useStore()
  const log = useQuery({ queryKey: ['alert-log'], queryFn: () => store.alertLog(), staleTime: 60_000, refetchInterval: 120_000 })
  const safety = useQuery({ queryKey: ['safety'], queryFn: () => store.safety(), enabled: all, staleTime: 300_000 })
  const ready = !!d.depot.data && !x.isPending && !log.isPending && (!all || !safety.isPending)
  const list = useMemo(() => {
    const shut = new Set(d.depots.filter(p => p.archived).map(p => p.id))
    return inbox({ now: new Date().toISOString(), events: log.data?.events ?? [], alerts: x.data?.alerts ?? [], securities: d.securities, transactions: d.transactions, plans: d.plans.filter(p => !shut.has(p.depot_id)), runs: d.runs, backups: safety.data?.backups ?? [] })
  }, [d.depots, d.securities, d.transactions, d.plans, d.runs, log.data, x.data, safety.data])
  return { list, ready, error: log.error ?? (all ? safety.error : null) }
}
const now = () => new Date().toISOString()

/** Zeichen in der Kopfleiste mit der Zahl der ungelesenen Nachrichten */
export function InboxLink({ here }: { here: boolean }) {
  const { list, ready } = useInbox(false), seen = useSeen(), n = ready ? unread(list, seen, now()) : 0
  return <a className="icon inbox-link" href={`#/nachrichten${n ? '/depot' : ''}`} title="Nachrichten" aria-label={n ? `Nachrichten, ${n} ungelesen` : 'Nachrichten'} aria-current={here ? 'page' : undefined}><Icon name="inbox" />{n > 0 && <i aria-hidden="true">{n > 9 ? '9+' : n}</i>}</a>
}
const List = ({ list, seen }: { list: readonly Message[]; seen: string | null }) => <ul className="inbox">{list.map(m => { const fresh = isNew(m, seen, now()); return <li key={m.id} className={fresh ? 'new' : undefined}>
  <small>{m.kind}, {m.at.length > 10 ? moment(m.at) : day(m.at)}{fresh && <b> Neu</b>}</small><a href={`#/${m.to}`}>{m.text}{m.amount && ` ${amount(m.amount.value, m.amount.currency)} vor Steuern.`}</a></li> })}</ul>
const EMPTY = 'Noch keine Ereignisse. Hier erscheinen ausgelöste Kursalarme, fällige Sparpläne, gebuchte Dividenden und automatische Sicherungen.'

/** Die neuesten drei auf dem Dashboard */
export function LatestMessages() {
  const { list, ready, error } = useInbox(true), seen = useSeen()
  if (!ready) return null
  return <section aria-labelledby="neues"><div className="bar-head"><h2 id="neues">Aus deinem Depot</h2><a href="#/nachrichten/depot">Alle Ereignisse</a></div>
    {error ? <p className="error">{explain(error)}</p> : list.length ? <List list={list.slice(0, 3)} seen={seen} /> : <p className="placeholder">{EMPTY}</p>}</section>
}
export function Inbox({ tab = '' }: { tab?: string | undefined }) {
  return <><h1>Nachrichten</h1><Subnav label="Nachrichten" tabs={[['', 'Aktien-News'], ['depot', 'Aus deinem Depot']]} tab={tab} base="nachrichten" />{tab === 'depot' ? <Events /> : <NewsPage />}</>
}
function Events() {
  usePageTitle('Ereignisse im Depot')
  const { list, ready, error } = useInbox(true), [before] = useState(seenAt), n = ready ? unread(list, before, now()) : 0
  // Öffnen heißt gelesen. Die Hervorhebung bleibt, bis man die Seite verlässt.
  useEffect(() => { if (ready && !error) markSeen() }, [ready, error, list.length])
  return <section aria-label="Aus deinem Depot">
    {error && <p className="error">{explain(error)}</p>}
    {!ready ? <p className="quiet">Wird geladen …</p> : list.length ? <><p className="hint">{n ? count(n, 'neues Ereignis', 'neue Ereignisse') : 'Nichts Neues seit deinem letzten Besuch'}. Angezeigt werden Ereignisse der letzten {INBOX_DAYS} Tage.</p><List list={list} seen={before} /></> : !error && <p className="placeholder">{EMPTY}</p>}
  </section>
}
