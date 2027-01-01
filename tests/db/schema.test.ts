import { randomUUID } from 'node:crypto'
import type pg from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asRole, startPostgres } from '../stack/postgres'

let db: Awaited<ReturnType<typeof startPostgres>>
let a = '', b = ''
beforeAll(async () => { db = await startPostgres(55431) })
afterAll(() => db?.stop())
beforeEach(async () => {
  const r = await db.pool.query(`insert into auth.users (email) values ($1), ($2) returning id`, [randomUUID(), randomUUID()])
  a = r.rows[0].id; b = r.rows[1].id
})
const as = <T,>(uid: string, fn: (c: pg.PoolClient) => Promise<T>) => asRole(db.pool, 'authenticated', uid, fn)
const T = (o: object) => ({ id: randomUUID(), kind: 'buy', trade_date: '2026-01-02', quantity: '10', price: '100', currency: 'EUR', fx_rate: '1', ...o })
const S = { symbol: 'SAP.DE', name: 'SAP SE', currency: 'EUR', exchange: 'XETRA' }
const record = (uid: string, t: object, s: object = S) => as(uid, async c => (await c.query('select public.record_transaction($1, $2) id', [s, T(t)])).rows[0].id as string)
const count = (uid: string) => as(uid, async c => Number((await c.query('select count(*) n from public.transactions')).rows[0].n))

/** zweites Depot mit Konto, Übertrag, Sparplan samt erledigten Terminen */
async function fill(uid: string) {
  return as(uid, async c => {
    const d1 = (await c.query('select public.my_main_depot() id')).rows[0].id, d2 = (await c.query(`insert into public.depots (name, cash_since) values ('Zweites', '2026-01-01') returning id`)).rows[0].id
    const s = { ...S, symbol: 'BMW.DE' }, book = T({ depot_id: d2, trade_date: '2026-02-02', quantity: '1', price: '99' })
    const sid = (await c.query('select public.record_transaction($1, $2) id', [s, T({ depot_id: d1 })])).rows[0].id
    await c.query('select public.record_transaction($1, $2)', [s, T({ kind: 'transfer', depot_id: d1, to_depot_id: d2, price: null, quantity: '4.5', trade_date: '2026-01-05' })])
    await c.query(`insert into public.cash_entries (depot_id, kind, entry_date, amount, tax) values ($1, 'deposit', '2026-01-01', 1000.50, 0), ($1, 'interest', '2026-01-31', 2, 0.5)`, [d2])
    const plan = (await c.query(`insert into public.savings_plans (security_id, depot_id, amount, fee, rhythm, start_date) values ($1, $2, 100, 1, 'month', '2026-01-31') returning id`, [sid, d2])).rows[0].id
    await c.query(`insert into public.plan_runs (plan_id, due_date, status) values ($1, '2026-01-31', 'skipped')`, [plan])
    const booked = (await c.query('select public.book_plan($1, $2, $3, $4) r', [plan, '2026-02-28', s, book])).rows[0].r
    return { d1, d2, sid, plan, booked, tx: book.id }
  })
}

describe('Buchungen', () => {
  it('legt Wertpapier und Buchung an, ein Wertpapier je Symbol', async () => {
    const x = await record(a, {}), y = await record(a, { trade_date: '2026-01-03' })
    expect(x).toBe(y)
    expect(await count(a)).toBe(2)
  })
  it('gleiche Buchungs-id bucht nicht doppelt (Doppelklick, Wiederholung nach Netzabbruch)', async () => {
    const id = randomUUID()
    await record(a, { id }); await record(a, { id })
    expect(await count(a)).toBe(1)
  })
  it('verhindert Überverkauf', async () => {
    await record(a, {})
    await expect(record(a, { kind: 'sell', trade_date: '2026-01-03', quantity: '10.001' })).rejects.toThrow('OVERSOLD')
    await record(a, { kind: 'sell', trade_date: '2026-01-03' })
    expect(await count(a)).toBe(2)
  })
  it('verhindert Verkauf vor dem Kauf und Löschen eines bereits verkauften Kaufs', async () => {
    const id = randomUUID()
    await record(a, { id })
    await expect(record(a, { kind: 'sell', trade_date: '2026-01-01', quantity: '1' })).rejects.toThrow('OVERSOLD')
    await record(a, { kind: 'sell', trade_date: '2026-01-05', quantity: '4' })
    await expect(as(a, c => c.query('delete from public.transactions where id = $1', [id]))).rejects.toThrow('OVERSOLD')
    await expect(as(a, c => c.query('update public.transactions set quantity = 3 where id = $1', [id]))).rejects.toThrow('OVERSOLD')
    await expect(as(a, c => c.query(`update public.transactions set trade_date = '2026-01-06' where id = $1`, [id]))).rejects.toThrow('OVERSOLD')
    await as(a, c => c.query('update public.transactions set quantity = 4 where id = $1', [id]))
  })
  it('berücksichtigt Splits', async () => {
    await record(a, {})
    await record(a, { kind: 'split', trade_date: '2026-01-05', quantity: null, price: null, ratio: '4' })
    await record(a, { kind: 'sell', trade_date: '2026-01-06', quantity: '40' })
    await expect(record(a, { kind: 'sell', trade_date: '2026-01-07', quantity: '1' })).rejects.toThrow('OVERSOLD')
  })
  it('zwei Geräte verkaufen gleichzeitig: nur ein Verkauf gelingt (20 Läufe)', async () => {
    for (let i = 0; i < 20; i++) {
      const s = { ...S, symbol: `R${i}` }
      await record(a, {}, s)
      const r = await Promise.allSettled([1, 2].map(() => record(a, { kind: 'sell', trade_date: '2026-01-05', quantity: '10' }, s)))
      expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    }
  })
  it.each([
    ['negative Stückzahl', { quantity: '-1' }], ['Kurs 0', { price: '0' }], ['Zukunft', { trade_date: '2099-01-01' }], ['EUR mit Umrechnungskurs', { fx_rate: '1.1' }],
    ['Dividende mit Stückzahl', { kind: 'dividend', amount: '5' }], ['Split 1:1', { kind: 'split', quantity: null, price: null, ratio: '1' }], ['unbekannte Art', { kind: 'gift' }], ['negative Gebühr', { fee: '-1' }], ['NaN', { price: 'NaN' }],
  ])('lehnt ab: %s', async (_n, o) => { await expect(record(a, o)).rejects.toThrow() })
  it('bewahrt Nachkommastellen exakt', async () => {
    await record(a, { quantity: '0.123456789', price: '1234.56789' })
    const r = await as(a, c => c.query('select quantity::text q, price::text p from public.transactions'))
    expect(r.rows[0]).toEqual({ q: '0.123456789', p: '1234.56789' })
  })
})

describe('Zugriffsschutz', () => {
  it('fremde Daten sind unsichtbar und unveränderbar', async () => {
    const sid = await record(a, {})
    expect(await count(b)).toBe(0)
    await as(b, async c => {
      expect((await c.query('update public.securities set note = $1', ['x'])).rowCount).toBe(0)
      expect((await c.query('delete from public.transactions')).rowCount).toBe(0)
      await c.query('select public.delete_all_data()')
    })
    expect(await count(a)).toBe(1)
    const t = T({})
    await expect(as(b, c => c.query(`insert into public.transactions (id, security_id, kind, trade_date, quantity, price, currency, fx_rate) values ($1,$2,'buy','2026-01-02',1,1,'EUR',1)`, [t.id, sid]))).rejects.toThrow()
    await expect(as(b, c => c.query(`insert into public.securities (user_id, symbol, name, currency) values ($1,'X','X','EUR')`, [a]))).rejects.toThrow('row-level security')
  })
  it('Besitzer lässt sich nicht umschreiben', async () => {
    await record(a, {})
    await as(a, c => c.query('update public.securities set user_id = $1', [b])).catch(() => {})
    expect(await count(a)).toBe(1)
    expect((await as(b, c => c.query('select * from public.securities'))).rowCount).toBe(0)
  })
  it('ohne Anmeldung kein Zugriff', async () => {
    for (const q of ['select * from public.securities', 'select * from public.transactions', 'select * from public.market_cache', 'select public.delete_all_data()', `select public.import_data('[]','[]')`])
      await expect(asRole(db.pool, 'anon', null, c => c.query(q)), q).rejects.toThrow('permission denied')
  })
  it('Kursspeicher ist nur für den Server zugänglich', async () => {
    await expect(as(a, c => c.query('select * from public.market_cache'))).rejects.toThrow('permission denied')
    await asRole(db.pool, 'service_role', null, c => c.query(`insert into public.market_cache (key, payload) values ('t', '{}')`))
  })
})

