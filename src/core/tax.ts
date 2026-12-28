/**
 * Orientierung zu Sparer-Pauschbetrag, Verlusttöpfen und Teilfreistellung. Keine Steuerberechnung und keine Beratung:
 * Vorabpauschale, Quellensteuer und die Aufteilung auf mehrere Banken kennt StockWatch nicht. Regeln und Beispiele: docs/BERECHNUNG.md.
 */
import { suggestion } from './classify'
import { dec, type ClosedTrade, type Dec, type Income } from './ledger'
import type { CashEntry, Profile, Security, TaxYear } from './types'

/** fund = Fonds ohne bekannte oder ohne Teilfreistellung; none = kein Kapitalertrag, zählt hier nicht */
export type TaxKind = 'share' | 'equity' | 'mixed' | 'realestate' | 'realestate_foreign' | 'fund' | 'other' | 'none'
export const TAX_KINDS: Record<TaxKind, string> = {
  share: 'Aktie', equity: 'Aktienfonds oder Aktien-ETF', mixed: 'Mischfonds', realestate: 'Immobilienfonds', realestate_foreign: 'Auslands-Immobilienfonds',
  fund: 'Fonds ohne Teilfreistellung', other: 'Anleihe, Zertifikat, Sonstiges', none: 'nicht bei Kapitalerträgen',
}
const FROM_ASSET: Record<string, TaxKind> = { stock: 'share', etf: 'fund', fund: 'fund', bond: 'other', commodity: 'other', other: 'other', crypto: 'none' }
/** Eigene Angabe, sonst aus der Anlageklasse. Unbekanntes gilt als Aktie; bei Fonds wird keine Teilfreistellung angenommen. */
export function taxKind(s: Pick<Security, 'asset_class' | 'tax_class'>, p: Profile | undefined): TaxKind {
  if (s.tax_class && s.tax_class in TAX_KINDS) return s.tax_class as TaxKind
  return FROM_ASSET[suggestion(p, s.asset_class).asset ?? 'stock'] ?? 'other'
}

type Exempt = { equity: number; mixed: number; realestate: number; realestate_foreign: number }
/** Gesetzliche Werte mit Beginn der Geltung. Neue Regeln hier als weitere Zeile ergänzen. */
const LAW: { from: number; allowance?: number; exempt?: Exempt; open?: boolean }[] = [
  { from: 2009, allowance: 801, exempt: { equity: 0, mixed: 0, realestate: 0, realestate_foreign: 0 }, open: false },
  { from: 2018, exempt: { equity: 30, mixed: 15, realestate: 60, realestate_foreign: 80 } },
  { from: 2023, allowance: 1000 },
  // Der getrennte Topf für Aktienverluste gilt längstens für Erträge bis Ende 2027. Danach rechnet StockWatch weiter getrennt und weist darauf hin.
  { from: 2028, open: true },
]
export interface Rules { allowance: number; exempt: Exempt; /** Regel für Aktienverluste steht noch nicht fest */ open: boolean }
export const rules = (year: number): Rules => LAW.filter((l, i) => i === 0 || l.from <= year).reduce((a, { from: _f, ...l }) => ({ ...a, ...l }), {} as Rules)
export const CHECKED = '28.12.2026'
export const SOURCES: { what: string; where: string; url: string }[] = [
  { what: 'Sparer-Pauschbetrag, erst nach Verlustverrechnung', where: '§ 20 Abs. 9 EStG', url: 'https://www.gesetze-im-internet.de/estg/__20.html' },
  { what: 'Verluste aus Aktien nur mit Gewinnen aus Aktien', where: '§ 20 Abs. 6 Satz 4 EStG', url: 'https://www.gesetze-im-internet.de/estg/__20.html' },
  { what: 'Diese Beschränkung ist verfassungswidrig, gilt aber bis zu einer Neuregelung weiter, längstens für Erträge bis Ende 2027', where: 'BVerfG, Beschluss vom 17.11.2026, 2 BvL 3/21', url: 'https://www.bundesverfassungsgericht.de/SharedDocs/Pressemitteilungen/DE/2026/bvg26-080.html' },
  { what: 'Verlustvortrag bei der Bank, Bescheinigung nur auf Antrag bis 15. Dezember', where: '§ 43a Abs. 3 EStG', url: 'https://www.gesetze-im-internet.de/estg/__43a.html' },
  { what: 'Teilfreistellung: Aktienfonds 30 %, Mischfonds 15 %, Immobilienfonds 60 %, Auslands-Immobilienfonds 80 %', where: '§ 20 InvStG', url: 'https://www.gesetze-im-internet.de/invstg_2018/__20.html' },
  { what: 'Teilfreistellung kürzt auch Verluste', where: '§ 21 InvStG', url: 'https://www.gesetze-im-internet.de/invstg_2018/__21.html' },
]
/** Gesetzlicher Betrag je Person */
export const legalAllowance = (year: number) => rules(year).allowance
export const emptyYear = (year: number): TaxYear => ({ year, allowance: String(legalAllowance(year)), external: '0', bank_used: null, note: '' })

