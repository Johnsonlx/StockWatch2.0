/**
 * Lokaler Teststack für die Browsertests.
 *  ECHT:         PostgreSQL mit ausgelieferter Migration, Rollen und Zugriffsregeln; Kursdienst in Deno; supabase-js im Browser.
 *  NACHGEBILDET: Supabase Auth und PostgREST (nur die benutzten Aufrufe), Yahoo, Finnhub, Frankfurter.
 * Start: node tests/stack/server.ts   (http://127.0.0.1:54330)
 */
import { spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { asRole, startPostgres } from './postgres.ts'

const PORT = 54330, FN = 54331, MOCK = 54332
const SECRET = 'sb_secret_test', PUBLIC = 'sb_publishable_test'
const ROOT = join(import.meta.dirname, '../..')
const db = await startPostgres(55432)

// ---------- simulierte Kursanbieter ----------
const DAY = 86400
const mock = { cut: false, invite: false, codeAge: 0, pushStatus: 201, release: '', mailDown: false, down: false, fxDown: false, calls: [] as string[], price: {} as Record<string, number> }
const BOOK: Record<string, { name: string; cur: string; base: number; exch: string; split?: [string, number] }> = {
  'SAP.DE': { name: 'SAP SE', cur: 'EUR', base: 200, exch: 'XETRA' }, 'BMW.DE': { name: 'Bayerische Motoren Werke AG', cur: 'EUR', base: 80, exch: 'XETRA' },
  AAPL: { name: 'Apple Inc.', cur: 'USD', base: 220, exch: 'NasdaqGS' }, 'SHEL.L': { name: 'Shell plc', cur: 'GBp', base: 2600, exch: 'LSE' }, NVDA: { name: 'NVIDIA Corporation', cur: 'USD', base: 120, exch: 'NasdaqGS', split: ['2024-06-10', 10] },
  'EUNL.DE': { name: 'iShares Core MSCI World', cur: 'EUR', base: 100, exch: 'XETRA' }, '^GDAXI': { name: 'DAX P', cur: 'EUR', base: 20000, exch: 'XETRA' },
}
const mails: { to: string[]; subject: string; text: string; key: string }[] = []
const pushes: { path: string; headers: Record<string, unknown>; body: string }[] = []
const at = (iso: string) => Date.parse(iso) / 1000
createServer((req, res) => {
  const u = new URL(req.url!, 'http://x'), send = (s: number, b: unknown) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)) }
  mock.calls.push(u.pathname)
  if (u.pathname.startsWith('/v1/') && u.pathname.includes('..')) {
    if (mock.fxDown) return send(503, {})
    const c = u.searchParams.get('symbols')!, rates: Record<string, object> = {}
    for (let t = at(u.pathname.slice(4, 14)); t < Date.now() / 1000; t += DAY) { const d = new Date(t * 1000); if (d.getUTCDay() % 6) rates[d.toISOString().slice(0, 10)] = { [c]: c === 'USD' ? 1.1 : c === 'GBP' ? 0.85 : 0.95 } }
    return send(200, { amount: 1, base: 'EUR', rates })
  }
  if (u.pathname === '/emails') {
    let raw = ''; req.on('data', c => { raw += c }); req.on('end', () => {
      if (mock.mailDown) return send(500, { message: 'down' })
      const key = String(req.headers['idempotency-key']), m = JSON.parse(raw)
      if (req.headers.authorization !== 'Bearer re_test') return send(401, { message: 'invalid key' })
      if (!mails.some(x => x.key === key)) mails.push({ ...m, key })
      send(200, { id: 'x' })
    }); return
  }
  if (u.pathname.startsWith('/push/')) { const c: Buffer[] = []; req.on('data', x => c.push(x)); req.on('end', () => { pushes.push({ path: u.pathname, headers: req.headers, body: Buffer.concat(c).toString('base64') }); send(mock.pushStatus, {}) }); return }
  if (mock.down) return send(503, {})
  if (u.pathname === '/v1/finance/search') { const q = u.searchParams.get('q')!.toLowerCase(); return send(200, { ...(Number(u.searchParams.get('newsCount')) > 0 && { news: [['SAP hebt die Prognose an', 2], ['Ganz andere Firma wächst', 1], ['Apple stellt Geräte vor', 5]].map(([title, h]) => ({ title, publisher: 'Testblatt', link: `https://news.example/${h}`, providerPublishTime: Math.floor(Date.now() / 1000) - Number(h) * 3600 })) }), quotes: Object.entries(BOOK).filter(([s, b]) => (s + b.name + (s === 'BMW.DE' ? 'DE0005190003' : '')).toLowerCase().includes(q)).map(([symbol, b]) => ({ symbol, longname: b.name, exchDisp: b.exch, ...(symbol === 'EUNL.DE' ? { quoteType: 'ETF', typeDisp: 'ETF' } : { quoteType: 'EQUITY', typeDisp: 'Equity', ...(symbol === 'SHEL.L' ? {} : { sector: symbol === 'BMW.DE' ? 'Consumer Cyclical' : 'Technology' }) }) })) }) }
  if (u.pathname === '/api/v1/stock/profile2') return send(200, u.searchParams.get('symbol') === 'AAPL' ? { country: 'US', ticker: 'AAPL', finnhubIndustry: 'Technology' } : {})
  const s = decodeURIComponent(u.pathname.split('/').at(-1)!), b = BOOK[s] ?? (s.startsWith('PERF') ? { name: s, cur: 'EUR', base: 100, exch: 'XETRA' } : undefined)
  // Fondsanteil wie bei Yahoo Stuttgart: aktueller Kurs ja, Verlauf nein
  if (s === 'FONDS.SG') return send(200, { chart: { result: [{ meta: { symbol: s, currency: 'EUR', shortName: 'Fonds ohne Verlauf', fullExchangeName: 'Stuttgart', gmtoffset: 0, regularMarketPrice: 12.69, regularMarketTime: Math.floor(Date.now() / 1000), chartPreviousClose: 12.63 }, indicators: { quote: [{}] } }] } })
  if (!b) return send(404, { chart: { result: null, error: { code: 'Not Found' } } })
  const iv = u.searchParams.get('interval')
  if (iv === '5m' || iv === '15m') {
    const end = Math.floor(Date.now() / 1000), days = u.searchParams.get('range') === '5d' ? 5 : 1, t: number[] = [], c: number[] = []
    for (let k = days - 1; k >= 0; k--) for (let i = 0; i < 30; i++) { t.push(end - k * DAY - (29 - i) * 900); c.push(b.base * (1 + 0.01 * Math.sin(i / 4 + k))) }
    return send(200, { chart: { result: [{ meta: { symbol: s, currency: b.cur, chartPreviousClose: b.base * (days === 5 ? 1.05 : 0.98) }, timestamp: t, indicators: { quote: [{ close: c }] } }] } })
  }
  const now = Math.floor(Date.now() / 1000), from = Number(u.searchParams.get('period1') ?? now - 14 * DAY), ts: number[] = [], close: number[] = []
  const midnight = Math.floor(from / DAY) * DAY
  for (let t = midnight + 10 * 3600; t < now - DAY; t += DAY) if (new Date(t * 1000).getUTCDay() % 6) { ts.push(t); close.push(b.base * (1 + 0.1 * Math.sin(t / DAY / 25))) }
  const price = mock.price[s] ?? b.base
  ts.push(now); close.push(price)
  send(200, { chart: { result: [{ meta: { symbol: s, currency: b.cur, longName: b.name, fullExchangeName: b.exch, gmtoffset: 0, regularMarketPrice: price, regularMarketTime: now }, timestamp: ts, indicators: { quote: [{ close }] }, events: s === 'SAP.DE' ? { dividends: { a: { amount: 4, date: Math.floor(now / DAY) * DAY - 100 * DAY + 36000 } } } : b.split && at(b.split[0]) > from ? { splits: { x: { date: at(b.split[0]) + 36000, numerator: b.split[1], denominator: 1 } } } : undefined }] } })
}).listen(MOCK, '127.0.0.1')

