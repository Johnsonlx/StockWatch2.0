/** Aufteilung des Depots, Konzentrationshinweise und Tagesbewegungen. */
import { ASSETS, countryName, SECTORS, type Classes } from './classify'
import { dec, type Dec } from './ledger'
import type { Security } from './types'
import type { Position } from './valuation'

export type Basis = 'value' | 'cost'
export interface Slice { key: string; name: string; symbol: string | null; amount: Dec; share: number; /** nur bei Branche, Land und Anlageklasse */ members?: { id: string; name: string; symbol: string }[] }
export interface Allocation { securities: Slice[]; currencies: Slice[]; sectors: Slice[]; countries: Slice[]; assets: Slice[]; total: Dec; /** ohne Kurs, deshalb nicht enthalten */ missing: string[] }

const slices = (rows: Omit<Slice, 'share'>[], total: Dec): Slice[] =>
  rows.map(r => ({ ...r, share: total.gt(0) ? r.amount.div(total).mul(100).toNumber() : 0 })).sort((a, b) => b.amount.cmp(a.amount) || a.name.localeCompare(b.name, 'de'))

/** Alle Beträge in EUR, also bereits mit dem aktuellen Wechselkurs vergleichbar gemacht. */
export function allocation(positions: Position[], basis: Basis, classOf: (s: Security) => Classes = () => ({ sector: null, country: null, asset: null })): Allocation {
  const open = positions.filter(p => p.ledger.quantity.gt(0))
  const used = basis === 'value' ? open.filter(p => p.value) : open
  const of = (p: Position) => (basis === 'value' ? p.value! : p.ledger.cost)
  const total = used.reduce<Dec>((s, p) => s.add(of(p)), dec(0))
  const byCurrency = new Map<string, Dec>()
  for (const p of used) { const c = p.quote?.currency ?? p.security.currency; byCurrency.set(c, (byCurrency.get(c) ?? dec(0)).add(of(p))) }
  /** offen bleibt sichtbar offen, statt in einer anderen Gruppe zu verschwinden */
  const group = (kind: keyof Classes, name: (k: string) => string): Slice[] => {
    const g = new Map<string, Omit<Slice, 'share'> & { members: NonNullable<Slice['members']> }>()
    for (const p of [...used].sort((a, b) => of(b).cmp(of(a)) || a.security.name.localeCompare(b.security.name, 'de'))) {
      const key = classOf(p.security)[kind] ?? '', { id, name: title, symbol } = p.security
      const x = g.get(key) ?? { key, name: key ? name(key) : 'nicht zugeordnet', symbol: null, amount: dec(0), members: [] }
      g.set(key, { ...x, amount: x.amount.add(of(p)), members: [...x.members, { id, name: title, symbol }] })
    }
    return slices([...g.values()], total)
  }
  return {
    sectors: group('sector', k => SECTORS[k] ?? k), countries: group('country', countryName), assets: group('asset', k => ASSETS[k] ?? k),
    total, missing: open.filter(p => !used.includes(p)).map(p => p.security.symbol),
    securities: slices(used.map(p => ({ key: p.security.id, name: p.security.name, symbol: p.security.symbol, amount: of(p) })), total),
    currencies: slices([...byCurrency].map(([c, amount]) => ({ key: c, name: c, symbol: null, amount })), total),
  }
}

/** Orientierungswerte, keine Anlageregeln. Sie stehen so auch in der Oberfläche. */
export const LIMITS = { high: 25, raised: 15, top3: 60, foreign: 50 }
export type Level = 'high' | 'raised' | null
export const levelOf = (share: number): Level => (share >= LIMITS.high ? 'high' : share >= LIMITS.raised ? 'raised' : null)
export interface Concentration { top3: number; /** Kehrwert des Herfindahl-Index: so viele gleich große Positionen hätten dieselbe Streuung */ effective: number; notes: string[] }
export function concentration(a: Allocation): Concentration {
  const s = a.securities, top3 = s.slice(0, 3).reduce((x, y) => x + y.share, 0)
  const hhi = s.reduce((x, y) => x + (y.share / 100) ** 2, 0)
  const notes: string[] = [], list = (x: Slice[]) => x.map(y => `${y.name} (${Math.round(y.share)}\u00a0%)`).join(', ')
  const high = s.filter(x => levelOf(x.share) === 'high'), raised = s.filter(x => levelOf(x.share) === 'raised')
  if (high.length) notes.push(`Ab ${LIMITS.high}\u00a0% des Depots: ${list(high)}. Ein Kurseinbruch dort trifft das ganze Depot spürbar.`)
  if (raised.length) notes.push(`Ab ${LIMITS.raised}\u00a0% des Depots: ${list(raised)}.`)
  if (s.length > 5 && top3 >= LIMITS.top3) notes.push(`Die drei größten Positionen machen ${Math.round(top3)}\u00a0% aus.`)
  for (const c of a.currencies) if (c.key !== 'EUR' && c.share >= LIMITS.foreign) notes.push(`${Math.round(c.share)}\u00a0% werden in ${c.key} gehandelt. Der Wechselkurs wirkt sich entsprechend stark aus.`)
  return { top3, effective: hhi > 0 ? 1 / hhi : 0, notes }
}

export interface Move { position: Position; pct: number; change: Dec }
export interface Moves { /** Handelstag, für den die Bewegungen gelten */ date: string | null; winners: Move[]; losers: Move[]; excluded: { symbol: string; why: string }[] }
/** Nur offene Positionen mit frischem Kurs desselben Handelstags. Alles andere wird genannt statt eingerechnet. */
export function moves(positions: Position[], max = positions.filter(p => p.ledger.quantity.gt(0)).length > 9 ? 5 : 3): Moves {
  const open = positions.filter(p => p.ledger.quantity.gt(0))
  const fresh = open.filter(p => p.quote && !p.quote.stale)
  const date = fresh.map(p => p.quote!.asOf.slice(0, 10)).sort().at(-1) ?? null
  const list: Move[] = [], excluded: Moves['excluded'] = []
  for (const position of open) {
    const q = position.quote, symbol = position.security.symbol
    if (!q) excluded.push({ symbol, why: 'kein Kurs' })
    else if (q.stale) excluded.push({ symbol, why: 'Kurs veraltet' })
    else if (q.asOf.slice(0, 10) !== date) excluded.push({ symbol, why: `letzter Kurs vom ${q.asOf.slice(8, 10)}.${q.asOf.slice(5, 7)}.` })
    else if (position.dayPct == null || !position.dayChange) excluded.push({ symbol, why: 'kein Vergleichskurs' })
    else list.push({ position, pct: position.dayPct, change: position.dayChange })
  }
  return {
    date, excluded,
    winners: list.filter(m => m.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, max),
    losers: list.filter(m => m.pct < 0).sort((a, b) => a.pct - b.pct).slice(0, max),
  }
}
