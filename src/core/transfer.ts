/** Sicherung/Wiederherstellung und das gemeinsame Importformat. */
import { dec, sortTx } from './ledger'
import type { AlertChannel, AlertKind, CashEntry, DepotInfo, Extras, PlanRun, Prefs, SavingsPlan, Security, SecurityDraft, TaxYear, Transaction, TransactionDraft } from './types'

export interface ExtrasBackup { prefs: Prefs; alert_email: string | null; tax_years: TaxYear[]; alerts: { symbol: string; kind: AlertKind; price: string | null; enabled: boolean; /** ab 5.16 */ paused?: boolean; channel?: AlertChannel | null }[] }

/** Importe sind wiederholbar: `import_ref` ist je Konto eindeutig, bekannte Buchungen werden übersprungen. */
export type ImportTransaction = Omit<TransactionDraft, 'id' | 'import_ref' | 'depot_id' | 'to_depot_id'> & {
  symbol: string; import_ref: string
  /** eigenes Depot, etwa beim CSV-Import; ohne Angabe das Hauptdepot */
  depot_id?: string; to_depot_id?: string | null
  /** Depot in einer Sicherung, verweist auf `depots[].ref` */
  depot?: string; to_depot?: string | null
}
export interface DepotBackup { ref: string; name: string; main: boolean; archived: boolean; cash_since: string | null }
export type CashBackup = Pick<CashEntry, 'kind' | 'entry_date' | 'amount' | 'tax' | 'note'> & { import_ref: string; depot: string }
export type PlanBackup = Pick<SavingsPlan, 'amount' | 'fee' | 'rhythm' | 'start_date' | 'end_date' | 'active'> & { import_ref: string; symbol: string; depot: string; runs: { due: string; status: PlanRun['status']; tx: string | null }[] }
/** ab 5.5; ältere Sicherungen haben nichts davon und kommen ins Hauptdepot */
export interface MoreBackup { depots?: DepotBackup[]; cash?: CashBackup[]; plans?: PlanBackup[] }
export interface ImportPayload extends MoreBackup { securities: SecurityDraft[]; transactions: ImportTransaction[] }
export interface ImportResult { securities: number; transactions: number; skipped: number; cash?: number; plans?: number }

export interface Backup extends ImportPayload { format: 'stockwatch-backup'; version: 4; exported: string; /** ab 4.1: Einstellungen, Freibeträge und Alarme */ extras?: ExtrasBackup }
/** Alles, was zum Depot gehört */
export interface DepotData { securities: Security[]; transactions: Transaction[]; depots: DepotInfo[]; cash: CashEntry[]; plans: SavingsPlan[]; runs: PlanRun[] }

const byAge = (a: { created_at: string; id: string }, b: { created_at: string; id: string }) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1)
/** Gleicher Inhalt wie public.build_backup() in der Datenbank */
export function makeBackup({ securities, transactions, depots, cash, plans, runs }: DepotData, now: string, extras?: Extras | null): Backup {
  const symbol = new Map(securities.map(s => [s.id, s.symbol])), depot = new Map(depots.map(d => [d.id, d.import_ref ?? d.id])), tx = new Map(transactions.map(t => [t.id, t.import_ref ?? `tx:${t.id}`]))
  return {
    format: 'stockwatch-backup', version: 4, exported: now,
    depots: [...depots].sort(byAge).map(d => ({ ref: depot.get(d.id)!, name: d.name, main: d.is_main, archived: d.archived, cash_since: d.cash_since })),
    securities: securities.map(({ symbol, name, currency, exchange, watched, sell_target, buy_target, note, sector, country, asset_class, target_weight, tax_class }) => ({ symbol, name, currency, exchange, watched, sell_target, buy_target, note, sector, country, asset_class, target_weight, tax_class })),
    ...(extras ? { extras: { prefs: extras.prefs, alert_email: extras.alertEmail, tax_years: extras.taxYears, alerts: extras.alerts.filter(a => symbol.has(a.security_id)).map(a => ({ symbol: symbol.get(a.security_id)!, kind: a.kind, price: a.price, enabled: a.enabled, paused: a.paused ?? false, channel: a.channel ?? null })) } } : {}),
    transactions: sortTx(transactions).map(t => ({
      symbol: symbol.get(t.security_id)!, import_ref: tx.get(t.id)!, depot: depot.get(t.depot_id)!, to_depot: t.to_depot_id ? depot.get(t.to_depot_id)! : null, kind: t.kind, trade_date: t.trade_date, trade_time: t.trade_time,
      quantity: t.quantity, price: t.price, amount: t.amount, ratio: t.ratio, currency: t.currency, fx_rate: t.fx_rate, fee: t.fee, tax: t.tax, note: t.note,
    })),
    cash: [...cash].sort((a, b) => (a.entry_date < b.entry_date ? -1 : a.entry_date > b.entry_date ? 1 : byAge(a, b))).map(c => ({ import_ref: c.import_ref ?? `cash:${c.id}`, depot: depot.get(c.depot_id)!, kind: c.kind, entry_date: c.entry_date, amount: c.amount, tax: c.tax, note: c.note })),
    plans: [...plans].sort(byAge).map(p => ({
      import_ref: p.import_ref ?? `plan:${p.id}`, symbol: symbol.get(p.security_id)!, depot: depot.get(p.depot_id)!, amount: p.amount, fee: p.fee, rhythm: p.rhythm, start_date: p.start_date, end_date: p.end_date, active: p.active,
      runs: runs.filter(r => r.plan_id === p.id).sort((a, b) => (a.due_date < b.due_date ? -1 : 1)).map(r => ({ due: r.due_date, status: r.status, tx: r.transaction_id ? tx.get(r.transaction_id) ?? null : null })),
    })),
  }
}