describe('Import', () => {
  const secs = [S], txs = [T({ symbol: 'SAP.DE', import_ref: 'legacy:1' }), T({ symbol: 'SAP.DE', import_ref: 'legacy:2', kind: 'sell', trade_date: '2026-01-02' })]
  const imp = (uid: string, s: object[], t: object[]) => as(uid, async c => (await c.query('select public.import_data($1::jsonb, $2::jsonb) r', [JSON.stringify(s), JSON.stringify(t)])).rows[0].r)
  it('ist wiederholbar', async () => {
    expect(await imp(a, secs, txs)).toMatchObject({ securities: 1, transactions: 2, skipped: 0 })
    expect(await imp(a, secs, txs)).toMatchObject({ securities: 0, transactions: 0, skipped: 2 })
  })
  it('ist ganz oder gar nicht', async () => {
    await expect(imp(a, secs, [...txs, T({ symbol: 'SAP.DE', import_ref: 'legacy:3', kind: 'sell', trade_date: '2026-01-03' })])).rejects.toThrow('OVERSOLD')
    await expect(imp(a, secs, [T({ symbol: 'FEHLT', import_ref: 'x' })])).rejects.toThrow()
    expect(await count(a)).toBe(0)
  })
  it('Sicherung in dasselbe Konto verdoppelt nichts, in ein anderes stellt alles her', async () => {
    const id = randomUUID()
    await record(a, { id })
    const backup = [T({ symbol: 'SAP.DE', import_ref: `tx:${id}` })]
    expect((await imp(a, secs, backup)).skipped).toBe(1)
    expect((await imp(b, secs, backup)).transactions).toBe(1)
  })
  it('5000 Buchungen auf 25 Papieren unter 20 s', async () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ ...S, symbol: `M${i}` }))
    const t = Array.from({ length: 5000 }, (_, i) => T({ symbol: `M${i % 25}`, import_ref: `m${i}`, trade_date: '2025-01-02' }))
    const start = Date.now()
    expect((await imp(a, many, t)).transactions).toBe(5000)
    console.log('Importdauer ms', Date.now() - start)
    expect(Date.now() - start).toBeLessThan(20_000)
  })
})

describe('Erweiterungen 4.1', () => {
  beforeEach(async () => { await db.pool.query('truncate public.alerts') })
  const add = async (uid: string, o: object = {}) => { const sid = await record(uid, {}); return as(uid, async c => (await c.query('insert into public.alerts (security_id, kind, price) values ($1, $2, $3) returning id', [sid, (o as { kind?: string }).kind ?? 'below', (o as { price?: number | null }).price === undefined ? 100 : (o as { price: number | null }).price])).rows[0].id as string) }
  const srv = (q: string, p: unknown[] = []) => asRole(db.pool, 'service_role', null, async c => (await c.query(q, p)).rows)
  const open = async () => (await srv('select public.open_alerts() r'))[0].r as { id: string; waiting: boolean; price_limit: number }[]
  it('Migration lässt sich gefahrlos ein zweites Mal ausführen', async () => {
    const id = await add(a), { readFileSync } = await import('node:fs')
    for (const f of ['20261226200000_erweiterungen', '20261226210000_verlauf', '20261226220000_alarmprotokoll', '20261228100000_sicherheit', '20261228200000_depots', '20261228300000_einordnung', '20261228400000_steuer', '20261228500000_app', '20261228600000_grenzen', '20261228700000_einladung', '20261229100000_admin', '20270102100000_alarmstatus']) await db.pool.query(readFileSync(`supabase/migrations/${f}.sql`, 'utf8'))
    expect((await as(a, c => c.query('select id from public.alerts'))).rows).toEqual([{ id }]); expect(await count(a)).toBe(1)
  })
  it('kein UPDATE oder DELETE ohne WHERE: Supabase (safeupdate) lehnt das über die API ab', async () => {
    const { readdirSync, readFileSync } = await import('node:fs')
    for (const f of readdirSync('supabase/migrations')) for (const m of readFileSync(`supabase/migrations/${f}`, 'utf8').replace(/--.*$/gm, '').matchAll(/(?:^|\n|;)\s*(update public\.|delete from public\.)[^;]*;/g)) expect(m[0], f).toMatch(/\bwhere\b/)
  })
  it('Lauf wird vermerkt', async () => {
    await srv(`select public.alert_run_done('0 geprüft')`)
    const r = (await as(a, c => c.query('select public.alert_status() r'))).rows[0].r; expect(r.last_result).toBe('0 geprüft'); expect(r.last_run).toBeTruthy()
  })
  it('fremde Alarme, Einstellungen und Freibeträge sind unsichtbar; Serverfunktionen gesperrt', async () => {
    const id = await add(a)
    await as(a, c => c.query(`select public.save_prefs('{"x":1}')`)); await as(a, c => c.query('insert into public.tax_years (year) values (2026)'))
    for (const t of ['alerts', 'user_settings', 'tax_years']) expect((await as(b, c => c.query(`select * from public.${t}`))).rowCount, t).toBe(0)
    expect((await as(b, c => c.query('delete from public.alerts'))).rowCount).toBe(0)
    for (const q of ['select public.open_alerts()', `select public.trigger_alert('${id}', 1, now())`, 'select * from public.alert_config', `select public.alert_run_done('x')`]) await expect(as(a, c => c.query(q)), q).rejects.toThrow('permission denied')
    await expect(asRole(db.pool, 'anon', null, c => c.query('select public.alert_status()'))).rejects.toThrow('permission denied')
    expect(Object.keys((await as(a, c => c.query('select public.alert_status() r'))).rows[0].r).sort()).toEqual(['last_result', 'last_run'])
  })
  it('löst genau einmal aus und wird nach dem Aktivieren erst nach Verlassen der Grenze scharf', async () => {
    const id = await add(a), fire = async () => (await srv('select public.trigger_alert($1, 99, now()) r', [id]))[0].r
    expect(await Promise.all([fire(), fire(), fire()])).toEqual(expect.arrayContaining([true, false, false]))
    await srv(`select public.alert_mail_result($1, 'sent', '')`, [id]); expect(await open()).toEqual([])
    await as(a, c => c.query('update public.alerts set triggered_at = null, waiting = true, mail_state = null, mail_tries = 0'))
    expect(await fire()).toBe(false); await srv('select public.arm_alert($1)', [id]); expect(await fire()).toBe(true)
  })
  it('fehlgeschlagene Mail wird höchstens fünfmal versucht', async () => {
    const id = await add(a); await srv('select public.trigger_alert($1, 99, now())', [id])
    for (let i = 0; i < 5; i++) { expect(await open()).toHaveLength(1); await srv(`select public.alert_mail_result($1, 'failed', 'x')`, [id]) }
    expect(await open()).toEqual([])
  })
  it('Alarm für das Kauflimit folgt der Aktie und ist nach Änderung wieder scharf', async () => {
    const id = await add(a, { kind: 'buy', price: null }); expect(await open()).toEqual([])
    await as(a, c => c.query('update public.securities set buy_target = 90')); expect((await open())[0]!.price_limit).toBe(90)
    await srv('select public.trigger_alert($1, 89, now())', [id]); await srv(`select public.alert_mail_result($1, 'sent', '')`, [id]); expect(await open()).toEqual([])
    await as(a, c => c.query('update public.securities set buy_target = 80')); expect((await open())[0]!.price_limit).toBe(80)
    await expect(add(a, { kind: 'buy', price: null })).rejects.toThrow('alerts_one_per_target')
  })
  it('Einstellungen zweier Geräte ergänzen sich; ungültige Adresse abgelehnt', async () => {
    await as(a, c => c.query(`select public.save_prefs('{"benchmark":1}')`)); await as(a, c => c.query(`select public.save_prefs('{"assigned":2}')`))
    expect((await as(a, c => c.query('select prefs from public.user_settings'))).rows[0].prefs).toEqual({ benchmark: 1, assigned: 2 })
    await expect(as(a, c => c.query(`select public.save_alert_email('a@b.de, c@d.de')`))).rejects.toThrow()
  })
  it('Wiederherstellung ergänzt, überschreibt nichts und verdoppelt nichts; Löschen entfernt alles', async () => {
    await record(a, {}); await as(a, c => c.query('insert into public.tax_years (year, allowance) values (2026, 2000)'))
    const x = JSON.stringify({ prefs: { k: 1 }, alert_email: 'a@b.de', tax_years: [{ year: 2026, allowance: '1000', external: '0' }, { year: 2025, allowance: '1000', external: '5' }], alerts: [{ symbol: 'SAP.DE', kind: 'above', price: '300', enabled: true }] })
    for (let i = 0; i < 2; i++) await as(a, c => c.query('select public.restore_extras($1::jsonb)', [x]))
    expect((await as(a, c => c.query('select year, allowance::int a from public.tax_years order by year'))).rows).toEqual([{ year: 2025, a: 1000 }, { year: 2026, a: 2000 }])
    expect((await as(a, c => c.query('select 1 from public.alerts'))).rowCount).toBe(1)
    await as(a, c => c.query('select public.delete_all_data()'))
    for (const t of ['alerts', 'user_settings', 'tax_years', 'securities']) expect((await as(a, c => c.query(`select 1 from public.${t}`))).rowCount, t).toBe(0)
  })
})

