import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { asRole, startPostgres } from '../stack/postgres'

const DIR = 'supabase/migrations', FILES = readdirSync(DIR).sort()
it('Aktualisieren von 5.4: Buchungen, Änderungsdatum und Verlauf bleiben Zeichen für Zeichen gleich', async () => {
  const db = await startPostgres(55433, 5)
  try {
    const ids: string[] = (await db.pool.query(`insert into auth.users (email) select 'u' || n from generate_series(1, 3) n returning id`)).rows.map(r => r.id)
    for (const u of ids.slice(0, 2)) await asRole(db.pool, 'authenticated', u, async c => {
      for (let i = 0; i < 40; i++) await c.query('select public.record_transaction($1, $2)', [{ symbol: `S${i % 4}`, name: 'x', currency: 'EUR', exchange: '' }, { id: crypto.randomUUID(), kind: i % 5 === 4 ? 'sell' : 'buy', trade_date: `2026-01-${10 + (i % 18)}`, quantity: i % 5 === 4 ? '0.1' : '3.123456789', price: '10.000000001', currency: 'EUR', fx_rate: '1' }]).catch(() => {})
    }).catch(() => {})
    await db.pool.query(`insert into public.securities (user_id, symbol, name, currency) values ($1, 'A', 'A', 'EUR')`, [ids[0]])
    await db.pool.query(`insert into public.transactions (id, user_id, security_id, kind, trade_date, quantity, price, currency, fx_rate) select gen_random_uuid(), user_id, id, 'buy', '2026-01-02', 3.30, 1.23456, 'EUR', 1 from public.securities`)
    const snap = async () => (await db.pool.query(`select (to_jsonb(t) - 'depot_id' - 'to_depot_id')::text x from public.transactions t order by id`)).rows, log = async () => (await db.pool.query('select count(*) n from public.transaction_log')).rows[0].n
    const before = await snap(), logs = await log(); expect(before.length).toBeGreaterThan(0)
    for (let i = 0; i < 2; i++) await db.pool.query(readFileSync(`${DIR}/${FILES[5]}`, 'utf8'))
    expect(await snap()).toEqual(before); expect(await log()).toBe(logs)
    const r = await db.pool.query('select t.user_id, d.user_id as owner, d.is_main, d.name from public.transactions t join public.depots d on d.id = t.depot_id'); for (const x of r.rows) expect([x.owner, x.is_main, x.name]).toEqual([x.user_id, true, 'Hauptdepot'])
    // Trigger sind wieder scharf
    await expect(db.pool.query(`update public.transactions set quantity = 1000, kind = 'sell'`)).rejects.toThrow('OVERSOLD')
  } finally { await db.stop() }
}, 60_000)

it('Aktualisieren von 5.5: vorhandene Aktien, Buchungen und Kennung bleiben gleich, neue Angaben sind leer', async () => {
  const db = await startPostgres(55434, 6)
  try {
    const u = (await db.pool.query(`insert into auth.users (email) values ('u') returning id`)).rows[0].id
    await asRole(db.pool, 'authenticated', u, c => c.query('select public.record_transaction($1, $2)', [{ symbol: 'S', name: 'x', currency: 'EUR', exchange: '' }, { id: crypto.randomUUID(), kind: 'buy', trade_date: '2026-01-10', quantity: '3.123456789', price: '10.000000001', currency: 'EUR', fx_rate: '1' }]))
    const snap = async () => [(await db.pool.query(`select (to_jsonb(s) - '{sector,country,asset_class,target_weight}'::text[])::text x from public.securities s`)).rows, (await db.pool.query('select to_jsonb(t)::text x from public.transactions t')).rows, await asRole(db.pool, 'authenticated', u, async c => (await c.query('select public.depot_version() v')).rows)]
    const before = await snap(); for (let i = 0; i < 2; i++) await db.pool.query(readFileSync(`${DIR}/${FILES[6]}`, 'utf8')); expect(await snap()).toEqual(before)
    expect((await db.pool.query('select sector, country, asset_class, target_weight from public.securities')).rows).toEqual([{ sector: null, country: null, asset_class: null, target_weight: null }])
  } finally { await db.stop() }
}, 60_000)

