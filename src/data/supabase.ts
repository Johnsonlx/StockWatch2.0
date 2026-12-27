import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import type { Alert, AlertEvent, AlertLogData, BackupInfo, Extras, Intraday, LogEntry, Prefs, SourceStatus, TaxYear, Security, Transaction } from '../core/types'
import { AppError, type Depot, type Store } from './store'

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined
export const configured = !!URL && !!KEY && !URL.includes('DEIN-PROJEKT')
export const client: SupabaseClient | null = configured ? createClient(URL!, KEY!) : null

// Dezimalzahlen als Text laden, damit unterwegs keine Stelle verloren geht.
const SEC = 'id,symbol,name,currency,exchange,watched,sell_target::text,buy_target::text,note,created_at,updated_at'
const TX = 'id,security_id,kind,trade_date,trade_time,quantity::text,price::text,amount::text,ratio::text,currency,fx_rate::text,fee::text,tax::text,note,import_ref,created_at,updated_at'
const ALERT = 'id,security_id,kind,price::text,enabled,waiting,triggered_at,triggered_price::text,quote_at,mail_state,mail_error,created_at'
const PAGE = 1000

// `*` statt fester Spalten: funktioniert auch, bevor die Spalten aus 4.3 angelegt sind. Beträge mit Cent überstehen das ohne Verlust.
const text = (v: unknown) => (v == null ? null : String(v))
const toYear = (r: Record<string, unknown>): TaxYear => ({ year: Number(r.year), allowance: String(r.allowance), external: String(r.external), bank_used: text(r.bank_used), orders: text(r.orders), foreign_tax: text(r.foreign_tax), note: String(r.note ?? '') })

/** Ist ein Code eingerichtet, in dieser Anmeldung aber noch nicht eingegeben? Durchgesetzt wird das in der Datenbank. */
export function needsCode(s: Session | null | undefined): boolean {
  if (!s?.user.factors?.some(f => f.status === 'verified')) return false
  try { return JSON.parse(atob(s.access_token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))).aal !== 'aal2' } catch { return true }
}