describe('Änderungsverlauf 4.2', () => {
  const log = async (uid: string) => (await as(uid, c => c.query('select action, security, before, after from public.transaction_log order by id'))).rows
  it('hält Änderung und Löschung mit exakten Werten fest, Speichern ohne Änderung nicht', async () => {
    await record(a, { price: '1.123456789012' }); await as(a, c => c.query(`update public.transactions set note = note`)); expect(await log(a)).toHaveLength(0)
    await as(a, c => c.query(`update public.transactions set price = 2`)); await as(a, c => c.query('delete from public.transactions'))
    const l = await log(a); expect(l.map(x => x.action)).toEqual(['update', 'delete']); expect(l[0].before.price).toBe('1.123456789012'); expect(l[0].after.price).toBe('2'); expect(l[1].security.symbol).toBe('SAP.DE')
  })
  it('Aktie löschen hält jede Buchung einmal fest; Konto löschen hinterlässt nichts und scheitert nicht', async () => {
    await record(a, {}); await record(a, {}); await as(a, c => c.query('delete from public.securities')); expect(await log(a)).toHaveLength(2)
    await record(a, {}); await db.pool.query('delete from auth.users where id = $1', [a]); expect((await db.pool.query('select 1 from public.transaction_log where user_id = $1', [a])).rowCount).toBe(0)
  })
  it('fremd unsichtbar, nicht fälschbar, abgelehnte Änderung ohne Eintrag, „Alles löschen“ leert ihn', async () => {
    await record(a, {}); await record(a, { kind: 'sell', trade_date: '2026-01-03' })
    await expect(as(a, c => c.query(`delete from public.transactions where kind = 'buy'`))).rejects.toThrow('OVERSOLD'); expect(await log(a)).toHaveLength(0)
    await as(a, c => c.query(`delete from public.transactions where kind = 'sell'`)); expect(await log(a)).toHaveLength(1); expect(await log(b)).toHaveLength(0)
    await expect(as(a, c => c.query(`update public.transaction_log set action = 'update'`))).rejects.toThrow('permission denied')
    await expect(as(a, c => c.query(`insert into public.transaction_log (user_id, transaction_id, action, security, before) values ($1, $1, 'delete', '{}', '{}')`, [a]))).rejects.toThrow('permission denied')
    await as(a, c => c.query('select public.delete_all_data()')); expect(await log(a)).toHaveLength(0)
  })
  it('Kennung ändert sich bei jeder Änderung und nur dann', async () => {
    const v = async () => (await as(a, c => c.query('select public.depot_version() v'))).rows[0].v
    const seen = [await v()]; await record(a, {}); seen.push(await v()); expect(await v()).toBe(seen[1]); await as(a, c => c.query(`update public.transactions set note = 'x'`)); seen.push(await v()); await as(a, c => c.query('update public.securities set watched = true')); seen.push(await v()); await as(a, c => c.query('delete from public.transactions')); seen.push(await v())
    expect(new Set(seen).size).toBe(5); const mine = await v(); await record(b, {}); expect(await v()).toBe(mine)
  })
})

describe('Alarmprotokoll 4.3', () => {
  const srv = (q: string, p: unknown[] = []) => asRole(db.pool, 'service_role', null, async c => (await c.query(q, p)).rows)
  it('hält Auslösung, Versand, Fehlversuche und unmögliche Prüfungen fest; fremd unsichtbar, nicht fälschbar', async () => {
    const sid = await record(a, {}), id = await as(a, async c => (await c.query(`insert into public.alerts (security_id, kind, price) values ($1, 'below', 100) returning id`, [sid])).rows[0].id)
    await srv(`select public.alert_check_failed($1, 'Kein Kurs')`, [id]); await srv(`select public.alert_check_failed($1, 'Kein Kurs')`, [id]) // je Tag nur einmal
    await srv('select public.trigger_alert($1, 99.50, now())', [id]); await srv('select public.trigger_alert($1, 98, now())', [id])
    await srv(`select public.alert_mail_result($1, 'failed', 'weg')`, [id]); await srv(`select public.alert_mail_result($1, 'sent', '')`, [id])
    const ev = async (u: string) => (await as(u, c => c.query('select event, detail, symbol from public.alert_events order by id'))).rows
    expect((await ev(a)).map(e => [e.event, e.detail])).toEqual([['check_failed', 'Kein Kurs'], ['triggered', '99.5'], ['mail_failed', 'Versuch 1 von 5: weg'], ['mail_sent', '']])
    expect(await ev(b)).toEqual([]); await as(a, c => c.query('delete from public.alerts')); expect(await ev(a)).toHaveLength(4)
    for (const q of [`select public.log_alert('${id}', 'triggered', '')`, `select public.alert_check_failed('${id}', '')`, 'select * from public.alert_runs', `update public.alert_events set detail = 'x'`]) await expect(as(a, c => c.query(q)), q).rejects.toThrow('permission denied')
    await as(a, c => c.query('select public.delete_all_data()')); expect(await ev(a)).toEqual([])
  })
  it('zeigt die letzten zehn Läufe, neueste zuerst', async () => {
    for (let i = 0; i < 12; i++) await srv('select public.alert_run_done($1)', [`Lauf ${i}`])
    const r = (await as(a, c => c.query('select public.recent_alert_runs() r'))).rows[0].r; expect(r).toHaveLength(10); expect(r[0].result).toBe('Lauf 11')
  })
})

describe('Anmeldung in zwei Schritten 5.4', () => {
  const factor = (uid: string, status = 'verified') => db.pool.query('insert into auth.mfa_factors (user_id, status) values ($1, $2)', [uid, status])
  const with2 = <T,>(uid: string, fn: (c: pg.PoolClient) => Promise<T>) => asRole(db.pool, 'authenticated', uid, fn, 'aal2')
  it('jede für Nutzer erreichbare Tabelle hat Zugriffsregeln und die Code-Sperre', async () => {
    const r = await db.pool.query(`select c.relname, c.relrowsecurity, exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'mfa_gate' and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL') gate
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, 'select, insert, update, delete')`)
    expect(r.rows.length).toBeGreaterThanOrEqual(11)
    for (const t of r.rows) expect([t.relname, t.relrowsecurity, t.gate]).toEqual([t.relname, true, true])
  })
  it('ohne eingerichteten Code bleibt alles wie bisher, auch bei abgebrochener Einrichtung', async () => {
    await factor(a, 'unverified'); await record(a, {}); expect(await count(a)).toBe(1)
  })
  it('eingerichtet: ohne Code weder lesen noch schreiben, mit Code alles', async () => {
    const sid = await record(a, {}); await as(a, c => c.query(`select public.save_prefs('{"x":1}')`)); await as(a, c => c.query('insert into public.tax_years (year) values (2026)'))
    await as(a, c => c.query(`insert into public.alerts (security_id, kind, price) values ($1, 'above', 5)`, [sid])); await as(a, c => c.query(`update public.transactions set note = 'neu'`)); await db.pool.query('select public.weekly_backup()')
    await db.pool.query(`insert into public.sw_portfolio (id, user_id, symbol, target_price) values ($1::text, $1::uuid, 'X', 1)`, [a])
    await factor(a)
    const tables = ['securities', 'transactions', 'user_settings', 'tax_years', 'alerts', 'transaction_log', 'backups', 'sw_portfolio']
    for (const t of tables) { expect((await as(a, c => c.query(`select * from public.${t}`))).rowCount, t).toBe(0); expect((await with2(a, c => c.query(`select * from public.${t}`))).rowCount, t).toBeGreaterThan(0) }
    for (const t of ['securities', 'transactions', 'backups']) expect((await as(a, c => c.query(`delete from public.${t}`))).rowCount, t).toBe(0)
    expect((await as(a, c => c.query(`update public.securities set note = 'x'`))).rowCount).toBe(0)
    await as(a, c => c.query('select public.delete_all_data()'))
    await expect(record(a, {})).rejects.toThrow(); await expect(as(a, c => c.query('select public.depot_version()'))).rejects.toThrow('MFA_REQUIRED')
    expect((await as(a, c => c.query('select public.alert_status() r, public.recent_alert_runs() l'))).rows[0]).toEqual({ r: null, l: [] })
    expect((await with2(a, c => c.query('select * from public.transactions'))).rowCount).toBe(1)
    await with2(a, c => c.query('select public.depot_version()'))
  })
  it('andere Nutzer sind nicht betroffen, fremde Daten bleiben auch mit Code unsichtbar', async () => {
    await record(a, {}); await record(b, {}); await factor(a)
    expect(await count(b)).toBe(1); expect((await with2(b, c => c.query('select * from public.transactions'))).rowCount).toBe(1)
  })
  it('der Alarmlauf im Hintergrund sieht die Alarme weiter', async () => {
    const sid = await record(a, {}), id = await as(a, async c => (await c.query(`insert into public.alerts (security_id, kind, price) values ($1, 'above', 5) returning id`, [sid])).rows[0].id); await factor(a)
    const srv = (q: string, p: unknown[] = []) => asRole(db.pool, 'service_role', null, async c => (await c.query(q, p)).rows)
    expect((await srv('select public.open_alerts() r'))[0].r.map((x: { id: string }) => x.id)).toContain(id); expect((await srv('select public.trigger_alert($1, 6, now()) r', [id]))[0].r).toBe(true)
  })
  it('Handy verloren: Nach dem Entfernen im SQL-Editor geht es wieder ohne Code', async () => {
    await record(a, {}); await factor(a); expect(await count(a)).toBe(0)
    const mail = (await db.pool.query('select email from auth.users where id = $1', [a])).rows[0].email
    await db.pool.query('delete from auth.mfa_factors where user_id = (select id from auth.users where email = $1)', [mail]); expect(await count(a)).toBe(1)
  })
})

