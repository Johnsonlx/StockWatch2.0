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
    expect(await imp(a, secs, txs)).toEqual({ securities: 1, transactions: 2, skipped: 0 })
    expect(await imp(a, secs, txs)).toEqual({ securities: 0, transactions: 0, skipped: 2 })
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
    for (const f of ['20261226200000_erweiterungen', '20261226210000_verlauf', '20261226220000_alarmprotokoll']) await db.pool.query(readFileSync(`supabase/migrations/${f}.sql`, 'utf8'))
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
