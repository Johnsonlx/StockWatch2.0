/**
 * Dividenden. Grundlage sind ausschließlich die gebuchten Zahlungen; die Kursquelle liefert nur
 * Ex-Tage und die marktübliche Rendite zum Vergleich.
 */
import { change, dec, sortTx, type Dec, type Income } from './ledger'
import type { History, Quote, Transaction } from './types'
import type { Position } from './valuation'

const DAY = 86_400_000
const minus = (date: string, days: number) => new Date(Date.parse(date) - days * DAY).toISOString().slice(0, 10)
/**
 * Ein Jahr Ausschüttungen. 350 statt 365 Tage, damit bei Jahreszahlern mit leicht verschobenem Termin
 * nicht zwei Zahlungen zählen; liegt darin keine, gilt die letzte innerhalb von 400 Tagen.
 */
export function trailingYear<T extends { date: string }>(items: T[], today: string): T[] {
  const past = items.filter(x => x.date <= today), year = past.filter(x => x.date > minus(today, 350))
  if (year.length) return year
  const last = past.filter(x => x.date > minus(today, 400)).sort((a, b) => (a.date < b.date ? 1 : -1))[0]
  return last ? [last] : []
}
/** Stücke, die vor Handelsbeginn an `date` im Bestand waren, umgerechnet auf den heutigen Split-Stand. */
export function sharesBefore(txs: Transaction[], date: string, depot: string | null = null): Dec {
  let q = dec(0)
  for (const t of sortTx(txs)) {
    if (t.kind === 'split') q = q.mul(dec(t.ratio))
    else if (t.trade_date < date) q = q.add(change(t, depot))
  }
  return q
}
/** Dividendenberechtigt ist, wer vor dem Ex-Tag hält. Der liegt vor der Zahlung; ohne Ex-Tag gilt der Zahltag. */
export function entitledShares(txs: Transaction[], payDate: string, h: History | undefined, depot: string | null = null): Dec {
  const ex = (h?.dividends ?? []).filter(d => d[0] <= payDate && d[0] > minus(payDate, 60)).at(-1)?.[0]
  return sharesBefore(txs, ex ?? payDate, depot)
}
export interface DividendRow {
  position: Position
  gross: Dec; net: Dec; count: number
  /** eigene Brutto-Dividende je Aktie im letzten Jahr in EUR */
  perShare: Dec | null
  /** Rendite auf den eigenen Kaufwert je Aktie, nur bei offenem Bestand */
  yieldOnCost: number | null
  /** Rendite am heutigen Kurs laut Kursquelle */
  marketYield: number | null
}
const sum = (xs: Dec[]) => xs.reduce<Dec>((s, x) => s.add(x), dec(0))

export function marketYield(h: History | undefined, quote: Quote | null, today: string): number | null {
  if (!h?.dividends || !quote || quote.currency !== h.currency) return null
  const y = (trailingYear(h.dividends.map(([date, v]) => ({ date, v })), today).reduce((s, d) => s + d.v, 0) / quote.price) * 100
  return y > 25 ? null : y // so hohe Werte sind fast immer Sonderausschüttungen oder Datenfehler
}
/** Eine Zeile je Aktie mit Zahlungen im Zeitraum oder offenem Bestand. Verkaufte Aktien behalten ihre erhaltenen Dividenden. */
export function dividendRows(positions: Position[], history: Record<string, History>, today: string, within: (i: Income) => boolean): DividendRow[] {
  return positions.map((position): DividendRow => {
    const l = position.ledger, h = history[position.security.symbol], inc = l.income.filter(within)
    const year = trailingYear(l.income, today).map(i => ({ i, q: entitledShares(position.transactions, i.date, h, i.depotId) })).filter(x => x.q.gt(0))
    const perShare = year.length ? sum(year.map(x => x.i.gross.div(x.q))) : null
    return {
      position, gross: sum(inc.map(i => i.gross)), net: sum(inc.map(i => i.net)), count: inc.length, perShare,
      yieldOnCost: perShare && l.quantity.gt(0) && l.cost.gt(0) ? perShare.div(l.cost.div(l.quantity)).mul(100).toNumber() : null,
      marketYield: marketYield(h, position.quote, today),
    }
  }).filter(r => r.count > 0 || r.position.ledger.quantity.gt(0)).sort((a, b) => b.gross.cmp(a.gross) || a.position.security.name.localeCompare(b.position.security.name, 'de'))
}
/** Schon gebuchte Dividende derselben Aktie rund um denselben Tag. */
export function similarDividend(txs: Transaction[], t: { id?: string; trade_date: string; amount: string | null; fx_rate: string }): Transaction | null {
  const eur = (x: { amount: string | null; fx_rate: string }) => dec(x.amount).div(dec(x.fx_rate))
  return txs.find(x => x.kind === 'dividend' && x.id !== t.id && Math.abs(Date.parse(x.trade_date) - Date.parse(t.trade_date)) <= 10 * DAY && eur(x).sub(eur(t)).abs().lte(eur(t).mul(0.35))) ?? null
}

export interface Expected { position: Position; /** geschätzter Ex-Tag bzw. Zahltag */ date: string; amount: Dec; perShare: number; currency: string; source: 'market' | 'own' }
const nextYear = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)) + 1, Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))).toISOString().slice(0, 10)
/** Zahlungen der letzten 365 Tage. Fällt durch einen verschobenen Termin eine zu viel hinein, entfällt die älteste. */
function lastCycle<T extends { date: string }>(items: T[], today: string): T[] {
  const list = items.filter(x => x.date <= today && x.date > minus(today, 366)).sort((a, b) => (a.date < b.date ? -1 : 1))
  while (list.length > 1) {
    const gaps = list.slice(1).map((x, i) => (Date.parse(x.date) - Date.parse(list[i]!.date)) / DAY).sort((a, b) => a - b), gap = gaps[Math.floor(gaps.length / 2)]!
    if (list.length * gap <= 365 + gap / 2) break
    list.shift()
  }
  return list
}
/**
 * Schätzung für die nächsten zwölf Monate: Zahlungen des letzten Jahres je Aktie x heutiger Bestand, ein Jahr später, zum heutigen Währungskurs.
 * Grundlage ist die Kursquelle, ohne deren Angaben die eigenen Buchungen. `unknown`: für diese Aktien gibt es beides nicht.
 */
export function forecast(positions: Position[], history: Record<string, History>, today: string): { items: Expected[]; total: Dec; unknown: Position[] } {
  const items: Expected[] = [], unknown: Position[] = []
  for (const position of positions) {
    const { ledger: l, quote, fx } = position, h = history[position.security.symbol]
    if (!l.quantity.gt(0)) continue
    if (h?.dividends && fx && quote?.currency === h.currency) {
      for (const d of lastCycle(h.dividends.map(([date, v]) => ({ date, v })), today)) items.push({ position, date: nextYear(d.date), perShare: d.v, currency: h.currency, amount: l.quantity.mul(d.v).div(fx), source: 'market' })
    } else {
      const own = lastCycle(l.income, today).map(i => ({ i, q: entitledShares(position.transactions, i.date, h, i.depotId) })).filter(x => x.q.gt(0))
      if (!own.length) unknown.push(position)
      for (const { i, q } of own) items.push({ position, date: nextYear(i.date), perShare: i.gross.div(q).toNumber(), currency: 'EUR', amount: i.gross.div(q).mul(l.quantity), source: 'own' })
    }
  }
  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.position.security.name.localeCompare(b.position.security.name, 'de')))
  return { items, total: sum(items.map(i => i.amount)), unknown }
}
