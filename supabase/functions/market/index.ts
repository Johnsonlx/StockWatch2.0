/**
 * Kursdienst (Supabase Edge Function).
 * Hält Anbieterschlüssel vom Browser fern, umgeht fremde CORS-Proxys, speichert zwischen und
 * liefert bei Ausfällen den letzten bekannten Kurs - ausdrücklich als veraltet gekennzeichnet.
 */
import { type ChartData, parseFinnhubQuote, parseFx, parseSearch, parseYahooChart, parseYahooIntraday, type Series, SYMBOL } from './providers.ts'

const env = (k: string, d = '') => Deno.env.get(k) || d
const BASE = env('SUPABASE_URL')
const SECRET = (() => { try { return JSON.parse(env('SUPABASE_SECRET_KEYS')).default as string } catch { return env('SUPABASE_SERVICE_ROLE_KEY') } })()
const YAHOO = env('YAHOO_BASE', 'https://query1.finance.yahoo.com')
const FINNHUB = env('FINNHUB_BASE', 'https://finnhub.io')
const FX = env('FX_BASE', 'https://api.frankfurter.dev')
const FINNHUB_KEY = env('FINNHUB_API_KEY')
const TTL = { quote: Number(env('QUOTE_TTL_SECONDS', '60')), history: 6 * 3600, day: 60, week: 300, fx: 3 * 3600, search: 86400 }

const CORS = { 'Access-Control-Allow-Origin': env('ALLOWED_ORIGIN', '*'), 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' }
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
// Neue sb_secret_-Schlüssel gehören nur in `apikey`; alte JWT-Schlüssel zusätzlich in `Authorization`.
const admin = () => ({ apikey: SECRET, ...(SECRET.startsWith('eyJ') ? { Authorization: `Bearer ${SECRET}` } : {}) })

async function getJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(8000) })
      if (r.ok) return await r.json()
      await r.body?.cancel()
      throw Object.assign(new Error(`HTTP ${r.status}`), { retry: r.status >= 500 })
    } catch (e) {
      if (attempt >= 1 || (e as { retry?: boolean }).retry === false) throw e
      await new Promise(ok => setTimeout(ok, 300 + Math.random() * 200))
    }
  }
}

interface Entry { payload: any; at: number }
async function readCache(keys: string[]): Promise<Map<string, Entry>> {
  const out = new Map<string, Entry>()
  try {
    const list = keys.map(k => `"${k}"`).join(',')
    const r = await fetch(`${BASE}/rest/v1/market_cache?select=key,payload,fetched_at&key=in.(${encodeURIComponent(list)})`, { headers: admin() })
    if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text()}`)
    for (const c of await r.json()) out.set(c.key, { payload: c.payload, at: Date.parse(c.fetched_at) })
  } catch (e) { console.error('Zwischenspeicher nicht lesbar:', (e as Error).message) }
  return out
}
async function writeCache(key: string, payload: unknown) {
  try {
    const r = await fetch(`${BASE}/rest/v1/market_cache?on_conflict=key`, {
      method: 'POST', headers: { ...admin(), 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{ key, payload, fetched_at: new Date().toISOString() }]),
    })
    if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text()}`)
  } catch (e) { console.error('Zwischenspeicher nicht schreibbar:', (e as Error).message) }
}

/** Frisch aus dem Speicher, sonst vom Anbieter, bei Ausfall der letzte bekannte Stand. */
async function cached<T>(key: string, ttl: number, load: () => Promise<T>, hit?: Entry, usable: (p: T) => boolean = () => true): Promise<{ data: T; stale: boolean }> {
  const ok = hit && usable(hit.payload) ? hit : undefined
  if (ok && Date.now() - ok.at < ttl * 1000) return { data: ok.payload, stale: false }
  try {
    const data = await load()
    await writeCache(key, data)
    return { data, stale: false }
  } catch (e) {
    console.error(`${key}: ${(e as Error).message}`)
    if (ok) return { data: ok.payload, stale: true }
    throw e
  }
}
/** höchstens `size` gleichzeitige Abrufe */
async function pool<T>(items: T[], size: number, run: (x: T) => Promise<void>) {
  const queue = [...items]
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (queue.length) await run(queue.shift()!) }))
}

const yahooRaw = (symbol: string, query: string) =>
  getJson(`${YAHOO}/v8/finance/chart/${encodeURIComponent(symbol)}?${query}`, { 'User-Agent': 'Mozilla/5.0' })
const yahoo = (symbol: string, query: string) => yahooRaw(symbol, `interval=1d&events=split&${query}`).then(j => parseYahooChart(j, symbol))

async function loadQuote(symbol: string): Promise<Omit<ChartData, 'closes' | 'splits'>> {
  let d: ChartData
  try { d = await yahoo(symbol, 'range=10d') } catch (e) {
    if (!FINNHUB_KEY || /[.^=-]/.test(symbol)) throw e
    d = parseFinnhubQuote(await getJson(`${FINNHUB}/api/v1/quote?symbol=${symbol}`, { 'X-Finnhub-Token': FINNHUB_KEY }), symbol)
  }
  const { closes: _c, splits: _s, ...quote } = d
  return quote
}

