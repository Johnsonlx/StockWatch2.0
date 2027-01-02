import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import type { Access } from '../core/access'
import type { ErrorEntry } from '../core/errors'
import type { Alert, AlertChannel, AlertEvent, AlertLogData, BackupInfo, CashEntry, DepotInfo, EarningsDate, Extras, Intraday, LogEntry, PlanRun, Prefs, PushDevice, Profile, SavingsPlan, SourceStatus, TaxYear, Security, Transaction } from '../core/types'
import { AppError, type Depot, type NewsResult, type Store } from './store'

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined
export const configured = !!URL && !!KEY && !URL.includes('DEIN-PROJEKT')
/** Name, unter dem Supabase die eigene Anmeldung ablegt. Andere Seiten derselben Adresse können weitere Anmeldungen im Speicher haben. */
export const SESSION_KEY = configured ? `sb-${new globalThis.URL(URL!).hostname.split('.')[0]}-auth-token` : ''
export const client: SupabaseClient | null = configured ? createClient(URL!, KEY!, { auth: { storageKey: SESSION_KEY } }) : null

// Dezimalzahlen als Text laden, damit unterwegs keine Stelle verloren geht.
const OLD_SEC = 'id,symbol,name,currency,exchange,watched,sell_target::text,buy_target::text,note,created_at,updated_at'
const SEC_56 = `${OLD_SEC},sector,country,asset_class,target_weight::text`, SEC = `${SEC_56},tax_class`
const OLD_TX = 'id,security_id,kind,trade_date,trade_time,quantity::text,price::text,amount::text,ratio::text,currency,fx_rate::text,fee::text,tax::text,note,import_ref,created_at,updated_at'
const TX = `${OLD_TX},depot_id,to_depot_id`
const DEPOT = 'id,name,is_main,archived,cash_since,import_ref,created_at'
const CASH = 'id,depot_id,kind,entry_date,amount::text,tax::text,note,import_ref,created_at'
const PLAN = 'id,security_id,depot_id,amount::text,fee::text,rhythm,start_date,end_date,active,import_ref,created_at'
const ALERT = 'id,security_id,kind,price::text,enabled,waiting,triggered_at,triggered_price::text,quote_at,mail_state,mail_error,created_at', ALERT_NEW = ALERT + ',paused,channel'
const PAGE = 1000

// `*` statt fester Spalten: funktioniert auch, bevor die Spalten aus 4.3 angelegt sind. Beträge mit Cent überstehen das ohne Verlust.
const text = (v: unknown) => (v == null ? null : String(v))
const toYear = (r: Record<string, unknown>): TaxYear => ({ year: Number(r.year), allowance: String(r.allowance), external: String(r.external), bank_used: text(r.bank_used), orders: text(r.orders), foreign_tax: text(r.foreign_tax), bank_loss_shares: text(r.bank_loss_shares), bank_loss_other: text(r.bank_loss_other), note: String(r.note ?? '') })

/** Ist ein Code eingerichtet, in dieser Anmeldung aber noch nicht eingegeben? Durchgesetzt wird das in der Datenbank. */
export function needsCode(s: Session | null | undefined): boolean {
  if (!s?.user.factors?.some(f => f.status === 'verified')) return false
  try { return JSON.parse(atob(s.access_token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))).aal !== 'aal2' } catch { return true }
}