describe('Wöchentliche Sicherung 5.4', () => {
  const list = (uid: string) => as(uid, async c => (await c.query('select id, securities, transactions, bytes, payload from public.backups order by id')).rows)
  const run = () => db.pool.query('select public.weekly_backup()')
  it('hat genau den Inhalt der heruntergeladenen Datei', async () => {
    await record(a, { price: '1.123456789012', trade_time: '09:30' }); await record(a, { kind: 'sell', quantity: '2.50', trade_date: '2026-01-02' }); await record(a, { kind: 'split', trade_date: '2026-01-02', quantity: null, price: null, ratio: '2' })
    const sid = await record(a, { currency: 'USD', fx_rate: '1.0850', note: 'ä"\\' }, { ...S, symbol: 'AAPL', currency: 'USD' })
    await as(a, c => c.query(`update public.securities set sell_target = 250.50, watched = true, sector = 'Technology', country = 'US', asset_class = 'stock', target_weight = 12.50, tax_class = 'equity' where id = $1`, [sid])); await as(a, c => c.query(`insert into public.alerts (security_id, kind, price) values ($1, 'above', 300.10)`, [sid]))
    await as(a, c => c.query(`insert into public.tax_years (year, allowance, external, bank_loss_shares) values (2026, 1000, 12.5, 300.10)`)); await as(a, c => c.query(`select public.save_prefs('{"splitsOk":["X"]}')`)); await as(a, c => c.query(`select public.save_alert_email('a@b.de')`))
    await fill(a)
    await run(); const [b1] = await list(a), { makeBackup, readBackup } = await import('../../src/core/transfer')
    const rows = async (q: string) => (await as(a, c => c.query(q))).rows
    const secs = await rows('select id, symbol, name, currency, exchange, watched, sell_target::text, buy_target::text, note, sector, country, asset_class, target_weight::text, tax_class from public.securities order by id')
    const txs = await rows('select id, security_id, kind, trade_date, trade_time::text, quantity::text, price::text, amount::text, ratio::text, currency, fx_rate::text, fee::text, tax::text, note, import_ref, created_at, depot_id, to_depot_id from public.transactions order by id')
    const depots = await rows('select id, name, is_main, archived, cash_since, import_ref, created_at from public.depots'), cash = await rows('select id, depot_id, kind, entry_date, amount::text, tax::text, note, import_ref, created_at from public.cash_entries')
    const plans = await rows('select id, security_id, depot_id, amount::text, fee::text, rhythm, start_date, end_date, active, import_ref, created_at from public.savings_plans'), runs = await rows('select plan_id, due_date, status, transaction_id from public.plan_runs')
    const x = { prefs: { splitsOk: ['X'] }, alertEmail: 'a@b.de', taxYears: [{ year: 2026, allowance: '1000', external: '12.5', bank_used: null, orders: null, foreign_tax: null, bank_loss_shares: '300.1', bank_loss_other: null, note: '' }], alerts: await rows('select security_id, kind, price::text, enabled from public.alerts'), lastRun: null, lastResult: null }
    const file = JSON.parse(JSON.stringify(makeBackup({ securities: secs, transactions: txs, depots, cash, plans, runs }, b1.payload.exported, x as never)))
    expect(b1.payload).toEqual(file); expect(readBackup(b1.payload).transactions).toHaveLength(7); expect(b1.payload.cash).toHaveLength(2); expect(b1.payload.plans[0].runs).toHaveLength(2); expect([b1.securities, b1.transactions]).toEqual([3, 7]); expect(b1.bytes).toBeGreaterThan(500)
  })
  it('höchstens einmal je Woche, die letzten acht bleiben, ein leeres Depot verdrängt nichts', async () => {
    await record(a, {}); await run(); await run(); expect(await list(a)).toHaveLength(1)
    const first = (await list(a))[0].id
    for (let i = 0; i < 9; i++) { await db.pool.query(`update public.backups set created_at = created_at - interval '7 days' where user_id = $1`, [a]); await run() }
    const l = await list(a); expect(l).toHaveLength(8); expect(l.map(x => x.id)).not.toContain(first)
    await as(a, c => c.query('delete from public.securities')); await db.pool.query(`update public.backups set created_at = created_at - interval '7 days' where user_id = $1`, [a]); await run(); expect(await list(a)).toHaveLength(8)
  })
  it('fremd unsichtbar, nicht fälschbar, Serverfunktionen gesperrt, „Alles löschen“ entfernt sie', async () => {
    await record(a, {}); await run(); expect(await list(b)).toEqual([]); expect((await as(b, c => c.query('delete from public.backups'))).rowCount).toBe(0)
    for (const q of [`update public.backups set bytes = 1`, `insert into public.backups (user_id, securities, transactions, bytes, payload) values ('${a}', 0, 0, 0, '{}')`, `select public.build_backup('${a}')`, 'select public.weekly_backup()', `select public.source_result('Yahoo', null)`]) await expect(as(a, c => c.query(q)), q).rejects.toThrow('permission denied')
    await as(a, c => c.query('select public.delete_all_data()')); expect(await list(a)).toEqual([])
  })
  it('der Zeitplaner führt sie wirklich aus und steht nur einmal im Plan', async ctx => {
    if (!(await db.pool.query(`select 1 from pg_extension where extname = 'pg_cron'`)).rowCount) return ctx.skip()
    const jobs = (await db.pool.query(`select schedule, command from cron.job where jobname = 'stockwatch-sicherung'`)).rows; expect(jobs).toEqual([{ schedule: '15 3 * * 0', command: 'select public.weekly_backup()' }])
    await record(a, {}); await db.pool.query(`select cron.schedule('probe', '1 second', $1)`, [jobs[0].command])
    try { await expect.poll(async () => (await list(a)).length, { timeout: 20_000 }).toBe(1) } finally { await db.pool.query(`select cron.unschedule('probe')`) }
  })
})

describe('Zustand der Kursquellen 5.4', () => {
  it('merkt sich letzten Erfolg und letzten Fehler getrennt', async () => {
    const srv = (e: string | null) => asRole(db.pool, 'service_role', null, c => c.query(`select public.source_result('Test', $1)`, [e]))
    const get = async () => (await as(a, c => c.query(`select * from public.source_status where source = 'Test'`))).rows[0]
    await srv(null); const one = await get(); expect([!!one.last_ok, one.last_error]).toEqual([true, null])
    await srv('HTTP 429'); const two = await get(); expect(two.last_ok).toBe(one.last_ok); expect(two.last_error).toBe('HTTP 429'); expect(two.last_error_at > two.last_ok).toBe(true)
    await srv(null); const three = await get(); expect(three.last_ok > three.last_error_at).toBe(true); expect(three.last_error).toBe('HTTP 429')
  })
})

