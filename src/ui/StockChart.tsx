import { useMemo, useState } from 'react'
import { viewOnly } from '../core/markets'
import type { Quote, SecurityDraft } from '../core/types'
import type { Position } from '../core/valuation'
import { useExtras } from '../data/hooks'
import { ALERT_NAMES, AlertForm } from './AlertForm'
import type { ChartLine, Mark } from './charts'
import { describe } from './describe'
import { PriceChart } from './PriceChart'
import { KINDS } from './TransactionForm'

/**
 * Der eine Aktienchart der Anwendung: im Reiter Charts und auf der Seite jeder Aktie.
 * Funktioniert ohne Bestand; Käufe, Verkäufe, Kaufwert, Ziele und Alarme kommen dazu, wenn es sie gibt.
 */
export function StockChart({ security, position, quote, today }: { security: SecurityDraft; position?: Position | undefined; quote: Quote | null | undefined; today: string }) {
  const extras = useExtras(), [alarm, setAlarm] = useState<number | null>(null)
  const marks = useMemo<Mark[]>(() => (position?.transactions ?? []).filter(t => t.kind === 'buy' || t.kind === 'sell').map(t => ({ date: t.trade_date, kind: t.kind as 'buy' | 'sell', text: `${KINDS[t.kind]}: ${describe(t)}` })), [position])
  const l = position?.ledger, cost = l?.quantity.gt(0) && l.lots.every(x => x.currency === 'EUR') ? Number(l.cost.div(l.quantity)) : null
  const lines = useMemo<ChartLine[]>(() => {
    const s = position?.security; if (!s) return []
    const own = (extras.data?.alerts ?? []).filter(a => a.security_id === s.id && a.enabled && !a.triggered_at && a.price).map(a => ({ value: Number(a.price), name: `Alarm: ${ALERT_NAMES[a.kind]}` }))
    return [...(s.buy_target ? [{ value: Number(s.buy_target), name: 'Kauflimit', tone: 'buy' as const }] : []), ...(s.sell_target ? [{ value: Number(s.sell_target), name: 'Verkaufsziel', tone: 'sell' as const }] : []), ...own]
  }, [position, extras.data])
  return <>
    <PriceChart symbol={security.symbol} name={security.name} today={today} quote={quote} marks={marks} cost={cost} lines={lines} onAlarm={extras.data && !viewOnly(security.symbol) ? setAlarm : undefined} />
    {alarm != null && <AlertForm security={position?.security.id} draft={security} price={alarm} current={quote} onClose={() => setAlarm(null)} />}
  </>
}