export interface TaxOverview {
  year: number
  /** Aktienverkäufe: Gewinne, Verluste (positiv), Übertrag aus dem Vorjahr, Ergebnis nach Verrechnung (mindestens 0) */
  gains: Dec; losses: Dec; inShares: Dec; shares: Dec
  /** alles Übrige: Verkäufe nach Teilfreistellung (mit Vorzeichen), Dividenden nach Teilfreistellung, Zinsen, eigene Angabe, Übertrag */
  other: Dec; dividends: Dec; interest: Dec; external: Dec; inOther: Dec
  /** durch Teilfreistellung nicht angesetzt (Gewinne minus Verluste) */
  exempt: Dec
  /** Verkäufe und Zahlungen, die keine Kapitalerträge sind */
  skipped: Dec
  /** Aktiengewinne, die mit übrigen Verlusten verrechnet wurden */
  offset: Dec
  /** Erträge nach Verlustverrechnung, vor dem Pauschbetrag */
  income: Dec
  /** Töpfe am Jahresende: es gilt der Wert der Bank, sonst der berechnete */
  potShares: Dec; potOther: Dec; calcShares: Dec; calcOther: Dec
  allowance: Dec; used: Dec; left: Dec; calcLeft: Dec; over: Dec
  /** Auslastung in %, null ohne Freibetrag */
  pct: number | null
  bankUsed: Dec | null
}
const sum = (xs: Dec[]) => xs.reduce<Dec>((s, x) => s.add(x), dec(0))
const pos = (x: Dec) => (x.gt(0) ? x : dec(0))

export interface TaxInput { trades: readonly ClosedTrade[]; income: readonly Income[]; cash: readonly CashEntry[]; own: readonly TaxYear[]; kindOf: (securityId: string) => TaxKind; until: number }
/** Alle Jahre lückenlos vom ersten mit Daten bis `until`, weil Verluste ins nächste Jahr wandern. */
export function taxYears({ trades, income, cash, own, kindOf, until }: TaxInput): Map<number, TaxOverview> {
  const at = (d: string) => Number(d.slice(0, 4)), interest = cash.filter(e => e.kind === 'interest')
  const first = Math.max(2009, Math.min(until, ...trades.map(t => at(t.date)), ...income.map(i => at(i.date)), ...interest.map(e => at(e.entry_date)), ...own.map(y => y.year)))
  const out = new Map<number, TaxOverview>()
  let inShares = dec(0), inOther = dec(0)
  for (let year = first; year <= until; year++) {
    const y = own.find(x => x.year === year) ?? emptyYear(year), { exempt: rates } = rules(year)
    const free = (k: TaxKind) => dec(k in rates ? rates[k as keyof Exempt] : 0).div(100)
    const sold = trades.filter(t => at(t.date) === year).map(t => ({ k: kindOf(t.securityId), v: t.profit })), paid = income.filter(i => at(i.date) === year).map(i => ({ k: kindOf(i.securityId), v: i.gross }))
    const share = sold.filter(t => t.k === 'share').map(t => t.v), rest = sold.filter(t => t.k !== 'share' && t.k !== 'none'), money = paid.filter(i => i.k !== 'none')
    const taxed = (xs: typeof rest) => sum(xs.map(x => x.v.mul(dec(1).sub(free(x.k)))))
    const gains = sum(share.filter(v => v.gt(0))), losses = sum(share.filter(v => v.lt(0))).abs()
    const other = taxed(rest), dividends = taxed(money), yearInterest = sum(interest.filter(e => at(e.entry_date) === year).map(e => dec(e.amount))), external = dec(y.external)
    const netShares = gains.sub(losses).sub(inShares), shares = pos(netShares), netOther = other.add(dividends).add(yearInterest).add(external).sub(inOther)
    // Aktienverluste bleiben im eigenen Topf; übrige Verluste dürfen auch Aktiengewinne mindern.
    const together = shares.add(netOther), total = netOther.lt(0) ? pos(together) : together
    const calcShares = pos(netShares.neg()), calcOther = netOther.lt(0) ? pos(together.neg()) : dec(0)
    const allowance = dec(y.allowance), calcUsed = total.gt(allowance) ? allowance : total, bankUsed = y.bank_used == null ? null : dec(y.bank_used), used = bankUsed ?? calcUsed
    const t: TaxOverview = {
      year, gains, losses, inShares, shares, other, dividends, interest: yearInterest, external, inOther, offset: shares.add(pos(netOther)).sub(total), income: total,
      exempt: sum([...rest, ...money].map(x => x.v.mul(free(x.k)))), skipped: sum([...sold, ...paid].filter(x => x.k === 'none').map(x => x.v)),
      calcShares, calcOther, potShares: y.bank_loss_shares == null ? calcShares : dec(y.bank_loss_shares), potOther: y.bank_loss_other == null ? calcOther : dec(y.bank_loss_other),
      allowance, used, left: pos(allowance.sub(used)), calcLeft: allowance.sub(calcUsed), over: bankUsed ? dec(0) : pos(total.sub(allowance)),
      pct: allowance.gt(0) ? (bankUsed ?? total).div(allowance).mul(100).toNumber() : null, bankUsed,
    }
    out.set(year, t); inShares = t.potShares; inOther = t.potOther
  }
  return out
}
