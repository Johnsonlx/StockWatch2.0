import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { readLegacyCloud } from '../core/legacy'
import type { Intraday, Security, Transaction } from '../core/types'
import { AppError, type Store } from './store'

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined
export const configured = !!URL && !!KEY && !URL.includes('DEIN-PROJEKT')
export const client: SupabaseClient | null = configured ? createClient(URL!, KEY!) : null

// Dezimalzahlen als Text laden, damit unterwegs keine Stelle verloren geht.
const SEC = 'id,symbol,name,currency,exchange,watched,sell_target::text,buy_target::text,note,created_at,updated_at'
const TX = 'id,security_id,kind,trade_date,trade_time,quantity::text,price::text,amount::text,ratio::text,currency,fx_rate::text,fee::text,tax::text,note,import_ref,created_at,updated_at'
const PAGE = 1000

export function supabaseStore(sb: SupabaseClient): Store {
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
      const [securities, transactions] = await Promise.all([all<Security>('securities', SEC), all<Transaction>('transactions', TX)])
      return { securities, transactions }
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
    async loadLegacyCloud() {
      const [p, u] = await Promise.all([sb.from('sw_portfolio').select('*'), sb.from('sw_userdata').select('*').maybeSingle()])
      if (p.error) return null // Tabellen der Vorversion gibt es in diesem Projekt nicht
      return p.data.length || u.data ? readLegacyCloud(p.data, u.data) : null
    },
    quotes: symbols => market({ action: 'quotes', symbols }),
    history: (symbols, from) => market({ action: 'history', symbols, from }),
    fx: (currencies, from) => market({ action: 'fx', currencies, from }),
    intraday: async (symbol, range) => (await market<{ intraday: Intraday | null }>({ action: 'intraday', symbol, range })).intraday,
    search: async q => (await market<{ hits: [] }>({ action: 'search', q })).hits,
  }
}
