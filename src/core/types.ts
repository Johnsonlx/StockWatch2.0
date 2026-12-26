/** Fachliche Datentypen. Geldbeträge und Stückzahlen reisen als Dezimal-Strings, nie als Gleitkommazahl. */
export type Num = string
export type IsoDate = string // JJJJ-MM-TT

export type Kind = 'buy' | 'sell' | 'dividend' | 'split'

export interface Security {
  id: string
  symbol: string
  name: string
  /** Handelswährung des Kurses (ISO, z. B. EUR, USD). Pence & Co. werden vorher umgerechnet. */
  currency: string
  exchange: string
  watched: boolean
  sell_target: Num | null
  buy_target: Num | null
  note: string
  created_at: string
  updated_at: string
}

export interface Transaction {
  id: string
  security_id: string
  kind: Kind
  trade_date: IsoDate
  trade_time: string | null
  /** Kauf/Verkauf: Stückzahl und Kurs je Stück */
  quantity: Num | null
  price: Num | null
  /** Dividende: Bruttobetrag in `currency` */
  amount: Num | null
  /** Split: neue Stücke je altem Stück (4 = 4:1, 0.1 = Zusammenlegung 1:10) */
  ratio: Num | null
  currency: string
  /** EZB-Schreibweise: Einheiten der Handelswährung je 1 EUR */
  fx_rate: Num
  /** Gebühren und Steuern immer in EUR */
  fee: Num
  tax: Num
  note: string
  import_ref: string | null
  created_at: string
  updated_at: string
}

export type SecurityDraft = Pick<Security, 'symbol' | 'name' | 'currency' | 'exchange'> &
  Partial<Pick<Security, 'watched' | 'sell_target' | 'buy_target' | 'note'>>
export type TransactionDraft = Omit<Transaction, 'security_id' | 'created_at' | 'updated_at'>

export interface Quote {
  symbol: string
  name: string
  exchange: string
  currency: string
  price: number
  previousClose: number | null
  /** Zeitpunkt des Kurses laut Datenquelle */
  asOf: string
  source: string
  /** true = Quelle war nicht erreichbar, es ist der zuletzt bekannte Kurs */
  stale: boolean
}
export type Series = [IsoDate, number][]
export interface History {
  symbol: string
  currency: string
  /** tatsächlich gehandelte Schlusskurse (nicht nachträglich split-bereinigt) */
  closes: Series
  splits: Series
}
export type FxTable = Record<string, Series>
export interface SearchHit { symbol: string; name: string; exchange: string; type: string }
export interface Intraday { symbol: string; currency: string; previous: number | null; points: Series; stale: boolean }
