/** Fachliche Datentypen. Geldbeträge und Stückzahlen reisen als Dezimal-Strings, nie als Gleitkommazahl. */
export type Num = string
export type IsoDate = string // JJJJ-MM-TT

export type Kind = 'buy' | 'sell' | 'dividend' | 'split' | 'transfer'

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
  /** eigene Einordnung; null = Vorschlag der Quelle gilt (siehe classify.ts) */
  sector: string | null
  country: string | null
  asset_class: string | null
  /** Zielanteil in % am Gesamtdepot, null = kein Ziel */
  target_weight: Num | null
  /** steuerliche Einordnung (tax.ts); null = aus der Anlageklasse */
  tax_class: string | null
  created_at: string
  updated_at: string
}
/** Angekündigter Termin für Quartalszahlen; bmo vor, amc nach Handelsschluss in den USA */
export interface EarningsDate { date: IsoDate; hour: string | null }
/** Vorschlag der Quelle in ihrer eigenen Schreibweise */
export interface Profile { type: string | null; sector: string | null; country: string | null }

export interface Transaction {
  id: string
  security_id: string
  /** Depot der Buchung; beim Übertrag das abgebende. Ein Split gilt immer für alle Depots. */
  depot_id: string
  /** nur beim Übertrag: das aufnehmende Depot */
  to_depot_id: string | null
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

export interface DepotInfo {
  id: string
  name: string
  /** Hauptdepot: nimmt alles auf, was keinem anderen Depot zugeordnet ist */
  is_main: boolean
  archived: boolean
  /** Verrechnungskonto ab diesem Tag; null = ausgeschaltet */
  cash_since: IsoDate | null
  import_ref: string | null
  created_at: string
}
export type CashKind = 'deposit' | 'withdrawal' | 'interest' | 'fee'
/** Von Hand erfasste Bewegung auf dem Verrechnungskonto, immer in EUR */
export interface CashEntry { id: string; depot_id: string; kind: CashKind; entry_date: IsoDate; amount: Num; /** nur bei Zinsen: einbehaltene Steuer */ tax: Num; note: string; import_ref: string | null; created_at: string }
export type Rhythm = 'week' | 'two_weeks' | 'month' | 'two_months' | 'quarter' | 'half_year'
export interface SavingsPlan {
  id: string; security_id: string; depot_id: string
  /** Sparrate in EUR, Gebühr ist darin enthalten */
  amount: Num; fee: Num
  rhythm: Rhythm; start_date: IsoDate; end_date: IsoDate | null
  active: boolean; import_ref: string | null; created_at: string
}
/** Erledigter Termin. `due_date` ist der Kalendertermin, nicht der Handelstag. */
export interface PlanRun { plan_id: string; due_date: IsoDate; status: 'booked' | 'skipped'; transaction_id: string | null }

export type SecurityDraft = Pick<Security, 'symbol' | 'name' | 'currency' | 'exchange'> &
  Partial<Pick<Security, 'watched' | 'sell_target' | 'buy_target' | 'note' | 'sector' | 'country' | 'asset_class' | 'target_weight' | 'tax_class'>>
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
  /** Ausschüttung je heutiger Aktie am Ex-Tag; fehlt, solange der Kursdienst noch nicht aktualisiert ist */
  dividends?: Series
}
export type FxTable = Record<string, Series>
export interface SearchHit { symbol: string; name: string; exchange: string; type: string }
export interface Intraday { symbol: string; currency: string; previous: number | null; points: Series; stale: boolean }

export type AlertKind = 'buy' | 'sell' | 'below' | 'above'
export interface Alert {
  id: string
  security_id: string
  kind: AlertKind
  /** eigene Grenze; bei buy/sell gilt Kauflimit bzw. Verkaufsziel der Aktie */
  price: Num | null
  enabled: boolean
  /** ab 5.16: vorübergehend stumm, bleibt gespeichert */ paused?: boolean
  /** ab 5.16: eigener Nachrichtenweg; null folgt der Einstellung des Kontos */ channel?: AlertChannel | null
  waiting: boolean
  triggered_at: string | null
  triggered_price: Num | null
  quote_at: string | null
  mail_state: 'pending' | 'sent' | 'failed' | 'no_address' | 'skipped' | null
  mail_error: string | null
  created_at: string
}
export interface TaxYear { year: number; allowance: Num; external: Num; bank_used: Num | null; /** erteilte Freistellungsaufträge, Summe */ orders?: Num | null; /** einbehaltene ausländische Quellensteuer, nur zur Information */ foreign_tax?: Num | null; /** Verlusttöpfe laut Bank am Jahresende, null = es gilt die Berechnung */ bank_loss_shares?: Num | null; bank_loss_other?: Num | null; note: string }
export interface Prefs {
  benchmark?: { symbol: string; name: string }
  /** vom Nutzer als schon eingerechnet bestätigte Splits, SYMBOL|Datum */
  splitsOk?: string[]
  /** beim CSV-Import bestätigte Zuordnung ISIN/WKN/Name -> Börsensymbol */
  assigned?: Record<string, SecurityDraft>
  /** Tag der letzten heruntergeladenen Sicherung und der letzten verschobenen Erinnerung */
  backupFile?: string
  backupLater?: string
}
/** Automatische Sicherung ohne Inhalt */
export interface BackupInfo { id: number; created_at: string; securities: number; transactions: number; bytes: number }
export interface SourceStatus { source: string; last_ok: string | null; last_error_at: string | null; last_error: string | null }
export type AlertChannel = 'mail' | 'push' | 'both'
export interface PushDevice { endpoint: string; label: string; created_at: string }
export interface Extras { prefs: Prefs; alertEmail: string | null; alertChannel?: AlertChannel; taxYears: TaxYear[]; alerts: Alert[]; /** Datenbank ab 5.16: Pausieren und Nachrichtenweg je Alarm */ alertExtras?: boolean; lastRun: string | null; lastResult: string | null }

/** Eintrag im Änderungsverlauf. Werte als Text, wie sie vor bzw. nach der Änderung gespeichert waren. */
export interface LogEntry { id: number; transaction_id: string; action: 'update' | 'delete'; security: SecurityDraft; before: Transaction; after: Transaction | null; at: string }
export interface AlertEvent { id: number; alert_id: string; symbol: string; name: string; event: 'triggered' | 'mail_sent' | 'mail_failed' | 'no_address' | 'check_failed' | 'push_sent' | 'push_failed'; detail: string; at: string }
export interface AlertLogData { events: AlertEvent[]; runs: { at: string; result: string }[] }