describe('Depots 5.5', () => {
  const all = async (uid: string, t: string, cols = '*') => (await as(uid, c => c.query(`select ${cols} from public.${t} order by 1`))).rows
  it('ohne Angabe landet alles im Hauptdepot; genau eines je Nutzer', async () => {
    await record(a, {}); await record(a, {}); const d = await all(a, 'depots'); expect(d.map(x => [x.name, x.is_main])).toEqual([['Hauptdepot', true]])
    expect(new Set((await all(a, 'transactions', 'depot_id')).map(t => t.depot_id))).toEqual(new Set([d[0].id])); expect(await all(b, 'depots')).toEqual([])
  })
  it('Bestand wird je Depot geprüft, auch bei Übertrag, Umbuchen und Löschen', async () => {
    const { d1, d2 } = await fill(a), s = { ...S, symbol: 'BMW.DE' } // d1: 5,5  d2: 4,5 + 1
    await expect(record(a, { kind: 'sell', depot_id: d2, quantity: '5.6', trade_date: '2026-03-01' }, s)).rejects.toThrow('OVERSOLD'); await record(a, { kind: 'sell', depot_id: d2, quantity: '5.5', trade_date: '2026-03-01' }, s)
    await expect(record(a, { kind: 'transfer', depot_id: d1, to_depot_id: d2, price: null, quantity: '5.6', trade_date: '2026-03-01' }, s)).rejects.toThrow('OVERSOLD')
    await expect(as(a, c => c.query(`delete from public.transactions where kind = 'transfer'`))).rejects.toThrow('OVERSOLD'); await expect(as(a, c => c.query(`update public.transactions set depot_id = $1 where kind = 'sell'`, [d1]))).resolves.toBeTruthy()
  })
  it('Split gilt für alle Depots', async () => {
    const { d2 } = await fill(a), s = { ...S, symbol: 'BMW.DE' }; await record(a, { kind: 'split', trade_date: '2026-03-01', quantity: null, price: null, ratio: '2' }, s); await record(a, { kind: 'sell', depot_id: d2, quantity: '11', trade_date: '2026-03-02' }, s)
  })
  it.each([['Übertrag ohne Ziel', { to_depot_id: null }], ['Übertrag in dasselbe Depot', { same: true }], ['Übertrag mit Gebühr', { fee: '1' }], ['Übertrag mit Kurs', { price: '5' }]])('lehnt ab: %s', async (_n, x) => {
    const o = x as { same?: boolean }
    const { d1, d2 } = await fill(a); await expect(record(a, { kind: 'transfer', depot_id: d1, to_depot_id: o.same ? d1 : d2, price: null, quantity: '1', trade_date: '2026-03-01', ...o }, { ...S, symbol: 'BMW.DE' })).rejects.toThrow('check constraint')
  })
  it('fremde Depots, Konten und Sparpläne sind unsichtbar und nicht benutzbar', async () => {
    const { d2, sid, plan } = await fill(a); for (const t of ['depots', 'cash_entries', 'savings_plans', 'plan_runs']) expect(await all(b, t), t).toEqual([])
    await expect(record(b, { depot_id: d2 })).rejects.toThrow('foreign key'); await expect(as(b, c => c.query(`insert into public.cash_entries (depot_id, kind, entry_date, amount) values ($1, 'deposit', '2026-01-01', 1)`, [d2]))).rejects.toThrow('foreign key')
    await expect(as(b, c => c.query('select public.book_plan($1, $2, $3, $4)', [plan, '2026-03-31', S, T({})]))).rejects.toThrow('nicht mehr'); expect(sid).toBeTruthy()
    await expect(as(b, c => c.query('select public.main_depot($1)', [a]))).rejects.toThrow('row-level security'); await expect(as(a, c => c.query('delete from public.depots'))).rejects.toThrow('permission denied')
    await expect(as(a, c => c.query(`update public.depots set archived = true where is_main`))).rejects.toThrow('check constraint'); await expect(as(a, c => c.query(`insert into public.depots (name) values (' zweites ')`))).rejects.toThrow('depots_name')
  })
  it('Sparplan: jeder Termin wird höchstens einmal gebucht, auch gleichzeitig; Löschen der Buchung öffnet ihn wieder', async () => {
    const { plan, booked, tx, d2 } = await fill(a); expect(booked).toBe(true)
    const again = () => as(a, async c => (await c.query('select public.book_plan($1, $2, $3, $4) r', [plan, '2026-03-31', { ...S, symbol: 'BMW.DE' }, T({ depot_id: d2 })])).rows[0].r); const n = await count(a)
    expect((await Promise.all([again(), again(), again()])).sort()).toEqual([false, false, true]); expect(await count(a)).toBe(n + 1)
    await as(a, c => c.query('delete from public.transactions where id = $1', [tx])); expect((await all(a, 'plan_runs', 'due_date, status')).map(r => r.due_date)).toEqual(['2026-01-31', '2026-03-31'])
  })
  it('Sicherung: dasselbe Konto verdoppelt nichts, ein anderes erhält alles, auch mit eigenem Namen', async () => {
    await fill(a); await as(a, c => c.query(`update public.depots set name = 'Mein Depot', cash_since = '2025-01-01' where is_main`))
    const b1 = (await db.pool.query('select public.build_backup($1) r', [a])).rows[0].r, imp = (u: string) => as(u, async c => (await c.query('select public.import_data($1::jsonb, $2::jsonb, $3::jsonb) r', [b1.securities, b1.transactions, { depots: b1.depots, cash: b1.cash, plans: b1.plans }].map(x => JSON.stringify(x)))).rows[0].r)
    expect(await imp(a)).toMatchObject({ transactions: 0, cash: 0, plans: 0 }); expect(await imp(b)).toMatchObject({ securities: 1, transactions: 3, cash: 2, plans: 1 }); expect(await imp(b)).toMatchObject({ transactions: 0, cash: 0, plans: 0 })
    const b2 = (await db.pool.query('select public.build_backup($1) r', [b])).rows[0].r; expect({ ...b2, exported: '' }).toEqual({ ...b1, exported: '' }); expect(b2.depots.map((d: { name: string }) => d.name)).toEqual(['Mein Depot', 'Zweites'])
  })
  it('alte Sicherung ohne Depots kommt ins Hauptdepot', async () => {
    await as(a, c => c.query('select public.import_data($1::jsonb, $2::jsonb)', [JSON.stringify([S]), JSON.stringify([T({ symbol: 'SAP.DE', import_ref: 'tx:alt' })])])); expect((await all(a, 'depots'))[0].name).toBe('Hauptdepot'); expect(await count(a)).toBe(1)
  })
  it('Kennung ändert sich bei Depot, Konto, Sparplan und Termin; „Alles löschen“ und Konto löschen hinterlassen nichts', async () => {
    const v = async () => (await as(a, c => c.query('select public.depot_version() v'))).rows[0].v as string, { plan, d2 } = await fill(a), seen = [await v()]
    for (const q of [`update public.depots set name = 'x' where id = '${d2}'`, `update public.cash_entries set note = 'x'`, `update public.savings_plans set active = false`, `insert into public.plan_runs (plan_id, due_date, status) values ('${plan}', '2026-05-31', 'skipped')`]) { await as(a, c => c.query(q)); seen.push(await v()) }
    expect(new Set(seen).size).toBe(5); await as(a, c => c.query('select public.delete_all_data()')); for (const t of ['depots', 'cash_entries', 'savings_plans', 'plan_runs', 'transactions']) expect(await all(a, t), t).toEqual([])
    await fill(a); await db.pool.query('delete from auth.users where id = $1', [a]); for (const t of ['depots', 'transactions', 'transaction_log', 'plan_runs']) expect((await db.pool.query(`select 1 from public.${t} where user_id = $1`, [a])).rowCount, t).toBe(0)
  })
  it('alte App-Version 5.4 funktioniert nach dem Einspielen weiter', async () => {
    const id = randomUUID(); await record(a, { id }); await as(a, c => c.query('update public.transactions set price = 101 where id = $1', [id])); expect((await as(a, c => c.query('select public.import_data(p_securities => $1::jsonb, p_transactions => $2::jsonb) r', [JSON.stringify([S]), '[]']))).rows[0].r.skipped).toBe(0)
  })
})

describe('Einordnung und Zielgewichte 5.6', () => {
  const sec = async (uid: string) => (await as(uid, c => c.query('select symbol, sector, country, asset_class, target_weight::text from public.securities order by symbol'))).rows
  const own = `sector = 'Energy', country = 'mixed', asset_class = 'etf', target_weight = 33.333`
  it('Wiederherstellen überträgt eigene Angaben und Ziele, überschreibt vorhandene aber nie', async () => {
    await record(a, {}); await as(a, c => c.query(`update public.securities set ${own}`)); await record(b, {}); await as(b, c => c.query(`update public.securities set sector = 'Utilities'`))
    const k = (await db.pool.query('select public.build_backup($1) r', [a])).rows[0].r, imp = (u: string) => as(u, c => c.query('select public.import_data($1::jsonb, $2::jsonb)', [JSON.stringify(k.securities), '[]']))
    await imp(b); expect(await sec(b)).toEqual([{ symbol: 'SAP.DE', sector: 'Utilities', country: null, asset_class: null, target_weight: null }])
    await as(b, c => c.query('select public.delete_all_data()')); await imp(b); expect(await sec(b)).toEqual(await sec(a)); expect((await sec(b))[0]).toMatchObject({ sector: 'Energy', country: 'mixed', target_weight: '33.333' })
  })
  it('unmögliche Werte werden abgelehnt, fremde Aktien bleiben unberührt', async () => {
    const id = await record(a, {}); for (const x of ['target_weight = 101', 'target_weight = -1', `country = 'Deutschland'`, `sector = ''`]) await expect(as(a, c => c.query(`update public.securities set ${x} where id = '${id}'`)), x).rejects.toMatchObject({ code: '23514' })
    await as(b, c => c.query(`update public.securities set target_weight = 5 where id = '${id}'`)); expect((await sec(a))[0].target_weight).toBeNull()
  })
  it('Kennung ändert sich, damit andere Geräte es mitbekommen; alte Sicherung und App 5.5 funktionieren weiter', async () => {
    const id = await record(a, {}), v = async () => (await as(a, c => c.query('select public.depot_version() v'))).rows[0].v, one = await v(); await as(a, c => c.query(`update public.securities set target_weight = 5 where id = '${id}'`)); expect(await v()).not.toBe(one)
    await as(b, c => c.query('select public.import_data($1::jsonb, $2::jsonb)', [JSON.stringify([{ ...S, watched: true, sell_target: '5', buy_target: null, note: 'x' }]), '[]'])); expect((await sec(b))[0]).toMatchObject({ sector: null, target_weight: null })
  })
})