export function supabaseStore(sb: SupabaseClient): Store {
  let last: { version: string; depot: Depot } | null = null
  /** Supabase liefert höchstens 1000 Zeilen je Abruf; ohne Blättern fehlten Buchungen unbemerkt. */
  async function all<T>(table: string, columns: string): Promise<T[]> {
    const out: T[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await sb.from(table).select(columns).order('id').range(from, from + PAGE - 1)
      if (error) throw error
      out.push(...(data as T[]))
      if (data.length < PAGE) return out
    }
  }
  const check = <T>(r: { data: T; error: unknown }): T => { if (r.error) throw r.error; return r.data }
  async function market<T>(body: object): Promise<T> {
    const { data, error } = await sb.functions.invoke('market', { body })
    if (error) {
      const status = (error as { context?: Response }).context?.status
      if (status === 404) throw new AppError('Der Kursdienst ist noch nicht eingerichtet (Funktion „market“ fehlt).')
      if (status) throw new AppError('Die Kursquelle ist gerade nicht erreichbar.')
      throw error
    }
    return data as T
  }
  return {
    demo: false,
    async load() {
      // Erst die kleine Kennung abfragen und nur bei Änderungen alles laden. Sie wird VOR den Daten gelesen:
      // Kommt dazwischen eine Buchung hinzu, weicht die nächste Kennung ab und es wird erneut geladen.
      const v = await sb.rpc('depot_version')
      if (v.error?.message.includes('MFA_REQUIRED')) {
        // Auf einem anderen Gerät wurde der Code eingerichtet: Anmeldung erneuern, dann fragt die App danach.
        if ((await sb.auth.refreshSession()).error) await sb.auth.signOut({ scope: 'local' })
        throw v.error
      }
      const version = v.error ? null : (v.data as string) // Datenbank ohne diese Funktion: wie bisher immer alles laden
      if (version && last?.version === version) return last.depot
      const [securities, transactions] = await Promise.all([all<Security>('securities', SEC), all<Transaction>('transactions', TX)])
      const depot = { securities, transactions }
      last = version ? { version, depot } : null
      return depot
    },
    async log() {
      const { data, error } = await sb.from('transaction_log').select('id,transaction_id,action,security,before,after,at').order('id', { ascending: false }).limit(200)
      if (error?.code === '42P01' || error?.code === 'PGRST205') return null
      if (error) throw error
      return data as unknown as LogEntry[]
    },
    async addTransaction(s, t) { check(await sb.rpc('record_transaction', { p_security: s, p_transaction: t })) },
    async updateTransaction(old, t) {
      const { id: _id, import_ref: _ref, ...values } = t
      // Nur speichern, wenn die Buchung seit dem Öffnen nicht anderswo geändert wurde.
      const rows = check(await sb.from('transactions').update(values).eq('id', old.id).eq('updated_at', old.updated_at).select('id'))
      if (!rows?.length) throw new AppError('Diese Buchung wurde inzwischen auf einem anderen Gerät geändert oder gelöscht. Der aktuelle Stand wird geladen.')
    },
    async deleteTransaction(id) { check(await sb.from('transactions').delete().eq('id', id)) },
    async addSecurity(s) {
      const { error } = await sb.from('securities').insert(s)
      if (error?.code === '23505') check(await sb.from('securities').update({ watched: true }).eq('symbol', s.symbol))
      else if (error) throw error
    },
    async updateSecurity(id, patch) { check(await sb.from('securities').update(patch).eq('id', id)) },
    async deleteSecurity(id) { check(await sb.from('securities').delete().eq('id', id)) },
    async importData(p) { return check(await sb.rpc('import_data', { p_securities: p.securities, p_transactions: p.transactions })) },
    async deleteAll() { check(await sb.rpc('delete_all_data')) },
    async extras(): Promise<Extras | null> {
      const missing = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205' || e?.code === 'PGRST202'
      const [s, y, a, r] = await Promise.all([sb.from('user_settings').select('prefs,alert_email').maybeSingle(), sb.from('tax_years').select('*').order('year'), sb.from('alerts').select(ALERT).order('created_at'), sb.rpc('alert_status')])
      for (const x of [s, y, a, r]) { if (missing(x.error)) return null; if (x.error) throw x.error }
      const run = r.data as { last_run: string | null; last_result: string | null } | null
      return { prefs: (s.data?.prefs ?? {}) as Prefs, alertEmail: s.data?.alert_email ?? null, taxYears: ((y.data ?? []) as Record<string, unknown>[]).map(toYear), alerts: (a.data ?? []) as unknown as Alert[], lastRun: run?.last_run ?? null, lastResult: run?.last_result ?? null }
    },
    async savePrefs(p) { check(await sb.rpc('save_prefs', { p_prefs: p })) },
    async saveAlertEmail(e) { check(await sb.rpc('save_alert_email', { p_email: e })) },
    async saveTaxYear(y) { check(await sb.from('tax_years').upsert(y, { onConflict: 'user_id,year' })) },
    async addAlert(a) {
      const { error } = await sb.from('alerts').insert(a)
      if (error?.code === '23505') throw new AppError('Für dieses Ziel gibt es schon einen Alarm.')
      if (error) throw error
    },
    async updateAlert(id, p) {
      const { error } = await sb.from('alerts').update(p).eq('id', id)
      if (error?.code === '23505') throw new AppError('Für dieses Ziel gibt es schon einen Alarm.')
      if (error) throw error
    },
    async alertLog(): Promise<AlertLogData | null> {
      const [e, r] = await Promise.all([sb.from('alert_events').select('id,alert_id,symbol,name,event,detail,at').order('id', { ascending: false }).limit(100), sb.rpc('recent_alert_runs')])
      for (const x of [e, r]) { if (x.error && ['42P01', 'PGRST205', 'PGRST202'].includes(x.error.code)) return null; if (x.error) throw x.error }
      return { events: e.data as unknown as AlertEvent[], runs: r.data as AlertLogData['runs'] }
    },
    async deleteAlert(id) { check(await sb.from('alerts').delete().eq('id', id)) },
    testAlertMail: () => market({ action: 'test-alert-mail' }),
    async restoreExtras(x) { check(await sb.rpc('restore_extras', { p_extras: x })) },
    async safety() {
      const [b, q] = await Promise.all([sb.from('backups').select('id,created_at,securities,transactions,bytes').order('id', { ascending: false }).limit(8), sb.from('source_status').select('source,last_ok,last_error_at,last_error').order('source')])
      for (const x of [b, q]) { if (x.error && ['42P01', 'PGRST205'].includes(x.error.code)) return null; if (x.error) throw x.error }
      return { backups: b.data as unknown as BackupInfo[], sources: q.data as unknown as SourceStatus[] }
    },
    async backup(id) {
      const { data, error } = await sb.from('backups').select('payload').eq('id', id).maybeSingle()
      if (error) throw error
      if (!data) throw new AppError('Diese Sicherung gibt es nicht mehr.')
      return data.payload
    },
    quotes: symbols => market({ action: 'quotes', symbols }),
    history: (symbols, from) => market({ action: 'history', symbols, from }),
    fx: (currencies, from) => market({ action: 'fx', currencies, from }),
    intraday: async (symbol, range) => (await market<{ intraday: Intraday | null }>({ action: 'intraday', symbol, range })).intraday,
    search: async q => (await market<{ hits: [] }>({ action: 'search', q })).hits,
  }
}
