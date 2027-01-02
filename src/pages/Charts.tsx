import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { money, tone } from '../core/format'
import { marketName, unitOf, viewOnly } from '../core/markets'
import type { SecurityDraft } from '../core/types'
import { useDepot, useSave, useStore } from '../data/hooks'
import { explain } from '../data/store'
import { Loading, Percent, QuoteAge } from '../ui/basics'
import { go, useRoute } from '../ui/route'
import { Scroller } from '../ui/Scroller'
import { SecuritySearch } from '../ui/SecuritySearch'
import { StockNewsSection } from '../ui/News'
import { StockChart } from '../ui/StockChart'
import { TransactionForm } from '../ui/TransactionForm'

const KEY = 'stockwatch.charts', VALID = /^[A-Z0-9.^=-]{1,24}$/
type Seen = { symbol: string; name: string }
const readSeen = (): Seen[] => { try { const x = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(x) ? x.filter(s => VALID.test(s?.symbol) && typeof s.name === 'string').slice(0, 8) : [] } catch { return [] } }
export const chartPath = (symbol: string) => `charts/${encodeURIComponent(symbol)}`

/** Chart jeder Aktie der Kursquelle. Nichts wird gespeichert, bis der Nutzer beobachtet, kauft oder einen Alarm anlegt. */
export function Charts({ id }: { id?: string | undefined }) {
  const route = useRoute(), d = useDepot(), store = useStore(), [seen, setSeen] = useState(readSeen), [buying, setBuying] = useState(false)
  const owned = d.positions.filter(p => p.ledger.quantity.gt(0)).sort((a, b) => Number(b.value ?? 0) - Number(a.value ?? 0)), watched = d.positions.filter(p => p.security.watched && !p.ledger.quantity.gt(0))
  const wanted = (id ?? '').toUpperCase(), symbol = VALID.test(wanted) ? wanted : id ? '' : seen[0]?.symbol ?? owned[0]?.security.symbol ?? watched[0]?.security.symbol ?? ''
  const position = d.positions.find(p => p.security.symbol === symbol)
  const q = useQuery({ queryKey: ['quote1', symbol], queryFn: () => store.quotes([symbol]), enabled: !!symbol && !!d.depot.data && !position, staleTime: 60_000, refetchInterval: 120_000 })
  const quote = position ? position.quote : q.data?.quotes[symbol] ?? null
  const name = position?.security.name ?? marketName(symbol) ?? (quote && quote.name !== symbol ? quote.name : undefined) ?? seen.find(s => s.symbol === symbol)?.name ?? symbol
  const security = useMemo<SecurityDraft>(() => ({ symbol, name, currency: position?.security.currency ?? quote?.currency ?? '', exchange: position?.security.exchange || quote?.exchange || '' }), [symbol, name, position, quote])
  const known = !!quote || !!position
  useEffect(() => {
    if (!symbol || !known) return
    setSeen(old => { const next = [{ symbol, name }, ...old.filter(s => s.symbol !== symbol)].slice(0, 8); try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* nur Komfort */ } return next })
  }, [symbol, name, known])
  const watch = useSave<boolean>((s, on) => (position ? s.updateSecurity(position.security.id, { watched: on }) : s.addSecurity({ ...security, watched: true })), on => (on ? `${symbol} auf der Watchlist` : `${symbol} von der Watchlist entfernt`))
  if (!d.depot.data) return <Loading d={d} />
  const pricing = position ? d.pricing : q.isPending, dayPct = position ? position.dayPct : quote?.previousClose ? (quote.price / quote.previousClose - 1) * 100 : null
  const recent = seen.filter(s => !owned.some(p => p.security.symbol === s.symbol) && !watched.some(p => p.security.symbol === s.symbol))
  const group = (label: string, rows: Seen[]) => rows.length > 0 && <div className="switch" role="group" aria-label={label}><span className="quiet">{label}</span><Scroller active={symbol}>{rows.map(s => <a key={s.symbol} href={`#/${chartPath(s.symbol)}`} aria-current={s.symbol === symbol ? 'true' : undefined} title={`${s.name}, ${s.symbol}`}><span>{s.name}</span></a>)}</Scroller></div>
  const draftOf = (p: (typeof owned)[number]): Seen => ({ symbol: p.security.symbol, name: p.security.name })
  return (
    <>
      <h1>Charts</h1>
      <div className="chart-search"><SecuritySearch key={symbol} onPick={s => { setSeen(o => [{ symbol: s.symbol, name: s.name }, ...o.filter(x => x.symbol !== s.symbol)]); go(chartPath(s.symbol)) }} /></div>
      <div className="switches">{group('Depot', owned.map(draftOf))}{group('Watchlist', watched.map(draftOf))}{group('Zuletzt angesehen', recent)}</div>
      {!symbol ? <p className="placeholder">{id ? `„${id}“ ist kein gültiges Börsensymbol.` : 'Suche eine Aktie oder einen ETF. Du musst nichts gekauft oder vorgemerkt haben.'}</p> : <>
        <section className="chart-title" aria-label={name}><div><h2>{name}</h2><p className="quiet">{[symbol, security.exchange].filter(Boolean).join(', ')}</p>
          {quote ? <><p className="big">{money(quote.price, unitOf(symbol, quote.currency))}</p><p>{quote.previousClose != null && <b className={tone(quote.price - quote.previousClose)}>{quote.price > quote.previousClose ? '+' : ''}{money(quote.price - quote.previousClose, unitOf(symbol, quote.currency))} </b>}<Percent v={dayPct} /> <span className="quiet">zum Vortag</span></p><p><QuoteAge q={quote} /></p></> : pricing ? <p className="quiet">Kurs wird geladen …</p>
            : <p className="notice">{q.error ? explain(q.error) : `Für ${symbol} liefert die Kursquelle gerade keinen Kurs.`} <button className="link" onClick={() => { void (position ? d.quotes.refetch() : q.refetch()) }}>Erneut laden</button></p>}</div>
          {(known || pricing) && !viewOnly(symbol) && <p className="actions"><button disabled={!security.currency || watch.isPending} onClick={() => watch.mutate(!position?.security.watched)}>{position?.security.watched ? 'Von der Watchlist entfernen' : 'Zur Watchlist'}</button>
            <button disabled={!security.currency} onClick={() => setBuying(true)}>Kauf erfassen</button>{position && <a className="button" href={`#/aktie/${position.security.id}`}>{position.transactions.length > 0 ? 'Bestand und Buchungen' : 'Ziele und Notiz'}</a>}</p>}</section>
        <section aria-labelledby="kurs"><h2 id="kurs">Kursverlauf</h2><StockChart security={security} position={position} quote={quote} today={d.today} open={(([, , third, alarm]) => (third === 'alarm' ? alarm ?? 'neu' : undefined))(route)} /></section>{!viewOnly(symbol) && <StockNewsSection symbol={symbol} />}</>}
      {buying && <TransactionForm preset={{ security, kind: 'buy' }} onClose={() => setBuying(false)} />}
    </>)
}