it('Aktualisieren von 5.6: vorhandene Werte bleiben gleich, Steuerangaben sind leer', async () => {
  const db = await startPostgres(55435, 7)
  try {
    const u = (await db.pool.query(`insert into auth.users (email) values ('u') returning id`)).rows[0].id
    await asRole(db.pool, 'authenticated', u, c => c.query('select public.record_transaction($1, $2)', [{ symbol: 'S', name: 'x', currency: 'EUR', exchange: '' }, { id: crypto.randomUUID(), kind: 'buy', trade_date: '2026-01-10', quantity: '3', price: '10', currency: 'EUR', fx_rate: '1' }]))
    await asRole(db.pool, 'authenticated', u, c => c.query(`update public.securities set sector = 'Energy', target_weight = 40 where symbol = 'S'`)); await asRole(db.pool, 'authenticated', u, c => c.query('insert into public.tax_years (year, bank_used) values (2026, 250)'))
    const snap = async () => [(await db.pool.query(`select (to_jsonb(s) - 'tax_class')::text x from public.securities s`)).rows, (await db.pool.query('select to_jsonb(t)::text x from public.transactions t')).rows, (await db.pool.query(`select (to_jsonb(y) - '{bank_loss_shares,bank_loss_other}'::text[])::text x from public.tax_years y`)).rows]
    const before = await snap(); for (let i = 0; i < 2; i++) await db.pool.query(readFileSync(`${DIR}/${FILES[7]}`, 'utf8')); expect(await snap()).toEqual(before)
  } finally { await db.stop() }
}, 60_000)

it('Aktualisieren von 5.7: Aktien, Buchungen, Alarme und E-Mail-Adresse bleiben gleich, Weg bleibt E-Mail', async () => {
  const db = await startPostgres(55436, 8)
  try {
    const u = (await db.pool.query(`insert into auth.users (email) values ('u') returning id`)).rows[0].id, as = (q: string, p: unknown[] = []) => asRole(db.pool, 'authenticated', u, c => c.query(q, p))
    const sid = (await as('select public.record_transaction($1, $2) id', [{ symbol: 'S', name: 'x', currency: 'EUR', exchange: '' }, { id: crypto.randomUUID(), kind: 'buy', trade_date: '2026-01-10', quantity: '3', price: '10', currency: 'EUR', fx_rate: '1' }])).rows[0].id
    await as(`insert into public.alerts (security_id, kind, price) values ($1, 'below', 5), ($1, 'above', 50)`, [sid]); await as(`insert into public.user_settings (alert_email) values ('a@b.de')`)
    await db.pool.query(`update public.alerts set triggered_at = now(), triggered_price = 4, mail_state = 'failed', mail_tries = 2 where kind = 'below'`)
    const snap = async () => [(await db.pool.query('select to_jsonb(s)::text x from public.securities s')).rows, (await db.pool.query('select to_jsonb(t)::text x from public.transactions t')).rows, (await db.pool.query(`select (to_jsonb(a) - 'push_state')::text x from public.alerts a order by id`)).rows, (await db.pool.query(`select (to_jsonb(s) - 'alert_channel')::text x from public.user_settings s`)).rows]
    const before = await snap(); for (let i = 0; i < 2; i++) await db.pool.query(readFileSync(`${DIR}/${FILES[8]}`, 'utf8')); expect(await snap()).toEqual(before)
    expect((await db.pool.query('select alert_channel from public.user_settings')).rows).toEqual([{ alert_channel: 'mail' }])
  } finally { await db.stop() }
}, 60_000)

it('Aktualisieren von 5.11: Alles bleibt gleich, auch ein Bestand über der neuen Grenze', async () => {
  const db = await startPostgres(55437, 9)
  try {
    const u = (await db.pool.query(`insert into auth.users (email) values ('u') returning id`)).rows[0].id, as = (q: string, p: unknown[] = []) => asRole(db.pool, 'authenticated', u, c => c.query(q, p))
    await as(`insert into public.securities (symbol, name, currency) select 'S' || g, 'x', 'EUR' from generate_series(1, 2100) g`)
    await as('select public.record_transaction($1, $2)', [{ symbol: 'S1', name: 'x', currency: 'EUR', exchange: '' }, { id: crypto.randomUUID(), kind: 'buy', trade_date: '2026-01-10', quantity: '3', price: '10', currency: 'EUR', fx_rate: '1' }])
    const snap = async () => { const out = []; for (const t of ['securities', 'transactions', 'depots', 'alerts', 'user_settings', 'backups']) out.push((await db.pool.query(`select to_jsonb(x)::text x from public.${t} x order by 1`)).rows); return out }
    const before = await snap(); for (let i = 0; i < 2; i++) await db.pool.query(readFileSync(`${DIR}/${FILES[9]}`, 'utf8')); expect(await snap()).toEqual(before)
    await as(`update public.securities set note = 'geht' where symbol = 'S2'`); await as('select public.record_transaction($1, $2)', [{ symbol: 'S1', name: 'x', currency: 'EUR', exchange: '' }, { id: crypto.randomUUID(), kind: 'buy', trade_date: '2026-01-11', quantity: '1', price: '10', currency: 'EUR', fx_rate: '1' }])
  } finally { await db.stop() }
}, 60_000)

