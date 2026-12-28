/** Zielgewichte: Abweichung vom Ziel und Verteilung eines Betrags ohne Verkäufe. Rechenhilfe, keine Empfehlung. */
import { dec, type Dec } from './ledger'
import type { Security } from './types'
import type { Position } from './valuation'

export interface TargetRow { position: Position; value: Dec; share: number; target: Dec | null; /** Anteil minus Ziel in Prozentpunkten */ diff: number | null }
export const targetSum = (securities: readonly Pick<Security, 'target_weight'>[]): Dec => securities.reduce<Dec>((s, x) => s.add(dec(x.target_weight)), dec(0))
/** Offene Positionen und beobachtete Aktien mit Ziel. null, solange ein Kurs fehlt: Jeder Anteil wäre sonst falsch. */
export function targetRows(positions: Position[]): TargetRow[] | null {
  const used = positions.filter(p => p.ledger.quantity.gt(0) || p.security.target_weight !== null)
  if (used.some(p => !p.value)) return null
  const total = used.reduce<Dec>((s, p) => s.add(p.value!), dec(0))
  return used.map(position => {
    const value = position.value!, share = total.gt(0) ? value.div(total).mul(100).toNumber() : 0, target = position.security.target_weight === null ? null : dec(position.security.target_weight)
    return { position, value, share, target, diff: target && dec(share).sub(target).toDecimalPlaces(8).toNumber() }
  }).sort((a, b) => b.value.cmp(a.value) || a.position.security.name.localeCompare(b.position.security.name, 'de'))
}

export interface Item { id: string; value: Dec; /** Kurs je Stück in EUR */ price: Dec | null; target: Dec | null }
export interface Buy { id: string; amount: Dec; quantity: Dec | null }
export interface Distribution { buys: Buy[]; rest: Dec; /** Anteil danach in %, nicht verteiltes Geld zählt zur Summe */ after: Record<string, number> }
/**
 * Verteilt `money` so, dass die Summe der quadrierten Abstände zum Soll möglichst klein wird:
 * Soll = Ziel x (Bestand + Betrag), Lücke = Soll - Wert. Reicht das Geld nicht, werden alle Lücken um denselben
 * Betrag gekürzt; wer dabei auf null fällt, bekommt nichts. Ohne Ziel gibt es kein Geld.
 */
export function distribute(items: Item[], money: Dec, whole: boolean): Distribution {
  const total = items.reduce<Dec>((s, x) => s.add(x.value), money)
  const gaps = items.filter(x => x.target).map(x => ({ x, gap: x.target!.div(100).mul(total).sub(x.value) })).filter(g => g.gap.gt(0)).sort((a, b) => b.gap.cmp(a.gap))
  const need = gaps.reduce<Dec>((s, g) => s.add(g.gap), dec(0))
  let cut = dec(0), n = gaps.length
  if (need.gt(money)) for (let sum = need; n > 0; n--) { cut = sum.sub(money).div(n); if (gaps[n - 1]!.gap.gt(cut)) break; sum = sum.sub(gaps[n - 1]!.gap) }
  const list = gaps.map(g => ({ ...g, amount: g.gap.gt(cut) ? g.gap.sub(cut) : dec(0), pieces: dec(0) }))
  let rest: Dec
  if (whole) {
    for (const l of list) { l.pieces = l.x.price?.gt(0) ? l.amount.div(l.x.price).floor() : dec(0); l.amount = l.pieces.mul(l.x.price ?? 0) }
    rest = list.reduce<Dec>((s, l) => s.sub(l.amount), money)
    // Vom Übrigen jeweils das Stück, das dem Ziel am meisten hilft. Ein Stück hilft, solange die Lücke größer ist als sein halber Preis.
    for (;;) {
      let best: (typeof list)[number] | null = null, gain = dec(0)
      for (const l of list) { const price = l.x.price; if (!price?.gt(0) || price.gt(rest)) continue; const g = l.gap.sub(l.amount).mul(2).sub(price).mul(price); if (g.gt(gain)) { best = l; gain = g } }
      if (!best) break
      best.pieces = best.pieces.add(1); best.amount = best.amount.add(best.x.price!); rest = rest.sub(best.x.price!)
    }
  } else {
    // Auf Cent abrunden und die übrigen Cent von oben verteilen, damit die Summe genau stimmt.
    const goal = need.gt(money) ? money : need.toDecimalPlaces(2, 1)
    for (const l of list) l.amount = l.amount.toDecimalPlaces(2, 1)
    let cents = goal.sub(list.reduce<Dec>((s, l) => s.add(l.amount), dec(0)))
    for (const l of list) if (cents.gte(0.01) && l.amount.gt(0)) { l.amount = l.amount.add(0.01); cents = cents.sub(0.01) }
    rest = list.reduce<Dec>((s, l) => s.sub(l.amount), money)
  }
  const bought = new Map(list.map(l => [l.x.id, l.amount]))
  return {
    rest, after: Object.fromEntries(items.map(x => [x.id, total.gt(0) ? x.value.add(bought.get(x.id) ?? 0).div(total).mul(100).toNumber() : 0])),
    buys: items.flatMap(x => { const l = list.find(y => y.x.id === x.id); return l?.amount.gt(0) ? [{ id: x.id, amount: l.amount, quantity: whole ? l.pieces : x.price?.gt(0) ? l.amount.div(x.price) : null }] : [] }),
  }
}