describe('Steuerangaben 5.7', () => {
  it('Wiederherstellen überträgt Fondsart und Verlusttöpfe, Vorhandenes bleibt; unmögliche Werte werden abgelehnt', async () => {
    const id = await record(a, {}); await as(a, c => c.query(`update public.securities set tax_class = 'mixed' where id = '${id}'`)); await as(a, c => c.query('insert into public.tax_years (year, bank_loss_shares, bank_loss_other) values (2025, 500, 20.5), (2026, 1, 2)'))
    const k = (await db.pool.query('select public.build_backup($1) r', [a])).rows[0].r; await as(b, c => c.query('insert into public.tax_years (year, bank_loss_shares) values (2026, 9)'))
    await as(b, c => c.query('select public.import_data($1::jsonb, $2::jsonb)', [JSON.stringify(k.securities), '[]'])); await as(b, c => c.query('select public.restore_extras($1::jsonb)', [JSON.stringify(k.extras)]))
    expect((await as(b, c => c.query('select tax_class from public.securities'))).rows).toEqual([{ tax_class: 'mixed' }]); expect((await as(b, c => c.query('select year, bank_loss_shares::text s, bank_loss_other::text o from public.tax_years order by year'))).rows).toEqual([{ year: 2025, s: '500', o: '20.5' }, { year: 2026, s: '9', o: null }])
    await expect(as(a, c => c.query(`update public.securities set tax_class = 'x' where id = '${id}'`))).rejects.toMatchObject({ code: '23514' }); await expect(as(a, c => c.query('update public.tax_years set bank_loss_other = -1 where year = 2026'))).rejects.toMatchObject({ code: '23514' })
  })
  it('alte Sicherung ohne die Angaben und App 5.6 funktionieren weiter', async () => {
    await as(a, c => c.query('select public.import_data($1::jsonb, $2::jsonb)', [JSON.stringify([{ ...S, watched: true, note: '', sector: 'Energy' }]), '[]'])); await as(a, c => c.query('select public.restore_extras($1::jsonb)', [JSON.stringify({ tax_years: [{ year: 2024, allowance: '1000', external: '0' }] })]))
    expect((await as(a, c => c.query('select bank_loss_shares from public.tax_years'))).rows).toEqual([{ bank_loss_shares: null }]); await as(a, c => c.query('insert into public.tax_years (year, allowance) values (2024, 900) on conflict (user_id, year) do update set allowance = excluded.allowance'))
  })
})

describe('Push und Fehlerprotokoll 5.8', () => {
  const srv = (q: string, p: unknown[] = []) => asRole(db.pool, 'service_role', null, async c => (await c.query(q, p)).rows)
  const push = (uid: string, end: string = randomUUID(), label = 'iPhone') => as(uid, c => c.query('select public.save_push($1, $2, $3, $4)', [`https://web.push.apple.com/${end}`, 'k'.repeat(87), 'a'.repeat(22), label])).then(() => `https://web.push.apple.com/${end}`)
  const devices = async (uid: string) => (await as(uid, c => c.query('select endpoint, label from public.push_subscriptions order by created_at'))).rows
  beforeEach(async () => { await db.pool.query('truncate public.alerts, public.push_subscriptions, public.client_errors, public.push_config') })
  it('Geräte: nur eigene sichtbar, höchstens zehn, ein Gerät gehört nur einem Konto', async () => {
    const e = await push(a, 'gemeinsames-geraet'); expect(await devices(a)).toEqual([{ endpoint: e, label: 'iPhone' }]); expect(await devices(b)).toEqual([])
    await push(b, 'gemeinsames-geraet'); expect(await devices(a)).toEqual([]); expect(await devices(b)).toHaveLength(1)
    expect((await as(a, c => c.query('delete from public.push_subscriptions'))).rowCount).toBe(0)
    for (let i = 0; i < 10; i++) await push(a); await expect(push(a)).rejects.toThrow('Höchstens zehn')
    await expect(as(a, c => c.query(`insert into public.push_subscriptions (endpoint, p256dh, auth) values ('x', 'y', 'z')`))).rejects.toThrow('permission denied')
  })
  it('der private Schlüssel ist nur für den Kursdienst lesbar', async () => {
    await srv(`insert into public.push_config (public_key, private_key) values ('o', 'g')`); await expect(srv(`insert into public.push_config (public_key, private_key) values ('o', 'g')`)).rejects.toThrow('duplicate')
    for (const r of ['authenticated', 'anon'] as const) await expect(asRole(db.pool, r, r === 'anon' ? null : a, c => c.query('select * from public.push_config'))).rejects.toThrow('permission denied')
    for (const q of [`select public.alert_push_result('${randomUUID()}', 'sent', '1')`, 'select public.clean_errors()']) await expect(as(a, c => c.query(q)), q).rejects.toThrow('permission denied')
  })
  it('Alarm mit Push: Weg und Geräte kommen beim Kursdienst an, danach ist er erledigt und protokolliert', async () => {
    const sid = await record(a, {}), id = await as(a, async c => (await c.query(`insert into public.alerts (security_id, kind, price) values ($1, 'below', 100) returning id`, [sid])).rows[0].id), one = async () => (await srv('select public.open_alerts() r'))[0].r[0]
    expect(await one()).toMatchObject({ channel: 'mail', devices: [], push_state: null })
    const e = await push(a); await push(b); await as(a, c => c.query(`select public.save_alert_channel('push')`)); await expect(as(a, c => c.query(`select public.save_alert_channel('fax')`))).rejects.toThrow('check')
    const x = await one(); expect(x.channel).toBe('push'); expect(x.devices.map((d: { endpoint: string }) => d.endpoint)).toEqual([e])
    await srv('select public.trigger_alert($1, 99, now())', [id]); await srv(`select public.alert_push_result($1, 'sent', '1')`, [id]); expect((await one()).push_state).toBe('sent')
    await srv(`select public.alert_mail_result($1, 'skipped', '')`, [id]); expect((await srv('select public.open_alerts() r'))[0].r).toEqual([])
    expect((await as(a, c => c.query('select event from public.alert_events order by id'))).rows.map(r => r.event)).toEqual(['triggered', 'push_sent'])
  })
  it('5.16: pausiert ruht auch mitten im Lauf, Fortsetzen macht scharf, eigener Nachrichtenweg geht vor', async () => {
    const sid = await record(a, {}), id = await as(a, async c => (await c.query(`insert into public.alerts (security_id, kind, price) values ($1, 'below', 100) returning id`, [sid])).rows[0].id), open = async () => (await srv('select public.open_alerts() r'))[0].r, set = (q: string) => as(a, c => c.query(`update public.alerts set ${q} where id = $1`, [id])), fire = async () => (await srv('select public.trigger_alert($1, 99, now()) r', [id]))[0].r
    expect(await open()).toHaveLength(1); await set('paused = true'); expect(await open()).toEqual([]); expect(await fire()).toBe(false)
    await set('paused = false'); await as(a, c => c.query(`select public.save_alert_channel('push')`)); expect((await open())[0].channel).toBe('push'); await set(`channel = 'both'`); expect((await open())[0].channel).toBe('both'); await expect(set(`channel = 'fax'`)).rejects.toThrow('check')
    expect((await as(b, c => c.query('update public.alerts set paused = true where id = $1', [id]))).rowCount).toBe(0); expect(await fire()).toBe(true)
  })
  it('5.16: Sicherung und Wiederherstellung behalten Pause und Weg; alte Sicherungen ohne beides gehen weiter', async () => {
    const sid = await record(a, {}); await record(b, {}); await as(a, c => c.query(`insert into public.alerts (security_id, kind, price, paused, channel) values ($1, 'below', 100, true, 'push'), ($1, 'above', 200, false, null)`, [sid]))
    const x = (await db.pool.query('select public.build_backup($1) r', [a])).rows[0].r.extras, rows = async () => (await as(b, c => c.query('select kind, paused, channel from public.alerts order by price'))).rows
    await as(b, c => c.query('select public.restore_extras($1::jsonb)', [JSON.stringify(x)])); expect(await rows()).toEqual([{ kind: 'below', paused: true, channel: 'push' }, { kind: 'above', paused: false, channel: null }])
    await as(b, c => c.query('select public.restore_extras($1::jsonb)', [JSON.stringify({ alerts: [{ symbol: 'SAP.DE', kind: 'above', price: '300', enabled: true }] })])); expect((await rows())[2]).toEqual({ kind: 'above', paused: false, channel: null })
  })
  it('Fehlerprotokoll: Zahlen weg, begrenzt, nach 30 Tagen gelöscht, nur eigenes sichtbar', async () => {
    const log = (uid: string, m: string) => as(uid, c => c.query(`insert into public.client_errors (version, page, message) values ('5.8.0', 'charts', $1)`, [m])), rows = async (uid: string) => (await as(uid, c => c.query('select message from public.client_errors order by id'))).rows
    await log(a, 'Wert 1234.56 ' + 'x'.repeat(400)); expect((await rows(a))[0].message).toMatch(/^Wert #\.# x+$/); expect((await rows(a))[0].message).toHaveLength(200); expect(await rows(b)).toEqual([])
    await expect(as(a, c => c.query(`insert into public.client_errors (page, message) values ('aktie/SAP.DE', 'x')`))).rejects.toThrow('check')
    await db.pool.query(`update public.client_errors set at = now() - interval '31 days'`); await srv('select 1'); await log(b, 'b'); expect(await rows(a)).toHaveLength(1)
    await db.pool.query('select public.clean_errors()'); expect(await rows(a)).toEqual([]); expect(await rows(b)).toHaveLength(1)
    for (let i = 0; i < 55; i++) await log(a, 'Schleife'); expect(await rows(a)).toHaveLength(50)
    await as(a, c => c.query('delete from public.client_errors')); expect(await rows(a)).toEqual([])
  })
  it('mit eingerichtetem Code gesperrt, bis der Code eingegeben ist; „Alle Daten löschen“ räumt auch hier auf', async () => {
    await push(a); await as(a, c => c.query(`insert into public.client_errors (message) values ('x')`)); await db.pool.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [a])
    expect(await devices(a)).toEqual([]); await expect(push(a)).rejects.toThrow('Nicht angemeldet')
    await asRole(db.pool, 'authenticated', a, c => c.query('select public.delete_all_data()'), 'aal2')
    expect((await db.pool.query('select (select count(*) from public.push_subscriptions) + (select count(*) from public.client_errors) n')).rows[0].n).toBe('0')
  })
})

