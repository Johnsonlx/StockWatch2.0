import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import type { SecurityDraft } from '../core/types'
import { useDepot, useStore } from '../data/hooks'
import { useDebounced } from './basics'

type Row = SecurityDraft & { owned: boolean }
const SYMBOL = /^[A-Z0-9.^=-]{1,24}$/
const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/
/** Suche über eigene Papiere und Kursquelle; ein Symbol lässt sich immer auch von Hand übernehmen. */
export function SecuritySearch({ onPick, autoFocus }: { onPick: (s: SecurityDraft) => void; autoFocus?: boolean }) {
  const store = useStore(), { securities } = useDepot(), id = useId()
  const [q, setQ] = useState(''), [active, setActive] = useState(0), [busy, setBusy] = useState(false)
  const term = useDebounced(q.trim(), 300)
  const hits = useQuery({ queryKey: ['search', term], queryFn: () => store.search(term), enabled: term.length >= 2, staleTime: 600_000, retry: 0 })
  const low = q.trim().toLowerCase(), upper = q.trim().toUpperCase()
  const own: Row[] = low ? securities.filter(s => (s.symbol + ' ' + s.name).toLowerCase().includes(low)).slice(0, 4).map(s => ({ ...s, owned: true })) : []
  const found: Row[] = (term === q.trim() ? hits.data ?? [] : []).filter(h => !own.some(o => o.symbol === h.symbol)).map(h => ({ symbol: h.symbol, name: h.name, exchange: h.exchange, currency: '', owned: false }))
  const rows = [...own, ...found]
  // Erst anbieten, wenn die Suche fertig ist, sonst wird aus „Apple“ versehentlich das Symbol APPLE.
  const settled = term === q.trim() && !hits.isFetching
  const manual = low.length > 0 && (settled || low.length < 2) && SYMBOL.test(upper) && !ISIN.test(upper) && !rows.some(r => r.symbol === upper)
  if (manual) rows.push({ symbol: upper, name: upper, exchange: '', currency: '', owned: false })

  async function pick(r: Row) {
    if (r.owned) return onPick({ symbol: r.symbol, name: r.name, currency: r.currency, exchange: r.exchange })
    setBusy(true)
    // Handelswährung kommt von der Kursquelle; gelingt das nicht, muss sie von Hand gewählt werden.
    const quote = await store.quotes([r.symbol]).then(x => x.quotes[r.symbol], () => undefined)
    setBusy(false)
    onPick({ symbol: r.symbol, name: r.name === r.symbol ? quote?.name ?? r.name : r.name, exchange: r.exchange || quote?.exchange || '', currency: quote?.currency ?? '' })
  }
  return (
    <div className="field">
      <label htmlFor={id}>Aktie oder ETF</label>
      <input id={id} role="combobox" aria-expanded={rows.length > 0} aria-controls={id + 'l'} aria-activedescendant={rows.length ? `${id}-${active}` : undefined} autoComplete="off" autoFocus={autoFocus}
        placeholder="Name, Symbol oder ISIN" value={q} disabled={busy}
        onChange={e => { setQ(e.target.value); setActive(0) }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, rows.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)) }
          else if (e.key === 'Enter') { e.preventDefault(); const r = rows[active]; if (r) void pick(r) }
        }} />
      {rows.length > 0 && <ul id={id + 'l'} role="listbox" className="hits">{rows.map((r, i) => (
        <li key={r.symbol} id={`${id}-${i}`} role="option" aria-selected={i === active} onClick={() => !busy && pick(r)}>
          <b>{r.symbol}</b> <span>{manual && i === rows.length - 1 ? 'Symbol so übernehmen' : r.name}</span> <small>{r.owned ? 'vorhanden' : r.exchange}</small></li>))}</ul>}
      <p className="hint">{busy ? 'Handelswährung wird ermittelt …' : hits.isFetching ? 'Suche läuft …' : term.length >= 2 && hits.data?.length === 0 && !own.length && ISIN.test(upper) ? 'Zu dieser ISIN kennt die Kursquelle nichts. Bitte nach dem Namen suchen.' : hits.error ? 'Suche nicht erreichbar. Das Symbol lässt sich trotzdem übernehmen.' : 'Es zählt das Börsensymbol, nicht die WKN: SAP.DE für Xetra, AAPL für die USA.'}</p>
    </div>)
}
