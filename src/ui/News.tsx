import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { moment } from '../core/format'
import { mergeNews, NEWS_MAX, newsSymbols, type StockNews } from '../core/news'
import { useDepot, useStore } from '../data/hooks'
import { explain } from '../data/store'
import { toast } from './basics'

/** So lange gilt ein Abruf als aktuell, hier wie im Kursdienst. */
const FRESH = 600_000, STEP = 20
function useNews(symbols: string[]) {
  const store = useStore(), client = useQueryClient(), [busy, setBusy] = useState(false), q = useQuery({ queryKey: ['news', symbols], queryFn: () => store.news(symbols), enabled: symbols.length > 0, staleTime: FRESH, refetchInterval: FRESH, refetchOnWindowFocus: true })
  const reload = async () => { setBusy(true); try { client.setQueryData(['news', symbols], await store.news(symbols, true)) } catch (e) { toast(explain(e)) } finally { setBusy(false) } }
  return { q, reload, busy, list: useMemo(() => mergeNews(q.data?.news ?? {}), [q.data]) }
}
function useOwnNews() {
  const d = useDepot(), symbols = useMemo(() => newsSymbols(d.positions.map(p => ({ symbol: p.security.symbol, value: p.value?.toNumber() ?? null, held: p.ledger.quantity.gt(0), watched: p.security.watched }))), [d.positions])
  // Kurse ändern die Reihenfolge; für die Abfrage zählt nur, welche Aktien es sind.
  const key = [...symbols].sort().join(' ')
  return { ...useNews(useMemo(() => (key ? key.split(' ') : []), [key])), names: new Map(d.positions.map(p => [p.security.symbol, p.security.name])), count: symbols.length, loading: !d.depot.data }
}
function List({ list, names }: { list: readonly StockNews[]; names?: Map<string, string> }) {
  return <ul className="inbox news">{list.map(n => <li key={n.url}><small>{names && <b>{n.symbols.map(s => names.get(s) ?? s).join(', ')}</b>}<span>{[n.source, moment(n.at)].filter(Boolean).join(', ')}</span></small>
    <a href={n.url} target="_blank" rel="noopener noreferrer" title="Öffnet die Seite der Quelle">{n.title}</a></li>)}</ul>
}
/** Was statt der Liste zu sagen ist; null, wenn es Meldungen gibt */
function State({ q, empty }: { q: ReturnType<typeof useNews>['q']; empty: boolean }) {
  if (q.isPending) return <p className="quiet">News werden geladen …</p>
  if (q.error) return <p className="error">{explain(q.error)}</p>
  if (!q.data) return <p className="notice">News gibt es, sobald der Betreiber die Funktion „market“ in Supabase aktualisiert hat.</p>
  const failed = Object.keys(q.data.errors).length
  return <>{q.data.stale && <p className="notice">Die Quelle ist gerade nicht erreichbar. Du siehst den letzten bekannten Stand.</p>}
    {failed > 0 && <p className="notice">{empty ? 'Die Quelle für News ist gerade nicht erreichbar.' : `Für ${failed} ${failed === 1 ? 'Aktie' : 'Aktien'} konnten keine News geladen werden.`}</p>}
    {empty && !failed && <p className="placeholder">In den letzten 30 Tagen wurde keine passende Meldung gefunden.</p>}</>
}
/** Zeitpunkt des Abrufs und Knopf zum Nachladen */
function AsOf({ q, reload, busy }: Pick<ReturnType<typeof useNews>, 'q' | 'reload' | 'busy'>) {
  if (!q.data?.asOf) return null
  return <p className="hint as-of"><span>Abgerufen {moment(q.data.asOf)}, erneuert sich alle 10 Minuten.</span> <button className="link" disabled={busy} onClick={() => void reload()}>{busy ? 'Wird geladen …' : 'Jetzt aktualisieren'}</button></p>
}
/** Dashboard: die neuesten vier */
export function LatestNews() {
  const { q, reload, busy, list, names, count, loading } = useOwnNews()
  if (loading || !count) return null
  return <section aria-labelledby="news"><div className="bar-head"><h2 id="news">News zu deinen Aktien</h2><a href="#/nachrichten">Alle News</a></div><State q={q} empty={!list.length} />{list.length > 0 && <List list={list.slice(0, 4)} names={names} />}<AsOf q={q} reload={reload} busy={busy} /></section>
}
/** Aktienseite und Charts */
export function StockNewsSection({ symbol }: { symbol: string }) {
  const { q, reload, busy, list } = useNews(useMemo(() => [symbol], [symbol])), [all, setAll] = useState(false)
  return <section aria-labelledby="news"><h2 id="news">News</h2><State q={q} empty={!list.length} />{list.length > 0 && <List list={all ? list : list.slice(0, 5)} />}{!all && list.length > 5 && <p className="actions"><button onClick={() => setAll(true)}>Alle {list.length} anzeigen</button></p>}<AsOf q={q} reload={reload} busy={busy} /></section>
}
export function NewsPage() {
  const { q, reload, busy, list, names, count, loading } = useOwnNews(), [only, setOnly] = useState(''), [n, setN] = useState(STEP)
  const some = [...new Set(list.flatMap(x => x.symbols))].sort((a, b) => (names.get(a) ?? a).localeCompare(names.get(b) ?? b, 'de')), shown = only ? list.filter(x => x.symbols.includes(only)) : list
  return <section aria-label="News zu deinen Aktien">
    {!loading && !count ? <p className="placeholder">Erfasse eine Aktie oder setze eine auf die Watchlist, dann stehen hier ihre News.</p> : <>
      {some.length > 1 && <div className="field news-of"><label htmlFor="news-of">Aktie</label><select id="news-of" value={some.includes(only) ? only : ''} onChange={e => { setOnly(e.target.value); setN(STEP) }}><option value="">Alle Aktien</option>{some.map(s => <option key={s} value={s}>{names.get(s) ?? s}</option>)}</select></div>}
      <AsOf q={q} reload={reload} busy={busy} /><State q={q} empty={!list.length} />{shown.length > 0 && <List list={shown.slice(0, n)} names={names} />}
      {shown.length > n && <p className="actions"><button onClick={() => setN(n + STEP)}>Weitere anzeigen</button></p>}
      <p className="hint">Überschriften von Yahoo Finance, teils auf Englisch. Der Artikel öffnet sich bei der jeweiligen Quelle. StockWatch prüft die Inhalte nicht.{count === NEWS_MAX && ` Abgefragt werden höchstens ${NEWS_MAX} Aktien.`}</p></>}
  </section>
}
