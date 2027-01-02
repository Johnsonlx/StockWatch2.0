import { Subnav } from '../ui/Subnav'
import { useMemo, useState } from 'react'
import { alertLimit, alertState } from '../core/alerts'
import { money, pct } from '../core/format'
import type { Security, SecurityDraft } from '../core/types'
import { useDepot, useExtras, useSave, useYear } from '../data/hooks'
import { Dialog, Loading, Percent, QuoteAge, Value } from '../ui/basics'
import { Ruler } from '../ui/Ruler'
import { SecuritySearch } from '../ui/SecuritySearch'
import { Alerts } from './Alerts'
import { chartPath } from './Charts'
import { TransactionForm } from '../ui/TransactionForm'

export function Watchlist({ tab = '' }: { tab?: string }) {
  return <><Subnav small label="Watchlist und Alarme" tabs={[['', 'Watchlist'], ['alarme', 'Kursalarme']]} tab={tab} base="watchlist" />{tab === 'alarme' ? <Alerts /> : <Watched />}</>
}
function Watched() {
  const d = useDepot(), [adding, setAdding] = useState(false), [buying, setBuying] = useState<Security | null>(null), [pending, setPending] = useState<SecurityDraft | null>(null)
  const add = useSave<SecurityDraft>((s, x) => s.addSecurity({ ...x, watched: true }), x => `${x.symbol} beobachtet`)
  const remove = useSave<{ s: Security; booked: boolean }>((st, x) => (x.booked || x.s.note || x.s.sell_target ? st.updateSecurity(x.s.id, { watched: false }) : st.deleteSecurity(x.s.id)), x => `${x.s.symbol} von der Watchlist entfernt`)
  const pick = (s: SecurityDraft) => { if (!s.currency) return setPending(s); add.mutate(s, { onSuccess: () => { setAdding(false); setPending(null) } }) }
  const extras = useExtras(), symbols = useMemo(() => d.securities.filter(s => s.watched).map(s => s.symbol), [d.securities]), year = useYear(symbols, d.today)
  if (!d.depot.data) return <Loading d={d} />
  const rows = d.positions.filter(p => p.security.watched).sort((a, b) => a.security.name.localeCompare(b.security.name, 'de'))
  return (
    <>
      <div className="bar-head"><h1>Watchlist</h1><button onClick={() => setAdding(true)}>Aktie beobachten</button></div>
      {rows.length === 0 ? <div className="empty"><p>Hier stehen Aktien, die dich interessieren, unabhängig von deinem Bestand.</p><button className="primary" onClick={() => setAdding(true)}>Erste Aktie beobachten</button></div> :
        <ul className="entries watch">{rows.map(p => { const s = p.security, q = p.quote, lim = s.buy_target && q ? (Number(s.buy_target) / q.price - 1) * 100 : null; return <li key={s.id}>
          <div><a href={`#/aktie/${s.id}`}><b>{s.name}</b></a> <span className="quiet">{s.symbol}</span>{p.ledger.quantity.gt(0) && <em className="tag">im Depot</em>}{p.buyTargetHit && <em className="tag good">Kauflimit erreicht</em>}
            {s.buy_target ? <p><span className="goal">Kauflimit</span> {money(s.buy_target, s.currency)}{lim != null && !p.buyTargetHit && <span className="quiet">, dafür müsste der Kurs um {pct(-lim)} nachgeben</span>}</p> : <p className="hint"><a href={`#/aktie/${s.id}`}>Kauflimit oder Notiz hinterlegen</a></p>}{s.sell_target && <p><span className="goal sell">Verkaufsziel</span> {money(s.sell_target, s.currency)}</p>}{s.note && <p className="hint">{s.note}</p>}</div>
          <Ruler symbol={s.symbol} name={s.name} history={year.data?.history[s.symbol]} quote={q} today={d.today} alerts={(extras.data?.alerts ?? []).filter(a => a.security_id === s.id && alertState(a) === 'active').map(a => ({ kind: a.kind, limit: Number(alertLimit(a, s)) }))} />
          <div className="r"><b>{q ? money(q.price, q.currency) : <Value v={null} pricing={d.pricing} />}</b><p><Percent v={p.dayPct} /></p></div>
          <div className="row-actions"><small><QuoteAge q={q} /></small><a href={`#/${chartPath(s.symbol)}`}>Chart</a><button className="link" onClick={() => setBuying(s)}>Kauf erfassen</button><button className="link" onClick={() => remove.mutate({ s, booked: p.transactions.length > 0 })}>Entfernen</button></div></li> })}</ul>}
      {adding && <Dialog title="Aktie beobachten" onClose={() => { setAdding(false); setPending(null) }}><div className="dialog-body tall">{pending
        ? <div className="field"><label htmlFor="wcur">Handelswährung von {pending.symbol}</label><select id="wcur" defaultValue="" onChange={e => pick({ ...pending, currency: e.target.value })}><option value="" disabled>Bitte wählen</option>{['EUR', 'USD', 'GBP', 'CHF', 'DKK', 'SEK', 'NOK', 'CAD', 'JPY'].map(c => <option key={c}>{c}</option>)}</select><p className="hint">Die Kursquelle hat dazu nichts geliefert.</p></div>
        : <SecuritySearch autoFocus onPick={pick} />}</div></Dialog>}
      {buying && <TransactionForm preset={{ security: buying, kind: 'buy' }} onClose={() => setBuying(null)} />}
    </>)
}
