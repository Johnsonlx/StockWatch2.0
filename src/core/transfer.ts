/** Sicherung/Wiederherstellung und das gemeinsame Importformat. */
import { dec, sortTx } from './ledger'
import type { AlertKind, Extras, Prefs, Security, SecurityDraft, TaxYear, Transaction, TransactionDraft } from './types'

export interface ExtrasBackup { prefs: Prefs; alert_email: string | null; tax_years: TaxYear[]; alerts: { symbol: string; kind: AlertKind; price: string | null; enabled: boolean }[] }

/** Importe sind wiederholbar: `import_ref` ist je Konto eindeutig, bekannte Buchungen werden übersprungen. */
export type ImportTransaction = Omit<TransactionDraft, 'id' | 'import_ref'> & { symbol: string; import_ref: string }
export interface ImportPayload { securities: SecurityDraft[]; transactions: ImportTransaction[] }
export interface ImportResult { securities: number; transactions: number; skipped: number }

export interface Backup extends ImportPayload { format: 'stockwatch-backup'; version: 4; exported: string; /** ab 4.1: Einstellungen, Freibeträge und Alarme */ extras?: ExtrasBackup }

export function makeBackup(securities: Security[], transactions: Transaction[], now: string, extras?: Extras | null): Backup {
  const symbol = new Map(securities.map(s => [s.id, s.symbol]))
  return {
    format: 'stockwatch-backup', version: 4, exported: now,
    securities: securities.map(({ symbol, name, currency, exchange, watched, sell_target, buy_target, note }) => ({ symbol, name, currency, exchange, watched, sell_target, buy_target, note })),
    ...(extras ? { extras: { prefs: extras.prefs, alert_email: extras.alertEmail, tax_years: extras.taxYears, alerts: extras.alerts.filter(a => symbol.has(a.security_id)).map(a => ({ symbol: symbol.get(a.security_id)!, kind: a.kind, price: a.price, enabled: a.enabled })) } } : {}),
    transactions: sortTx(transactions).map(t => ({
      symbol: symbol.get(t.security_id)!, import_ref: t.import_ref ?? `tx:${t.id}`, kind: t.kind, trade_date: t.trade_date, trade_time: t.trade_time,
      quantity: t.quantity, price: t.price, amount: t.amount, ratio: t.ratio, currency: t.currency, fx_rate: t.fx_rate, fee: t.fee, tax: t.tax, note: t.note,
    })),
  }
}

const isNum = (v: unknown) => typeof v === 'string' && /^\d+(\.\d+)?$/.test(v)
export function readBackup(raw: unknown): Backup {
  const b = raw as Backup
  if (b?.format !== 'stockwatch-backup') throw new Error('Das ist keine StockWatch-Sicherung.')
  if (b.version !== 4) throw new Error(`Die Sicherung hat Version ${b.version}; unterstützt wird Version 4.`)
  if (!Array.isArray(b.securities) || !Array.isArray(b.transactions)) throw new Error('Die Sicherung ist unvollständig.')
  const symbols = new Set(b.securities.map(s => s.symbol))
  b.transactions.forEach((t, i) => {
    const bad = (why: string) => { throw new Error(`Buchung ${i + 1} (${t?.symbol ?? '?'}): ${why}`) }
    if (!symbols.has(t.symbol)) bad('Wertpapier fehlt in der Datei.')
    if (!t.import_ref) bad('Kennung fehlt.')
    if (!/^\d{4}-\d\d-\d\d$/.test(t.trade_date)) bad('Datum ungültig.')
    if (!isNum(t.fx_rate) || Number(t.fx_rate) <= 0) bad('Umrechnungskurs ungültig.')
    const need = { buy: ['quantity', 'price'], sell: ['quantity', 'price'], dividend: ['amount'], split: ['ratio'] }[t.kind]
    if (!need) bad('Art unbekannt.')
    for (const k of need as ('quantity' | 'price' | 'amount' | 'ratio')[]) if (!isNum(t[k])) bad(`Feld „${k}“ ungültig.`)
  })
  return b
}

/** Was eine Wiederherstellung bewirken würde. Erkennt Bekanntes wie `import_data` in der Datenbank. */
export interface RestorePlan { securities: SecurityDraft[]; transactions: ImportTransaction[]; known: number; /** vorhanden, aber inzwischen anders; bleibt unverändert */ different: ImportTransaction[]; taxYears: number; alerts: number }
export function planRestore(b: Backup, securities: Security[], transactions: Transaction[], extras?: Extras | null): RestorePlan {
  const have = new Set(securities.map(s => s.symbol)), symbol = new Map(securities.map(s => [s.id, s.symbol])), byRef = new Map<string, Transaction>()
  for (const t of transactions) { byRef.set(`tx:${t.id}`, t); if (t.import_ref) byRef.set(t.import_ref, t) }
  const fresh: ImportTransaction[] = [], different: ImportTransaction[] = []
  for (const t of b.transactions) {
    const now = byRef.get(t.import_ref)
    if (!now) { fresh.push(t); continue }
    const text = (['kind', 'trade_date', 'trade_time', 'currency', 'note'] as const).some(k => (t[k] ?? '') !== (now[k] ?? ''))
    const value = (['quantity', 'price', 'amount', 'ratio', 'fx_rate', 'fee', 'tax'] as const).some(k => !dec(t[k]).eq(dec(now[k])))
    if (text || value) different.push(t)
  }
  const years = new Set(extras?.taxYears.map(y => y.year)), key = (s: string, kind: string, price: string | null) => `${s}|${kind}|${price === null ? '' : dec(price)}`
  const alerts = new Set(extras?.alerts.map(a => key(symbol.get(a.security_id) ?? '', a.kind, a.price)))
  return {
    securities: b.securities.filter(s => !have.has(s.symbol)), transactions: fresh, known: b.transactions.length - fresh.length, different,
    taxYears: b.extras?.tax_years.filter(y => !years.has(y.year)).length ?? 0, alerts: b.extras?.alerts.filter(a => !alerts.has(key(a.symbol, a.kind, a.price))).length ?? 0,
  }
}

/** Einmal im Monat an die heruntergeladene Datei erinnern, frühestens 30 Tage nach der ersten Buchung in StockWatch. */
export function backupDue(prefs: Prefs, transactions: readonly Transaction[], today: string): boolean {
  if (!transactions.length) return false
  const first = transactions.reduce((m, t) => (t.created_at < m ? t.created_at : m), transactions[0]!.created_at).slice(0, 10)
  const last = [first, prefs.backupFile ?? '', prefs.backupLater ?? ''].sort().at(-1)!
  return Date.parse(today) - Date.parse(last) >= 30 * 86_400_000
}