describe('Mengengrenzen 5.12', () => {
  const srv = (q: string, p: unknown[] = []) => asRole(db.pool, 'service_role', null, async c => (await c.query(q, p)).rows)
  const many = (uid: string, from: number, to: number) => as(uid, c => c.query(`insert into public.securities (symbol, name, currency) select 'G' || g, 'x', 'EUR' from generate_series($1::int, $2::int) g`, [from, to]))
  it('höchstens 2.000 Aktien je Konto; Vorhandenes bleibt änderbar, andere Konten sind nicht betroffen', async () => {
    await many(a, 1, 2000); await expect(many(a, 2001, 2001)).rejects.toThrow('Höchstens 2000 Aktien je Konto.')
    expect((await as(a, c => c.query(`update public.securities set note = 'x' where symbol = 'G1'`))).rowCount).toBe(1)
    await expect(record(a, {})).rejects.toThrow('Höchstens'); await many(b, 1, 1)
    await as(a, c => c.query(`delete from public.securities where symbol = 'G1'`)); await many(a, 2001, 2001)
  })
  it('höchstens 1.000 Alarme und 50 Depots', async () => {
    const sid = await record(a, {}), add = (k: number) => as(a, c => c.query(`insert into public.alerts (security_id, kind, price) select $1, 'below', g from generate_series(1, $2::int) g`, [sid, k]))
    await add(1000); await expect(add(1)).rejects.toThrow('Höchstens 1000 Alarme'); await db.pool.query('delete from public.alerts where user_id = $1', [a])
    await as(b, c => c.query(`insert into public.depots (name) select 'D' || g from generate_series(1, 50) g`)); await expect(as(b, c => c.query(`insert into public.depots (name) values ('zu viel')`))).rejects.toThrow('Höchstens 50 Depots')
  })
  it('Kursdienst: 300 Aufrufe oder 10.000 Symbole je Minute, 20.000 Aufrufe je Tag; Altes wird entfernt', async () => {
    const use = async (uid: string, k = 1) => (await srv('select public.use_market($1, $2) ok', [uid, k]))[0].ok as boolean
    const slots = (calls: number, units: number, back = 0) => db.pool.query(`insert into public.market_usage select $1, date_trunc('minute', now()) + (g - $4::int) * interval '1 minute', $2, $3 from generate_series(0, 1) g on conflict (user_id, slot) do update set calls = excluded.calls, units = excluded.units`, [a, calls, units, back])
    expect(await use(a)).toBe(true); await slots(299, 1); expect(await use(a)).toBe(true); await slots(300, 1); expect(await use(a)).toBe(false); expect(await use(b)).toBe(true)
    await slots(1, 9900); expect(await use(a, 100)).toBe(true); await slots(1, 9900); expect(await use(a, 101)).toBe(false)
    await slots(0, 1); await slots(10000, 1, 60); expect(await use(a)).toBe(false); await slots(9000, 1, 60); expect(await use(a)).toBe(true)
    await db.pool.query('delete from public.market_usage where user_id = $1', [a]); await slots(5, 5, 3000); await use(a); expect((await srv('select count(*) n from public.market_usage where user_id = $1', [a]))[0].n).toBe('1')
  })
  it('Zähler und Funktion sind für die App unerreichbar', async () => {
    for (const q of ['select * from public.market_usage', `delete from public.market_usage where true`, `select public.use_market('${a}', 1)`]) await expect(as(a, c => c.query(q)), q).rejects.toThrow('permission denied')
  })
})

describe('Einladungscode 5.13', () => {
  const ask = (code: unknown, role = 'supabase_auth_admin') => asRole(db.pool, role as 'anon', null, async c => (await c.query('select public.check_invite($1) r', [JSON.stringify({ user: { email: 'x@y.de', user_metadata: code === undefined ? {} : { invite: code } } })])).rows[0].r as { error?: { http_code: number; message: string } })
  const make = async (...a: unknown[]) => (await db.pool.query(`select public.new_invite(${a.map((_, i) => `$${i + 1}`).join(', ')}) c`, a)).rows[0].c as string
  it('gültiger Code zählt mit, auch klein und ohne Striche; verbraucht, abgelaufen, falsch oder fehlend wird abgelehnt', async () => {
    const c = await make(2, 30, 'Test'); expect(c).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/)
    expect(await ask(c)).toEqual({}); expect(await ask(` ${c.toLowerCase().replaceAll('-', '')} `)).toEqual({})
    for (const x of [c, 'FALSCH', '', undefined, null, { a: 1 }]) expect((await ask(x)).error).toMatchObject({ http_code: 403 })
    const old = await make(5, 30); await db.pool.query(`update public.invite_codes set expires_at = now() - interval '1 minute' where hash = public.invite_hash($1)`, [old]); expect((await ask(old)).error?.message).toContain('Einladungscode')
  })
  it('gleichzeitige Registrierungen verbrauchen einen Code nicht öfter als erlaubt', async () => {
    const c = await make(3); const r = await Promise.all(Array.from({ length: 8 }, () => ask(c))); expect(r.filter(x => !x.error)).toHaveLength(3)
  })
  it('App-Nutzer kommen an keinen Code heran', async () => {
    await make(1)
    for (const r of ['anon', 'authenticated'] as const) for (const q of ['select * from public.invite_codes', 'select public.new_invite()', `select public.check_invite('{}')`]) await expect(asRole(db.pool, r, r === 'anon' ? null : a, x => x.query(q)), q).rejects.toThrow('permission denied')
    await expect(asRole(db.pool, 'supabase_auth_admin' as 'anon', null, x => x.query('select * from public.invite_codes'))).rejects.toThrow('permission denied')
  })
})