// ---------- echter Kursdienst ----------
const deno = spawn(join(ROOT, 'node_modules/.bin/deno'), ['run', '--no-check', '--allow-net=127.0.0.1', '--allow-env', join(ROOT, 'tests/stack/serve-market.ts'), String(FN)], {
  stdio: ['ignore', 'inherit', 'inherit'],
  env: { PATH: process.env.PATH, HOME: process.env.HOME, SUPABASE_URL: `http://127.0.0.1:${PORT}`, SUPABASE_SECRET_KEYS: JSON.stringify({ default: SECRET }), YAHOO_BASE: `http://127.0.0.1:${MOCK}`, FX_BASE: `http://127.0.0.1:${MOCK}`, FINNHUB_BASE: `http://127.0.0.1:${MOCK}`, QUOTE_TTL_SECONDS: '1', PUSH_TEST_ORIGIN: `http://127.0.0.1:${MOCK}`, RESEND_BASE: `http://127.0.0.1:${MOCK}`, RESEND_API_KEY: 're_test' },
})

// ---------- Nachbildung Auth + PostgREST ----------
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const codes = new Map<string, number>() // letzter eingegebener Code je Konto, wie `amr` bei Supabase
const jwt = (sub: string, email: string, aal = 'aal1') => { const h = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, email, aal, role: 'authenticated', aud: 'authenticated', amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }, ...(aal === 'aal2' ? [{ method: 'totp', timestamp: (codes.get(sub) ?? 0) - mock.codeAge }] : [])], exp: Math.floor(Date.now() / 1000) + 3600 })}`; return `${h}.${createHmac('sha256', 'test').update(h).digest('base64url')}` }
const verify = (t = ''): { sub: string; email: string; aal: string; amr: object[] } | null => { const [h, p, s] = t.replace(/^Bearer /, '').split('.'); if (!s || createHmac('sha256', 'test').update(`${h}.${p}`).digest('base64url') !== s) return null; return JSON.parse(Buffer.from(p!, 'base64url').toString()) }
const factorsOf = async (id: string) => (await db.pool.query('select id, friendly_name, status, created_at, created_at as updated_at, $2::text as factor_type from auth.mfa_factors where user_id = $1 order by created_at', [id, 'totp'])).rows
const user = async (id: string, email: string) => ({ id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, factors: await factorsOf(id), created_at: new Date().toISOString() })
/** wie Supabase: „Before User Created“ läuft mit der Rolle des Anmeldedienstes */
const hook = async (event: object) => { const c = await db.pool.connect(); try { await c.query('begin'); await c.query('set local role supabase_auth_admin'); const r = (await c.query('select public.check_invite($1) r', [JSON.stringify(event)])).rows[0].r; await c.query('commit'); return r } finally { c.release() } }
const era = new Map<string, number>() // zählt „Überall abmelden“: ältere Anmeldungen lassen sich danach nicht mehr erneuern
const sess = async (id: string, email: string, aal = 'aal1') => ({ access_token: jwt(id, email, aal), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: `${id}~${email}~${aal}~${era.get(id) ?? 0}`, user: await user(id, email) })
/** Zeitbasierter Code nach RFC 6238, wie ihn jede Authenticator-App berechnet; der Schlüssel liegt hier hexadezimal vor. */
const totp = (secret: string, step = 0) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step)); const h = createHmac('sha1', Buffer.from(secret, 'hex')).update(c).digest(), o = h[19]! & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0') }
const body = async (req: IncomingMessage) => { let s = ''; for await (const c of req) s += c; return s ? JSON.parse(s) : {} }
const ident = (s: string) => { if (!/^[a-z_0-9]+$/.test(s)) throw Object.assign(new Error('ident ' + s), { code: '42703' }); return `"${s}"` }
const col = (s: string) => { const [c, t] = s.split('::'); return `${ident(c!)}${t ? `::${ident(t)}` : ''} as ${ident(c!)}` }

async function rest(req: IncomingMessage, res: ServerResponse, u: URL) {
  const send = (s: number, b?: unknown) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(b === undefined ? '' : JSON.stringify(b)) }
  const who = verify(req.headers.authorization)
  const role = req.headers.apikey === SECRET && !req.headers.authorization ? 'service_role' : who ? 'authenticated' : 'anon'
  const args: unknown[] = [], arg = (v: unknown) => `$${args.push(v)}`
  const data = req.method === 'GET' || req.method === 'DELETE' ? null : await body(req)
  const [, , , table, fn] = u.pathname.split('/')
  let sql: string
  if (table === 'rpc') sql = `select public.${ident(fn!)}(${Object.entries(data).map(([k, v]) => `${ident(k)} => ${arg(typeof v === 'object' && v ? JSON.stringify(v) : v)}`).join(', ')}) as r`
  else {
    const T = `public.${ident(table!)}`, where: string[] = []
    for (const [k, v] of u.searchParams) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue
      if (v.startsWith('eq.')) where.push(`${ident(k)} = ${arg(v.slice(3))}`)
      else if (v.startsWith('gte.')) where.push(`${ident(k)} >= ${arg(v.slice(4))}`)
      else if (v.startsWith('in.(')) where.push(`${ident(k)} = any(${arg(v.slice(4, -1).split(',').map(x => x.replace(/^"|"$/g, '')))})`)
      else throw new Error('Filter nicht nachgebildet: ' + v)
    }
    const W = where.length ? ` where ${where.join(' and ')}` : '', sel = u.searchParams.get('select'), cols = !sel || sel === '*' ? '*' : sel.split(',').map(col).join(', ')
    if (req.method === 'GET') { const o = u.searchParams.get('order'); sql = `select ${cols} from ${T}${W}${o ? ` order by ${o.split(',').map(x => `${ident(x.split('.')[0]!)}${x.includes('.desc') ? ' desc' : ''}`).join(', ')}` : ''} limit ${Math.min(1000, Number(u.searchParams.get('limit') ?? 1000))} offset ${Number(u.searchParams.get('offset') ?? 0)}` }
    else if (req.method === 'DELETE') sql = `delete from ${T}${W}`
    else if (req.method === 'PATCH') sql = `update ${T} set ${Object.entries(data).map(([k, v]) => `${ident(k)} = ${arg(v)}`).join(', ')}${W}${sel ? ` returning ${cols}` : ''}`
    else { const rows = [data].flat(), keys = Object.keys(rows[0]), c = u.searchParams.get('on_conflict'); sql = `insert into ${T} (${keys.map(ident).join(', ')}) values ${rows.map(r => `(${keys.map(k => arg(typeof r[k] === 'object' && r[k] ? JSON.stringify(r[k]) : r[k])).join(', ')})`).join(', ')}${c ? ` on conflict (${c.split(',').map(ident).join(', ')}) do update set ${keys.map(k => `${ident(k)} = excluded.${ident(k)}`).join(', ')}` : ''}` }
  }
  try {
    const r = await asRole(db.pool, role, who?.sub ?? null, c => c.query(sql, args), who?.aal, who?.amr)
    if (table === 'rpc') return send(200, r.rows[0].r === '' ? null : r.rows[0].r)
    if (String(req.headers.accept).includes('pgrst.object')) return r.rows[0] ? send(200, r.rows[0]) : send(406, { code: 'PGRST116', message: 'no rows', details: 'The result contains 0 rows' })
    return req.method === 'GET' || r.rows.length || u.searchParams.has('select') ? send(200, r.rows) : send(204)
  } catch (e) { const x = e as { code?: string; message: string; detail?: string }; send(x.code === '42501' ? 403 : x.code === '23505' ? 409 : 400, { code: x.code, message: x.message, details: x.detail ?? null, hint: null }) }
}

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }
createServer(async (req, res) => {
  const u = new URL(req.url!, `http://127.0.0.1:${PORT}`), send = (s: number, b?: unknown) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(b === undefined ? '' : JSON.stringify(b)) }
  try {
    if (u.pathname === '/__mock') { if (req.method === 'POST') { const o = await body(req); if (o.clearCache) await db.pool.query('truncate public.market_cache'); if (o.staleCache) await db.pool.query(`update public.market_cache set fetched_at = now() - interval '2 days'`); delete o.clearCache; delete o.staleCache; Object.assign(mock, o) } return send(200, mock) }
    if (u.pathname === '/__code') return send(200, { code: totp(u.searchParams.get('secret')!) })
    if (u.pathname === '/__mails') return send(200, mails)
    if (u.pathname === '/__pushes') return send(200, pushes)
    if (u.pathname === '/__sql') return send(200, (await db.pool.query((await body(req)).sql)).rows)
    if (mock.cut && /^\/(rest|functions|auth)\/v1\//.test(u.pathname)) return req.socket.destroy() // Server weg, Gerät hat Netz
    if (u.pathname.startsWith('/auth/v1/')) {
      const p = u.pathname.slice(9), q = async (e: string) => (await db.pool.query('select id, password from auth.users where email = $1', [e])).rows[0]
      if (p === 'signup') { const { email, password, data } = await body(req); if (await q(email)) return send(422, { code: 'user_already_exists', message: 'User already registered' }); if (mock.invite) { const e = await hook({ metadata: { name: 'before-user-created' }, user: { email, user_metadata: data ?? {} } }); if (e.error) return send(e.error.http_code, { code: e.error.http_code, error_code: 'unknown', msg: e.error.message }) } const id = randomUUID(); await db.pool.query('insert into auth.users (id, email, password, raw_user_meta_data, last_sign_in_at) values ($1, $2, $3, $4, now())', [id, email, password, JSON.stringify(data ?? {})]); return send(200, await sess(id, email)) }
      if (p === 'token') { const d = await body(req); if (d.refresh_token) { const [id, email, aal, age] = d.refresh_token.split('~'); if (Number(age) !== (era.get(id) ?? 0)) return send(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token: Refresh Token Not Found' }); const on = (await factorsOf(id)).some(f => f.status === 'verified'); return send(200, await sess(id, email, on ? aal : 'aal1')) } const r = await q(d.email); return r?.password === d.password ? send(200, await sess(r.id, d.email)) : send(400, { code: 'invalid_credentials', message: 'Invalid login credentials' }) }
      if (p === 'logout' && u.searchParams.get('scope') === 'global') { const w = verify(req.headers.authorization); if (w) era.set(w.sub, (era.get(w.sub) ?? 0) + 1); return send(204) }
      if (p.startsWith('factors')) {
        const w = verify(req.headers.authorization), [, id, what] = p.split('/'); if (!w) return send(401, { message: 'invalid JWT' })
        if (!id) { const { friendly_name } = await body(req), secret = randomUUID().replaceAll('-', ''), f = randomUUID(); await db.pool.query('insert into auth.mfa_factors (id, user_id, friendly_name, secret) values ($1, $2, $3, $4)', [f, w.sub, friendly_name, secret]); return send(200, { id: f, type: 'totp', friendly_name, totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h3v3H0zM6 0h3v3H6zM0 6h3v3H0zM4 4h2v2H4zM7 7h2v2H7z"/></svg>', secret, uri: `otpauth://totp/StockWatch:${w.email}?secret=${secret}&issuer=StockWatch` } }) }
        const f = (await db.pool.query('select * from auth.mfa_factors where id = $1 and user_id = $2', [id, w.sub])).rows[0]; if (!f) return send(404, { code: 'mfa_factor_not_found', message: 'Factor not found' })
        if (what === 'challenge') return send(200, { id: randomUUID(), type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 })
        if (what === 'verify') { const { code } = await body(req); if (![0, -1].some(k => totp(f.secret, k) === code)) return send(422, { code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' }); await db.pool.query(`update auth.mfa_factors set status = 'verified' where id = $1`, [id]); codes.set(w.sub, Math.floor(Date.now() / 1000)); return send(200, await sess(w.sub, w.email, 'aal2')) }
        if (f.status === 'verified' && w.aal !== 'aal2') return send(422, { code: 'insufficient_aal', message: 'AAL2 required to unenroll verified factor' })
        await db.pool.query('delete from auth.mfa_factors where id = $1', [id]); return send(200, { id })
      }
      if (p.startsWith('admin/users/')) {
        if (req.headers.authorization !== `Bearer ${SECRET}`) return send(401, { message: 'not admin' })
        const id = p.split('/')[2]; if (req.method === 'DELETE') await db.pool.query('delete from auth.users where id = $1', [id]); else await db.pool.query('update auth.users set password = $2 where id = $1', [id, (await body(req)).password]); return send(200, {})
      }
      if (p === 'user' && req.method === 'PUT') { const w = verify(req.headers.authorization); if (!w) return send(401, { message: 'invalid JWT' }); await db.pool.query('update auth.users set password = $2 where id = $1', [w.sub, (await body(req)).password]); return send(200, await user(w.sub, w.email)) }
      if (p === 'user') { const w = verify(req.headers.authorization); return w ? send(200, await user(w.sub, w.email)) : send(401, { message: 'invalid JWT' }) }
      return send(204)
    }
    if (u.pathname.startsWith('/rest/v1/')) return await rest(req, res, u)
    if (u.pathname === '/functions/v1/market') {
      const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer)
      const r = await fetch(`http://127.0.0.1:${FN}/`, { method: req.method!, headers: { authorization: req.headers.authorization ?? '', 'content-type': 'application/json', ...(req.headers['x-alarm-key'] ? { 'x-alarm-key': String(req.headers['x-alarm-key']) } : {}) }, ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}) })
      res.writeHead(r.status, { 'content-type': 'application/json' }); return res.end(await r.text())
    }
    const f = join(ROOT, 'dist-test', normalize(u.pathname === '/' ? '/index.html' : u.pathname))
    if (!existsSync(f) || !statSync(f).isFile()) return send(404)
    // Neue Veröffentlichung nachstellen: andere Kennung in sw.js
    if (u.pathname === '/sw.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(readFileSync(f, 'utf8').replace(/'(stockwatch-[^']+)'/, `'$1${mock.release}'`)) }
    res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }); createReadStream(f).pipe(res)
  } catch (e) { console.error(e); send(500, { message: (e as Error).message }) }
}).listen(PORT, '127.0.0.1', () => console.log('Teststack bereit', PUBLIC))
let ending = false
const end = async () => { if (ending) return; ending = true; deno.kill(); await db.stop().catch(() => {}); process.exit(0) }
process.on('SIGTERM', end); process.on('SIGINT', end)
