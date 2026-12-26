import { amount, money, num, qty } from '../core/format'
import type { Transaction } from '../core/types'

export function describe(t: Transaction): string {
  if (t.kind === 'split') return `1 zu ${num(t.ratio, 0, 6)}`
  if (t.kind === 'dividend') return amount(t.amount, t.currency)
  return `${qty(t.quantity)} × ${money(t.price, t.currency)}`
}