const isNum = (v: unknown) => typeof v === 'string' && /^\d+(\.\d+)?$/.test(v)
export function readBackup(raw: unknown): Backup {
  const b = raw as Backup
  if (b?.format !== 'stockwatch-backup') throw new Error('Das ist keine StockWatch-Sicherung.')
  if (b.version !== 4) throw new Error(`Die Sicherung hat Version ${b.version}; unterstützt wird Version 4.`)
  if (!Array.isArray(b.securities) || !Array.isArray(b.transactions)) throw new Error('Die Sicherung ist unvollständig.')
  const symbols = new Set(b.securities.map(s => s.symbol)), depots = new Set((b.depots ?? []).map(d => d.ref))
  for (const x of [...b.transactions.flatMap(t => [t?.depot, t?.to_depot]), ...(b.cash ?? []).map(c => c.depot), ...(b.plans ?? []).map(p => p.depot)]) if (x && !depots.has(x)) throw new Error('Die Sicherung nennt ein Depot, das darin fehlt.')
  b.transactions.forEach((t, i) => {
    const bad = (why: string) => { throw new Error(`Buchung ${i + 1} (${t?.symbol ?? '?'}): ${why}`) }
    if (!symbols.has(t.symbol)) bad('Wertpapier fehlt in der Datei.')
    if (!t.import_ref) bad('Kennung fehlt.')
    if (!/^\d{4}-\d\d-\d\d$/.test(t.trade_date)) bad('Datum ungültig.')
    if (!isNum(t.fx_rate) || Number(t.fx_rate) <= 0) bad('Umrechnungskurs ungültig.')
    const need = { buy: ['quantity', 'price'], sell: ['quantity', 'price'], dividend: ['amount'], split: ['ratio'], transfer: ['quantity'] }[t.kind]
    if (!need) bad('Art unbekannt.')
    if (t.kind === 'transfer' && (!t.to_depot || t.to_depot === t.depot)) bad('Das aufnehmende Depot fehlt.')
    for (const k of need as ('quantity' | 'price' | 'amount' | 'ratio')[]) if (!isNum(t[k])) bad(`Feld „${k}“ ungültig.`)
  })
  return b
}

/** Was eine Wiederherstellung bewirken würde. Erkennt Bekanntes wie `import_data` in der Datenbank. */
export interface RestorePlan { securities: SecurityDraft[]; transactions: ImportTransaction[]; known: number; /** vorhanden, aber inzwischen anders; bleibt unverändert */ different: ImportTransaction[]; taxYears: number; alerts: number; depots: DepotBackup[]; cash: number; plans: number }
export function planRestore(b: Backup, { securities, transactions, depots, cash, plans }: DepotData, extras?: Extras | null): RestorePlan {
  const have = new Set(securities.map(s => s.symbol)), symbol = new Map(securities.map(s => [s.id, s.symbol])), byRef = new Map<string, Transaction>()
  for (const t of transactions) { byRef.set(`tx:${t.id}`, t); if (t.import_ref) byRef.set(t.import_ref, t) }
  // Zuordnung wie in der Datenbank: dieselbe Kennung, Hauptdepot, gleicher Name
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  const home = new Map((b.depots ?? []).map(x => [x.ref, (depots.find(d => d.id === x.ref || d.import_ref === x.ref) ?? (x.main ? depots.find(d => d.is_main) : undefined) ?? depots.find(d => same(d.name, x.name)))?.id]))
  const known = (list: { id: string; import_ref: string | null }[], prefix: string) => new Set(list.flatMap(x => [`${prefix}:${x.id}`, x.import_ref]))
  const cashRefs = known(cash, 'cash'), planRefs = known(plans, 'plan')
  const fresh: ImportTransaction[] = [], different: ImportTransaction[] = []
  for (const t of b.transactions) {
    const now = byRef.get(t.import_ref)
    if (!now) { fresh.push(t); continue }
    const text = (['kind', 'trade_date', 'trade_time', 'currency', 'note'] as const).some(k => (t[k] ?? '') !== (now[k] ?? ''))
    const value = (['quantity', 'price', 'amount', 'ratio', 'fx_rate', 'fee', 'tax'] as const).some(k => !dec(t[k]).eq(dec(now[k])))
    const place = !!t.depot && (home.get(t.depot) !== now.depot_id || (t.to_depot ? home.get(t.to_depot) ?? '' : null) !== now.to_depot_id)
    if (text || value || place) different.push(t)
  }
  const years = new Set(extras?.taxYears.map(y => y.year)), key = (s: string, kind: string, price: string | null) => `${s}|${kind}|${price === null ? '' : dec(price)}`
  const alerts = new Set(extras?.alerts.map(a => key(symbol.get(a.security_id) ?? '', a.kind, a.price)))
  return {
    securities: b.securities.filter(s => !have.has(s.symbol)), transactions: fresh, known: b.transactions.length - fresh.length, different,
    depots: (b.depots ?? []).filter(x => !home.get(x.ref) && !x.main), cash: (b.cash ?? []).filter(c => !cashRefs.has(c.import_ref)).length, plans: (b.plans ?? []).filter(p => !planRefs.has(p.import_ref)).length,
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