it('Aktualisieren von 5.13: Daten gleich, alle Konten behalten vollen Zugang, alte Einladungen gelten weiter', async () => {
  const db = await startPostgres(55438, 11)
  try {
    const u = (await db.pool.query(`insert into auth.users (email) values ('u') returning id`)).rows[0].id, as = (q: string, p: unknown[] = []) => asRole(db.pool, 'authenticated', u, c => c.query(q, p)), buy = (d: string) => as('select public.record_transaction($1, $2)', [{ symbol: 'S1', name: 'x', currency: 'EUR', exchange: '' }, { id: crypto.randomUUID(), kind: 'buy', trade_date: d, quantity: '3', price: '10', currency: 'EUR', fx_rate: '1' }])
    await buy('2026-01-10'); await as(`select public.save_alert_email('a@b.de')`); const code = (await db.pool.query('select public.new_invite(2) c')).rows[0].c
    const snap = async () => { const out = []; for (const t of ['securities', 'transactions', 'depots', 'alerts', 'user_settings', 'backups']) out.push((await db.pool.query(`select to_jsonb(x)::text x from public.${t} x order by 1`)).rows); return out }
    const before = await snap(); for (let i = 0; i < 2; i++) await db.pool.query(readFileSync(`${DIR}/${FILES[11]}`, 'utf8')); expect(await snap()).toEqual(before)
    await buy('2026-01-11'); expect((await as('select count(*) n from public.transactions')).rows[0].n).toBe('2'); expect((await db.pool.query('select public.check_invite($1) r', [JSON.stringify({ user: { user_metadata: { invite: code } } })])).rows[0].r).toEqual({}); expect((await db.pool.query('select count(*) n from public.user_access')).rows[0].n).toBe('0')
  } finally { await db.stop() }
}, 60_000)

it('Aktualisieren von 5.15: vorhandene Alarme bleiben gleich, keiner ist pausiert, der Weg folgt dem Konto', async () => {
  const db = await startPostgres(55439, 12)
  try {
    const u = (await db.pool.query(`insert into auth.users (email) values ('u') returning id`)).rows[0].id, as = (q: string, p: unknown[] = []) => asRole(db.pool, 'authenticated', u, c => c.query(q, p))
    await as('select public.record_transaction($1, $2)', [{ symbol: 'S1', name: 'x', currency: 'EUR', exchange: '' }, { id: crypto.randomUUID(), kind: 'buy', trade_date: '2026-01-10', quantity: '3', price: '10', currency: 'EUR', fx_rate: '1' }])
    await as(`insert into public.alerts (security_id, kind, price, enabled) select id, 'below', 5, true from public.securities union all select id, 'above', 50, false from public.securities`); await as(`select public.save_alert_email('a@b.de')`); await as(`select public.save_alert_channel('both')`)
    await db.pool.query(`update public.alerts set triggered_at = now(), triggered_price = 4, mail_state = 'failed', mail_tries = 2 where kind = 'below'`)
    const open = async () => (await asRole(db.pool, 'service_role', null, c => c.query('select public.open_alerts() r'))).rows
    const snap = async () => { const out: unknown[] = [await open()]; for (const t of ['securities', 'transactions', 'depots', 'user_settings', 'backups']) out.push((await db.pool.query(`select to_jsonb(x)::text x from public.${t} x order by 1`)).rows); out.push((await db.pool.query(`select (to_jsonb(x) - '{paused,channel}'::text[])::text x from public.alerts x order by id`)).rows); return out }
    const before = await snap(); for (let i = 0; i < 2; i++) await db.pool.query(readFileSync(`${DIR}/${FILES[12]}`, 'utf8')); expect(await snap()).toEqual(before)
    expect((await db.pool.query('select distinct paused, channel from public.alerts')).rows).toEqual([{ paused: false, channel: null }])
  } finally { await db.stop() }
}, 60_000)
