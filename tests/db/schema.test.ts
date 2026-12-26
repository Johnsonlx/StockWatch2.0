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