export function supabaseStore(sb: SupabaseClient): Store {
  let last: { version: string; depot: Depot } | null = null
  /** Supabase liefert höchstens 1000 Zeilen je Abruf; ohne Blättern fehlten Buchungen unbemerkt. */
  async function all<T>(table: string, columns: string, order = 'id'): Promise<T[]> {
    const out: T[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await sb.from(table).select(columns).order(order).range(from, from + PAGE - 1)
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
      if (status === 429) throw Object.assign(new AppError('Zu viele Kursabfragen in kurzer Zeit. Bitte eine Minute warten.'), { status })
      if (status) throw Object.assign(new AppError('Die Kursquelle ist gerade nicht erreichbar.'), { status })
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
      let classified = true, taxed = true
      // Fehlende Spalten einer älteren Datenbank werden leer ergänzt.
      const older = (columns: string, fill: Partial<Security>) => async (e: { code?: string }) => { if (e?.code !== '42703') throw e; return (await all<Security>('securities', columns)).map(s => ({ ...s, ...fill })) }
      const securities = all<Security>('securities', SEC)
        .catch(async e => { const r = await older(SEC_56, { tax_class: null })(e); taxed = false; return r })
        .catch(async e => { const r = await older(OLD_SEC, { sector: null, country: null, asset_class: null, target_weight: null, tax_class: null })(e); classified = taxed = false; return r })
      const depot = await Promise.all([securities, all<Transaction>('transactions', TX), all<DepotInfo>('depots', DEPOT, 'created_at'), all<CashEntry>('cash_entries', CASH), all<SavingsPlan>('savings_plans', PLAN), all<PlanRun>('plan_runs', 'plan_id,due_date,status,transaction_id', 'plan_id,due_date')])
        .then(async ([securities, transactions, depots, cash, plans, runs]): Promise<Depot> => {
          if (depots.length) return { securities, transactions, depots, cash, plans, runs, extended: true, classified, taxed }
          // neues Konto: das Hauptdepot entsteht beim ersten Laden
          check(await sb.rpc('my_main_depot'))
          return { securities, transactions, depots: await all<DepotInfo>('depots', DEPOT, 'created_at'), cash, plans, runs, extended: true, classified, taxed }
        }, async (e: { code?: string }): Promise<Depot> => {
          if (!['42703', '42P01', 'PGRST204', 'PGRST205'].includes(e?.code ?? '')) throw e
          // Datenbank vor Version 5.5: alles liegt in einem Depot
          const old = await all<Transaction>('transactions', OLD_TX)
          return { securities: await securities, transactions: old.map(t => ({ ...t, depot_id: 'main', to_depot_id: null })), depots: [{ id: 'main', name: 'Hauptdepot', is_main: true, archived: false, cash_since: null, import_ref: null, created_at: '' }], cash: [], plans: [], runs: [], extended: false, classified, taxed }
        })
      last = version ? { version, depot } : null
      return depot
    },
    async log() {
      const { data, error } = await sb.from('transaction_log').select('id,transaction_id,action,security,before,after,at').order('id', { ascending: false }).limit(200)
      if (error?.code === '42P01' || error?.code === 'PGRST205') return null
      if (error) throw error
      return data as unknown as LogEntry[]
    },
    async addTransaction(s, t, plan) {
      if (!plan) return void check(await sb.rpc('record_transaction', { p_security: s, p_transaction: t }))
      if (!check(await sb.rpc('book_plan', { p_plan: plan.id, p_due: plan.due, p_security: s, p_transaction: t }))) throw new AppError('Dieser Termin ist schon erledigt, vermutlich auf einem anderen Gerät. Es wurde nichts gebucht.')
    },
    async updateTransaction(old, t) {
      const { id: _id, import_ref: _ref, ...rest } = t, { depot_id: _d, to_depot_id: _t, ...without } = rest, values = old.depot_id === 'main' ? without : rest
      // Nur speichern, wenn die Buchung seit dem Öffnen nicht anderswo geändert wurde.
      const rows = check(await sb.from('transactions').update(values).eq('id', old.id).eq('updated_at', old.updated_at).select('id'))
      if (!rows?.length) throw new AppError('Diese Buchung wurde inzwischen auf einem anderen Gerät geändert oder gelöscht. Der aktuelle Stand wird geladen.')
    },
    async deleteTransaction(id) { check(await sb.from('transactions').delete().eq('id', id)) },
    async saveDepot({ id, ...d }) {
      // Neue Depots haben noch keine Zeile; ein Ändern trifft dann nichts und legt an.
      if (!check(await sb.from('depots').update(d).eq('id', id).select('id'))?.length) check(await sb.from('depots').insert({ id, ...d }))
    },
    async saveCash(e) { check(await sb.from('cash_entries').upsert(e, { onConflict: 'id' })) },
    async deleteCash(id) { check(await sb.from('cash_entries').delete().eq('id', id)) },
    async savePlan(p) { check(await sb.from('savings_plans').upsert(p, { onConflict: 'id' })) },
    async deletePlan(id) { check(await sb.from('savings_plans').delete().eq('id', id)) },
    async closePlanDate(r) {
      const { error } = await sb.from('plan_runs').insert(r)
      if (error && error.code !== '23505') throw error
    },
    async reopenPlanDate(id, due) { check(await sb.from('plan_runs').delete().eq('plan_id', id).eq('due_date', due)) },
    async addSecurity(s) {
      const { error } = await sb.from('securities').insert(s)
      if (error?.code === '23505') check(await sb.from('securities').update({ watched: true }).eq('symbol', s.symbol))
      else if (error) throw error
    },
    async updateSecurity(id, patch) { check(await sb.from('securities').update(patch).eq('id', id)) },
    async deleteSecurity(id) { check(await sb.from('securities').delete().eq('id', id)) },
    async importData(p) { return check(await sb.rpc('import_data', { p_securities: p.securities, p_transactions: p.transactions, ...(p.depots ? { p_more: { depots: p.depots, cash: p.cash ?? [], plans: p.plans ?? [] } } : {}) })) },
    async deleteAll() { check(await sb.rpc('delete_all_data')) },
    async extras(): Promise<Extras | null> {
      const missing = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205' || e?.code === 'PGRST202'
      // Datenbank vor 5.16 kennt Pausieren und Nachrichtenweg je Alarm noch nicht
      const list = async () => { const x = await sb.from('alerts').select(ALERT_NEW).order('created_at'); return x.error?.code === '42703' ? { ...(await sb.from('alerts').select(ALERT).order('created_at')), old: true } : { ...x, old: false } }
      const [s, y, a, r] = await Promise.all([sb.from('user_settings').select('*').maybeSingle(), sb.from('tax_years').select('*').order('year'), list(), sb.rpc('alert_status')])
      for (const x of [s, y, a, r]) { if (missing(x.error)) return null; if (x.error) throw x.error }
      const run = r.data as { last_run: string | null; last_result: string | null } | null
      return { prefs: (s.data?.prefs ?? {}) as Prefs, alertEmail: s.data?.alert_email ?? null, alertChannel: (s.data?.alert_channel ?? 'mail') as AlertChannel, taxYears: ((y.data ?? []) as Record<string, unknown>[]).map(toYear), alerts: (a.data ?? []) as unknown as Alert[], alertExtras: !a.old, lastRun: run?.last_run ?? null, lastResult: run?.last_result ?? null }
    },
    async savePrefs(p) { check(await sb.rpc('save_prefs', { p_prefs: p })) },
    async saveAlertEmail(e) { check(await sb.rpc('save_alert_email', { p_email: e })) },
    async saveTaxYear({ bank_loss_shares, bank_loss_other, ...rest }) {
      const y = bank_loss_shares === undefined ? rest : { ...rest, bank_loss_shares, bank_loss_other } // Datenbank vor 5.7 kennt die Spalten nicht
      check(await sb.from('tax_years').upsert(y, { onConflict: 'user_id,year' }))
    },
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
    async saveAlertChannel(c) { check(await sb.rpc('save_alert_channel', { p_channel: c })) },
    async push() {
      const { data, error } = await sb.from('push_subscriptions').select('endpoint,label,created_at').order('created_at')
      if (error?.code === '42P01' || error?.code === 'PGRST205') return null
      if (error) throw error
      // Der Kursdienst vor 5.8 kennt die Aktion nicht.
      const key = await market<{ key: string }>({ action: 'push-key' }).then(r => r.key, e => { if ([400, 502].includes((e as { status?: number }).status ?? 0)) return null; throw e })
      return { key, devices: data as unknown as PushDevice[] }
    },
    async savePush(p) { check(await sb.rpc('save_push', { p_endpoint: p.endpoint, p_p256dh: p.p256dh, p_auth: p.auth, p_label: p.label })) },
    async deletePush(endpoint) { check(await sb.from('push_subscriptions').delete().eq('endpoint', endpoint)) },
    testPush: () => market({ action: 'test-push' }),
    async logError(r) { check(await sb.from('client_errors').insert(r)) },
    async errors() {
      const { data, error } = await sb.from('client_errors').select('id,at,version,page,message,place,browser').order('id', { ascending: false }).limit(50)
      if (error?.code === '42P01' || error?.code === 'PGRST205') return null
      if (error) throw error
      return data as unknown as ErrorEntry[]
    },
    async clearErrors() { check(await sb.from('client_errors').delete().gte('id', 0)) },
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
    async access() {
      const { data, error } = await sb.rpc('my_access')
      if (error?.code === 'PGRST202' || error?.code === '42883') return null
      if (error) throw error
      return data as Access
    },
    async admin(call, ...args) {
      if (call !== 'admin-password' && call !== 'admin-delete') return check(await sb.rpc(call, (args[0] ?? {}) as object))
      const { data, error } = await sb.functions.invoke('market', { body: { action: call, ...(args[0] as object) } })
      if (error) { const r = (error as { context?: Response }).context, why = r ? await r.json().then(j => String(j?.error ?? ''), () => '') : ''; throw why === 'Unbekannte Aktion' ? new AppError('Dafür muss die Funktion „market“ in Supabase aktualisiert werden.') : why ? new Error(why) : error }
      return data
    },
    quotes: symbols => market({ action: 'quotes', symbols }),
    history: (symbols, from) => market({ action: 'history', symbols, from }),
    fx: (currencies, from) => market({ action: 'fx', currencies, from }),
    intraday: async (symbol, range) => (await market<{ intraday: Intraday | null }>({ action: 'intraday', symbol, range })).intraday,
    async profiles(symbols) {
      try { return (await market<{ profiles: Record<string, Profile> }>({ action: 'profile', symbols })).profiles }
      catch (e) { if ((e as { status?: number }).status === 400) return null; throw e } // Kursdienst vor 5.6 kennt die Aktion nicht
    },
    async earnings(symbols) {
      try { return await market<{ earnings: Record<string, EarningsDate[]>; keyed: boolean }>({ action: 'earnings', symbols }) }
      catch (e) { if ((e as { status?: number }).status === 400) return null; throw e }
    },
    async news(symbols, fresh = false) {
      try { return await market<NewsResult>({ action: 'news', symbols, ...(fresh && { fresh }) }) }
      catch (e) { if ((e as { status?: number }).status === 400) return null; throw e } // Kursdienst vor 6.2
    },
    search: async q => (await market<{ hits: [] }>({ action: 'search', q })).hits,
  }
}