const symbolsOf = (v: unknown, max: number): string[] => {
  const s = [...new Set((Array.isArray(v) ? v : []).map(x => String(x).toUpperCase()))]
  if (s.length > max || s.some(x => !SYMBOL.test(x))) throw new RangeError('Ungültige Symbolliste')
  return s
}
const dateOf = (v: unknown): string => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(Date.parse(v))) throw new RangeError('Ungültiges Datum')
  return v
}

async function handle(b: any) {
  const errors: Record<string, string> = {}
  if (b?.action === 'quotes') {
    const symbols = symbolsOf(b.symbols, 200)
    const hits = await readCache(symbols.map(s => `quote:${s}`))
    const quotes: Record<string, unknown> = {}
    await pool(symbols, 8, async s => {
      try { const { data, stale } = await cached(`quote:${s}`, TTL.quote, () => loadQuote(s), hits.get(`quote:${s}`)); quotes[s] = { ...data, stale } }
      catch { errors[s] = 'Kein Kurs verfügbar' }
    })
    return { quotes, errors }
  }
  if (b?.action === 'history') {
    const symbols = symbolsOf(b.symbols, 200), from = dateOf(b.from)
    const hits = await readCache(symbols.map(s => `history:${s}`))
    const history: Record<string, unknown> = {}
    await pool(symbols, 6, async s => {
      try {
        const { data } = await cached(`history:${s}`, TTL.history, async () => {
          // 14 Tage Vorlauf, damit auch am ersten Tag (Wochenende, Feiertag) ein Kurs vorliegt
          const start = Math.floor(Date.parse(from) / 1000) - 14 * 86400
          const d = await yahoo(s, `period1=${start}&period2=${Math.floor(Date.now() / 1000) + 86400}`)
          return { symbol: s, currency: d.currency, closes: d.closes, splits: d.splits, from }
        }, hits.get(`history:${s}`), p => p.from <= from)
        const first = new Date(Date.parse(from) - 14 * 86_400_000).toISOString().slice(0, 10)
        history[s] = { ...data, closes: data.closes.filter(c => c[0] >= first) }
      } catch { errors[s] = 'Keine Kurshistorie verfügbar' }
    })
    return { history, errors }
  }
  if (b?.action === 'intraday') {
    const [symbol] = symbolsOf([b.symbol], 1), range = b.range === '5d' ? '5d' : '1d', key = `intraday:${range}:${symbol}`
    try {
      const { data, stale } = await cached(key, range === '1d' ? TTL.day : TTL.week,
        async () => parseYahooIntraday(await yahooRaw(symbol!, `range=${range}&interval=${range === '1d' ? '5m' : '15m'}`), symbol!), (await readCache([key])).get(key))
      return { intraday: { ...data, stale } }
    } catch { return { intraday: null } }
  }
  if (b?.action === 'fx') {
    const currencies = symbolsOf(b.currencies, 40).filter(c => c !== 'EUR'), from = dateOf(b.from)
    if (currencies.some(c => !/^[A-Z]{3}$/.test(c))) throw new RangeError('Ungültige Währung')
    const hits = await readCache(currencies.map(c => `fx:${c}`))
    const rates: Record<string, Series> = {}
    await pool(currencies, 4, async c => {
      try {
        const { data } = await cached(`fx:${c}`, TTL.fx, async () => {
          const start = new Date(Date.parse(from) - 14 * 86_400_000).toISOString().slice(0, 10)
          return { from, series: parseFx(await getJson(`${FX}/v1/${start}..?symbols=${c}`), c) }
        }, hits.get(`fx:${c}`), p => p.from <= from)
        rates[c] = data.series
      } catch { errors[c] = 'Kein Umrechnungskurs verfügbar' }
    })
    return { rates, errors }
  }
  if (b?.action === 'search') {
    const q = String(b.q ?? '').trim().slice(0, 60)
    if (q.length < 2) return { hits: [] }
    const key = `search:${q.toLowerCase().replace(/["\\]/g, '')}`
    const { data } = await cached(key, TTL.search, async () =>
      parseSearch(await getJson(`${YAHOO}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0`, { 'User-Agent': 'Mozilla/5.0' })), (await readCache([key])).get(key))
    return { hits: data }
  }
  throw new RangeError('Unbekannte Aktion')
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return reply({ error: 'Nur POST' }, 405)
  const auth = req.headers.get('Authorization') ?? ''
  try {
    const user = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: SECRET, Authorization: auth } })
    await user.body?.cancel()
    if (!user.ok) return reply({ error: 'Nicht angemeldet' }, 401)
    return reply(await handle(await req.json()))
  } catch (e) {
    if (e instanceof RangeError || e instanceof SyntaxError) return reply({ error: e.message }, 400)
    console.error(e)
    return reply({ error: 'Datenquelle nicht erreichbar' }, 502)
  }
})
