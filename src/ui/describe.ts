import { amount, money, num, qty } from '../core/format'
import type { DepotInfo, Transaction } from '../core/types'

export function describe(t: Transaction): string {
  if (t.kind === 'split') return `1 zu ${num(t.ratio, 0, 6)}`
  if (t.kind === 'dividend') return amount(t.amount, t.currency)
  if (t.kind === 'transfer') return `${qty(t.quantity)} Stück`
  return `${qty(t.quantity)} × ${money(t.price, t.currency)}`
}

/** „Hauptdepot“ oder „Hauptdepot → Zweitdepot“; ein Split gilt für alle */
export function depotText(t: Pick<Transaction, 'kind' | 'depot_id' | 'to_depot_id'>, depots: readonly DepotInfo[]): string {
  const name = (id: string | null) => depots.find(d => d.id === id)?.name ?? 'unbekanntes Depot'
  return t.kind === 'split' ? 'alle Depots' : t.kind === 'transfer' ? `${name(t.depot_id)} → ${name(t.to_depot_id)}` : name(t.depot_id)
}