describe('Adminbereich 5.14', () => {
  const totp = (ago = 0) => [{ method: 'password', timestamp: 1 }, { method: 'totp', timestamp: Math.floor(Date.now() / 1000) - ago }]
  const run = <T,>(uid: string, q: string, p: unknown[] = [], aal = 'aal2', amr: object[] = totp()) => asRole(db.pool, 'authenticated', uid, async c => (await c.query(q, p)).rows as T[], aal, amr)
  const srv = (q: string, p: unknown[] = []) => asRole(db.pool, 'service_role', null, async c => (await c.query(q, p)).rows)
  const promote = (uid: string) => db.pool.query(`insert into public.user_access (user_id, role) values ($1, 'admin')`, [uid])
  const set = (o: { status?: string; alerts?: boolean; mail?: boolean; until?: string | null; role?: string } = {}, who = b, by = a) => run(by, 'select public.admin_set_access($1, $2, $3, $4, $5, $6, $7)', [who, o.role ?? 'user', o.status ?? 'active', o.alerts ?? true, o.mail ?? true, o.until ?? null, 'Test'])
  const CALLS = ['admin_overview()', 'admin_users()', 'admin_invites()', 'admin_settings()', 'admin_system()', 'admin_journal()', `admin_new_invite(1, 1, '')`, `admin_end_invite('x')`, `admin_save_settings(false, 'x', 'x')`, `admin_claim('loeschen', '00000000-0000-4000-8000-000000000000')`, `admin_set_access('00000000-0000-4000-8000-000000000000', 'admin', 'active', true, true, null, '')`]
  beforeEach(async () => { await promote(a) })

  it('jeder Aufruf verlangt Adminrolle und einen Code, der höchstens eine Stunde alt ist', async () => {
    for (const c of CALLS) {
      await expect(run(b, `select public.${c}`), c).rejects.toThrow('KEIN_ADMIN')
      await expect(run(a, `select public.${c}`, [], 'aal1', []), c).rejects.toThrow('ADMIN_CODE'); await expect(run(a, `select public.${c}`, [], 'aal2', totp(3700)), c).rejects.toThrow('ADMIN_CODE'); await expect(run(a, `select public.${c}`, [], 'aal1', totp()), c).rejects.toThrow('ADMIN_CODE')
      await expect(asRole(db.pool, 'anon', null, x => x.query(`select public.${c}`)), c).rejects.toThrow('permission denied')
    }
    expect((await run<{ r: { users: number } }>(a, 'select public.admin_overview() r'))[0]!.r.users).toBeGreaterThan(1)
    const fns = (await db.pool.query(`select proname from pg_proc where pronamespace = 'public'::regnamespace and proname like 'admin\\_%' and has_function_privilege('authenticated', oid, 'execute')`)).rows.map(r => r.proname).sort()
    expect(fns).toEqual([...new Set(CALLS.map(c => c.split('(')[0]))].sort()) // kommt eine Funktion dazu, muss sie oben geprüft werden
  })
  it('niemand kann sich selbst Rechte geben oder die Tabellen lesen', async () => {
    for (const q of ['select * from public.user_access', 'select * from public.app_settings', 'select * from public.admin_log', `insert into public.user_access (user_id, role) values ('${b}', 'admin')`, `update public.user_access set role = 'admin' where true`, `select public.admin_write_log('x', '', '')`, 'select public.new_invite()', `select public.mail_allowed('${b}')`]) await expect(run(b, q), q).rejects.toThrow('permission denied')
    expect((await run<{ r: object }>(b, 'select public.my_access() r'))[0]!.r).toMatchObject({ admin: false, status: 'active', open_until: null, alerts: true })
  })
  it('Nur lesen: alles sichtbar, jede Änderung mit klarer Meldung abgelehnt', async () => {
    await record(b, {}); await set({ status: 'readonly' }); expect(await count(b)).toBe(1)
    await expect(record(b, { trade_date: '2026-01-03' })).rejects.toThrow('NUR_LESEN')
    for (const q of ['update public.transactions set price = 1 where true', 'delete from public.securities where true', `insert into public.depots (name) values ('x')`, `select public.save_prefs('{}')`, 'select public.delete_all_data()', `select public.import_data('[]', '[]')`]) await (q.includes('import_data') ? run(b, q).catch(() => []) : expect(run(b, q), q).rejects.toThrow('NUR_LESEN'))
    expect(await count(b)).toBe(1); await set(); await record(b, { trade_date: '2026-01-03' }); expect(await count(b)).toBe(2)
  })
  it('Gesperrt oder abgelaufen: keine Zeile, kein Kursabruf, keine Alarmprüfung; danach ist alles wieder da', async () => {
    const sid = await record(b, {}); await as(b, c => c.query(`insert into public.alerts (security_id, kind, price) values ($1, 'below', 5)`, [sid])); await as(b, c => c.query(`select public.save_alert_email('b@x.de')`))
    const mine = async () => ((await srv('select public.open_alerts() r'))[0].r as { symbol: string; email: string | null }[]).length
    const before = await mine()
    for (const o of [{ status: 'blocked' }, { until: '2020-01-01' }]) {
      await set(o); expect(await count(b)).toBe(0); expect((await run<{ r: { status: string } }>(b, 'select public.my_access() r'))[0]!.r.status).toBe('blocked')
      expect((await srv('select public.use_market($1, 1) ok', [b]))[0].ok).toBe(false); expect(await mine()).toBe(before - 1); await expect(record(b, { trade_date: '2026-01-04' })).rejects.toThrow()
      await expect(run(b, 'select public.save_push($1, $2, $3, $4)', ['https://web.push.apple.com/' + b, 'k'.repeat(87), 'a'.repeat(22), 'x'])).rejects.toThrow('Nicht angemeldet')
    }
    await set({ until: '2099-12-31' }); expect(await count(b)).toBe(1); expect(await mine()).toBe(before); expect((await srv('select public.use_market($1, 1) ok', [b]))[0].ok).toBe(true)
  })
  it('Kursalarme und E-Mails einzeln abschaltbar; Kauflimit lässt sich trotzdem setzen', async () => {
    const sid = await record(b, {}), add = () => as(b, c => c.query(`insert into public.alerts (security_id, kind, price) values ($1, 'below', 5)`, [sid])); await add(); await as(b, c => c.query(`select public.save_alert_email('nur@x.de')`))
    const mail = async () => ((await srv('select public.open_alerts() r'))[0].r as { email: string | null }[]).filter(x => x.email === 'nur@x.de').length
    expect(await mail()).toBe(1); await set({ mail: false }); expect(await mail()).toBe(0); expect((await srv('select public.mail_allowed($1) ok', [b]))[0].ok).toBe(false)
    await set({ alerts: false }); await expect(add()).rejects.toThrow('KEIN_ALARM'); await as(b, c => c.query('update public.securities set buy_target = 7 where id = $1', [sid]))
  })
  it('der letzte Admin bleibt: keine Selbstsperre, Adminkonten sind vor Passwort und Löschen geschützt', async () => {
    await expect(set({ role: 'user' }, a)).rejects.toThrow('SELBST'); await expect(set({ role: 'admin', status: 'blocked' }, a)).rejects.toThrow('ADMIN_AKTIV'); await expect(run(a, `select public.admin_claim('loeschen', $1)`, [a])).rejects.toThrow('SELBST')
    await set({ role: 'admin' }); await expect(run(a, `select public.admin_claim('passwort', $1)`, [b])).rejects.toThrow('SELBST'); await set({ role: 'user' }); expect((await run<{ r: string }>(a, `select public.admin_claim('passwort', $1) r`, [b]))).toHaveLength(1)
  })
  it('Einladung erstellen, Link bleibt lesbar, beenden wirkt; Registrierung insgesamt schließen; alles steht im Protokoll', async () => {
    const ask = (code: string) => asRole(db.pool, 'supabase_auth_admin' as 'anon', null, async c => (await c.query('select public.check_invite($1) r', [JSON.stringify({ user: { user_metadata: { invite: code } } })])).rows[0].r as { error?: { message: string } })
    const code = (await run<{ c: string }>(a, `select public.admin_new_invite(5, 10, 'Familie') c`))[0]!.c, find = async () => (await run<{ r: { hash: string; code: string; used: number }[] }>(a, 'select public.admin_invites() r'))[0]!.r.find(i => i.code === code)!
    expect((await ask(code)).error).toBeUndefined(); expect((await find()).used).toBe(1); await expect(run(a, `select public.admin_new_invite(0, 10, '')`)).rejects.toThrow('Unzulässig')
    await run(a, `select public.admin_save_settings(false, ' Wartung ', 'Erika')`); try { expect((await ask(code)).error?.message).toContain('geschlossen'); expect((await asRole(db.pool, 'anon', null, c => c.query('select public.public_info() r'))).rows[0].r).toEqual({ imprint: 'Erika', signup_open: false }); expect((await run<{ r: { notice: string } }>(b, 'select public.my_access() r'))[0]!.r.notice).toBe('Wartung') } finally { await run(a, `select public.admin_save_settings(true, '', '')`) }
    await run(a, 'select public.admin_end_invite($1)', [(await find()).hash]); expect((await ask(code)).error?.message).toContain('abgelaufen')
    const log = (await run<{ r: { action: string; detail: string }[] }>(a, 'select public.admin_journal() r'))[0]!.r.slice(0, 4).map(x => x.action); expect(log).toEqual(['einladung-beendet', 'einstellungen', 'einstellungen', 'einladung'])
  })
  it('Benutzerliste nennt keine Aktien und Beträge; Konto löschen entfernt alles', async () => {
    await fill(b); await as(b, c => c.query(`update public.securities set note = 'GEHEIM' where true`)); const u = JSON.stringify((await run(a, 'select public.admin_users() r'))); for (const x of ['BMW', 'GEHEIM', '1000.5']) expect(u).not.toContain(x)
    await set({ status: 'readonly' }); await db.pool.query('delete from auth.users where id = $1', [b])
    for (const t of (await db.pool.query(`select table_name t from information_schema.columns where table_schema = 'public' and column_name = 'user_id'`)).rows) expect((await db.pool.query(`select 1 from public.${t.t} where user_id = $1`, [b])).rows, t.t).toEqual([])
  })
})
