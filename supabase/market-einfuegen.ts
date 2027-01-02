/**
 * Kursdienst (Supabase Edge Function).
 * Hält Anbieterschlüssel vom Browser fern, umgeht fremde CORS-Proxys, speichert zwischen und
 * liefert bei Ausfällen den letzten bekannten Kurs - ausdrücklich als veraltet gekennzeichnet.
 */

/** Anbieterformate -> einheitliche Kursdaten. Reine Funktionen ohne Netzwerk, dadurch automatisiert testbar. */
type Series = [string, number][]
interface ChartData {
  symbol: string; name: string; exchange: string; currency: string
  price: number; previousClose: number | null; asOf: string
  closes: Series; splits: Series; dividends: Series; source: string
}
/** Kurse in Untereinheiten (Pence, Agorot, Cent) werden immer in die Hauptwährung umgerechnet. */
const MINOR: Record<string, [string, number]> = { GBp: ['GBP', 100], GBX: ['GBP', 100], ILA: ['ILS', 100], ZAc: ['ZAR', 100] }
const SYMBOL = /^[A-Z0-9.^=-]{1,24}$/

const round = (n: number) => Number(n.toPrecision(12))
const isPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

function parseYahooChart(json: any, wanted: string): ChartData {
  const r = json?.chart?.result?.[0]
  const m = r?.meta
  if (!m || !isPrice(m.regularMarketPrice) || !m.currency || !m.regularMarketTime) throw new Error(`Yahoo: keine Kursdaten für ${wanted}`)
  if (String(m.symbol).toUpperCase() !== wanted) throw new Error(`Yahoo: falsches Symbol ${m.symbol}`)
  const [currency, factor] = MINOR[m.currency] ?? [m.currency, 1]
  // Kalendertag am Börsenplatz, nicht in UTC
  const day = (ts: number) => new Date((ts + (m.gmtoffset ?? 0)) * 1000).toISOString().slice(0, 10)
  const splits: Series = Object.values(r.events?.splits ?? {})
    .map((s: any): [string, number] => [day(s.date), s.numerator / s.denominator])
    .filter(s => Number.isFinite(s[1]) && s[1] > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  // Ausschüttungen je Aktie am Ex-Tag, von Yahoo auf den heutigen Split-Stand umgerechnet
  const dividends: Series = Object.values(r.events?.dividends ?? {})
    .map((d: any): [string, number] => [day(d.date), round(d.amount / factor)]).filter(d => isPrice(d[1])).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  const byDay = new Map<string, number>()
  const close: unknown[] = r.indicators?.quote?.[0]?.close ?? []
  ;(r.timestamp ?? []).forEach((ts: number, i: number) => { const c = close[i]; if (isPrice(c)) byDay.set(day(ts), c) })
  // Yahoo rechnet alte Kurse auf spätere Splits um. Rückgängig machen, damit sie zu den damals gehaltenen Stücken passen.
  const closes: Series = [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, c]) =>
    [d, round((c * splits.filter(s => s[0] > d).reduce((f, s) => f * s[1], 1)) / factor)])
  const marketDay = day(m.regularMarketTime)
  const before = closes.filter(c => c[0] < marketDay).at(-1)
  return {
    symbol: wanted, name: m.longName ?? m.shortName ?? wanted, exchange: m.fullExchangeName ?? m.exchangeName ?? '', currency,
    price: round(m.regularMarketPrice / factor),
    // Vortag im heutigen Split-Stand
    previousClose: before ? round(before[1] / splits.filter(s => s[0] > before[0] && s[0] <= marketDay).reduce((f, s) => f * s[1], 1)) : null,
    asOf: new Date(m.regularMarketTime * 1000).toISOString(), closes, splits, dividends, source: 'Yahoo Finance',
  }
}
/** Kurse innerhalb eines Tages für die Zeiträume 1T und 1W. `previous` ist der Schluss vor dem ersten Punkt. */
interface Intraday { symbol: string; currency: string; previous: number | null; points: Series }
function parseYahooIntraday(json: any, wanted: string): Intraday {
  const r = json?.chart?.result?.[0]
  const m = r?.meta
  if (!m || !m.currency || String(m.symbol).toUpperCase() !== wanted) throw new Error(`Yahoo: keine Kursdaten für ${wanted}`)
  const [currency, factor] = MINOR[m.currency] ?? [m.currency, 1]
  const close: unknown[] = r.indicators?.quote?.[0]?.close ?? []
  const points: Series = []
  ;(r.timestamp ?? []).forEach((ts: number, i: number) => { const c = close[i]; if (isPrice(c)) points.push([new Date(ts * 1000).toISOString(), round(c / factor)]) })
  if (!points.length) throw new Error(`Yahoo: keine Tageskurse für ${wanted}`)
  return { symbol: wanted, currency, previous: isPrice(m.chartPreviousClose) ? round(m.chartPreviousClose / factor) : null, points }
}
function parseFinnhubQuote(json: any, symbol: string): ChartData {
  // Finnhub meldet unbekannte Symbole als c = 0 mit HTTP 200
  if (!isPrice(json?.c) || !json.t) throw new Error(`Finnhub: kein Kurs für ${symbol}`)
  return { symbol, name: symbol, exchange: 'US', currency: 'USD', price: json.c, previousClose: isPrice(json.pc) ? json.pc : null, asOf: new Date(json.t * 1000).toISOString(), closes: [], splits: [], dividends: [], source: 'Finnhub' }
}
function parseSearch(json: any): { symbol: string; name: string; exchange: string; type: string }[] {
  const kinds = new Set(['EQUITY', 'ETF', 'MUTUALFUND', 'CRYPTOCURRENCY'])
  return (Array.isArray(json?.quotes) ? json.quotes : [])
    .filter((q: any) => typeof q.symbol === 'string' && SYMBOL.test(q.symbol.toUpperCase()) && kinds.has(q.quoteType))
    .slice(0, 8).map((q: any) => ({ symbol: q.symbol.toUpperCase(), name: q.longname ?? q.shortname ?? q.symbol, exchange: q.exchDisp ?? q.exchange ?? '', type: q.typeDisp ?? q.quoteType }))
}
/** Vorschlag für die Einordnung. Nur das genau gleiche Symbol zählt, ähnliche Treffer sind andere Firmen oder Börsen. */
function parseProfile(json: any, wanted: string): { type: string | null; sector: string | null } {
  const q = (Array.isArray(json?.quotes) ? json.quotes : []).find((x: any) => String(x?.symbol).toUpperCase() === wanted)
  return { type: typeof q?.quoteType === 'string' ? q.quoteType : null, sector: typeof q?.sector === 'string' && q.sector ? q.sector : null }
}
/** Termine für Quartalszahlen des genau gleichen Symbols, der nächste zuerst */
function parseEarnings(json: any, wanted: string): { date: string; hour: string | null }[] {
  return (Array.isArray(json?.earningsCalendar) ? json.earningsCalendar : [])
    .filter((x: any) => x?.symbol === wanted && /^\d{4}-\d{2}-\d{2}$/.test(x?.date)).map((x: any) => ({ date: x.date, hour: ['bmo', 'amc', 'dmh'].includes(x.hour) ? x.hour : null }))
    .sort((a: { date: string }, b: { date: string }) => (a.date < b.date ? -1 : 1))
}
// ---------- Nachrichten ----------
interface News { title: string; source: string; at: string; url: string }
const LEGAL = /^(ag|se|sa|nv|plc|inc|corp|corporation|co|company|ltd|limited|group|holding|holdings|kgaa|gmbh|aktiengesellschaft|spa|ab|asa|oyj|&|the)$/i
const COMMON = /^(deutsche|american|united|general|first|bank|international|national|global|royal|new|north|south|british|china|royale|societe|société|banco)$/i
/** Firmenname ohne Rechtsform, so kurz wie eindeutig möglich */
function coreName(name: string): string {
  const w = name.replace(/[.,()]/g, ' ').split(/\s+/).filter(x => x && !LEGAL.test(x))
  return w.length > 1 && COMMON.test(w[0]!) ? `${w[0]} ${w[1]}` : w[0] ?? ''
}
const NEWS_DAYS = 30
function toNews(title: unknown, source: unknown, seconds: unknown, url: unknown, now: number): News | null {
  // Nur https: Die Adresse wird in der App ein Link.
  if (typeof title !== 'string' || !title.trim() || typeof seconds !== 'number' || typeof url !== 'string' || !/^https:\/\/[^\s"'<>]+$/.test(url)) return null
  const at = seconds * 1000
  return at > now + 600_000 || at < now - NEWS_DAYS * 86_400_000 ? null : { title: title.trim().slice(0, 300), source: typeof source === 'string' ? source.slice(0, 80) : '', at: new Date(at).toISOString(), url }
}
const nameOf = (json: any, wanted: string): string => { const q = (Array.isArray(json?.quotes) ? json.quotes : []).find((x: any) => String(x?.symbol).toUpperCase() === wanted); return coreName(String(q?.longname ?? q?.shortname ?? '')) }
/** Die Suche liefert auch Meldungen zu anderen Firmen. Es bleibt nur, was das Symbol trägt oder den Namen in der Überschrift nennt. */
function parseNews(json: any, wanted: string, now: number, name = nameOf(json, wanted)): News[] {
  if (!Array.isArray(json?.news)) throw new Error('Yahoo: unerwartete Antwort bei Nachrichten')
  const word = name.length > 1 ? new RegExp(`(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu') : null
  return json.news.filter((n: any) => (Array.isArray(n?.relatedTickers) && n.relatedTickers.some((s: unknown) => String(s).toUpperCase() === wanted)) || (typeof n?.title === 'string' && word?.test(n.title)))
    .map((n: any) => toNews(n.title, n.publisher, n.providerPublishTime, n.link, now)).filter((n: News | null): n is News => n !== null)
}
const parseFinnhubNews = (json: any, now: number): News[] => (Array.isArray(json) ? json : []).map((n: any) => toNews(n?.headline, n?.source, n?.datetime, n?.url, now)).filter((n: News | null): n is News => n !== null)

const parseCountry = (json: any): string | null => (typeof json?.country === 'string' && /^[A-Z]{2}$/.test(json.country) ? json.country : null)
function parseFx(json: any, currency: string): Series {
  if (json?.base !== 'EUR' || typeof json.rates !== 'object') throw new Error('Frankfurter: unerwartete Antwort')
  const s = Object.entries(json.rates as Record<string, Record<string, number>>)
    .map(([d, r]): [string, number] => [d, r[currency]!]).filter(r => isPrice(r[1])).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  if (!s.length) throw new Error(`Frankfurter: keine Kurse für ${currency}`)
  return s
}

// ---------- Kursalarme ----------
interface OpenAlert {
  id: string; kind: 'buy' | 'sell' | 'below' | 'above'; waiting: boolean; triggered_at: string | null; triggered_price: number | null; quote_at: string | null
  mail_state: string | null; symbol: string; name: string; currency: string; email: string | null; price_limit: number | null
  /** ab 5.8 */ push_state?: string | null; channel?: 'mail' | 'push' | 'both'; devices?: { id: string; endpoint: string; p256dh: string; auth: string }[]
}
const reached = (kind: OpenAlert['kind'], price: number, limit: number) => (kind === 'buy' || kind === 'below' ? price <= limit : price >= limit)
function alertMail(a: OpenAlert, price: number, quoteAt: string): { subject: string; text: string } {
  const de = (v: number) => `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} ${a.currency === 'EUR' ? '€' : a.currency}`
  const when = new Date(quoteAt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' })
  const what = { buy: 'Kauflimit erreicht', sell: 'Verkaufsziel erreicht', below: 'Kurs auf oder unter deiner Grenze', above: 'Kurs auf oder über deiner Grenze' }[a.kind]
  return {
    subject: `${a.symbol}: ${what}`.replace(/[\r\n]+/g, ' '),
    text: `${a.name} (${a.symbol})\n${what}\n\nBeobachteter Kurs: ${de(price)}\nDeine Grenze: ${de(Number(a.price_limit ?? price))}\nKurs vom: ${when} Uhr (deutsche Zeit)\n\n` +
      'Kurse können je nach Börse etwa 15 Minuten verzögert sein. Diese Nachricht meldet nur den beobachteten Kurs. Sie ist keine Garantie, dass ein Kauf oder Verkauf zu diesem Kurs ausgeführt wird, und keine Anlageempfehlung.\n\n' +
      'Der Alarm meldet sich erst wieder, wenn du ihn in StockWatch erneut aktivierst.',
  }
}

// ---------- Push-Nachrichten (RFC 8291 und RFC 8292) ----------
const utf8 = (s: string) => new TextEncoder().encode(s)
const toB64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64u = (s: string): any => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const join = (...parts: any[]): any => { const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0)); let at = 0; for (const p of parts) { out.set(new Uint8Array(p), at); at += p.byteLength } return out }
const P256 = { name: 'ECDH', namedCurve: 'P-256' }
async function hkdf(salt: any, secret: any, info: any, length: number): Promise<any> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}
/** Verschlüsselt so, dass nur das Gerät mitliest, nicht Apple, Google oder Mozilla. `fixed` nur für den Test mit dem Beispiel der Norm. */
async function encryptPush(text: string, p256dh: string, auth: string, fixed?: { salt: any; keys: CryptoKeyPair }): Promise<any> {
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16)), keys = fixed?.keys ?? await crypto.subtle.generateKey(P256, true, ['deriveBits']) as CryptoKeyPair
  const theirs = fromB64u(p256dh), ours = await crypto.subtle.exportKey('raw', keys.publicKey)
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, P256, false, []) }, keys.privateKey, 256)
  const secret = await hkdf(fromB64u(auth), shared, join(utf8('WebPush: info\0'), theirs, ours), 32)
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'])
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: await hkdf(salt, secret, utf8('Content-Encoding: nonce\0'), 12) }, key, join(utf8(text), new Uint8Array([2])))
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), ours, body) // Satzlänge 4096, danach der eigene öffentliche Schlüssel
}
async function newPushKeys(): Promise<{ public_key: string; private_key: string }> {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  return { public_key: toB64u(await crypto.subtle.exportKey('raw', k.publicKey)), private_key: JSON.stringify(await crypto.subtle.exportKey('jwk', k.privateKey)) }
}
/** Ausweis gegenüber dem Push-Dienst, zwölf Stunden gültig */
async function pushAuthorization(endpoint: string, contact: string, keys: { public_key: string; private_key: string }, now = Date.now()): Promise<string> {
  const part = (o: object) => toB64u(utf8(JSON.stringify(o))), text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact })}`
  const { d, x, y, kty, crv } = JSON.parse(keys.private_key), key = await crypto.subtle.importKey('jwk', { d, x, y, kty, crv }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  return `vapid t=${text}.${toB64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(text)))}, k=${keys.public_key}`
}
/** Nur die Push-Dienste der Browserhersteller, damit niemand den Kursdienst fremde Adressen aufrufen lässt */
function pushHostOk(endpoint: string, extra = ''): boolean {
  try { const u = new URL(endpoint); return (!!extra && u.origin === extra) || (u.protocol === 'https:' && !u.port && /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname)) } catch { return false }
}
function alertPush(a: OpenAlert, price: number): { title: string; body: string } {
  const mail = alertMail(a, price, a.quote_at ?? new Date().toISOString()), de = (v: number) => `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} ${a.currency === 'EUR' ? '€' : a.currency}`
  return { title: mail.subject.replace(a.symbol, a.name || a.symbol), body: `Kurs ${de(price)}, deine Grenze ${de(Number(a.price_limit ?? price))}. Der Kurs kann verzögert sein.` }
}

const env = (k: string, d = '') => Deno.env.get(k) || d
const BASE = env('SUPABASE_URL')
const SECRET = (() => { try { return JSON.parse(env('SUPABASE_SECRET_KEYS')).default as string } catch { return env('SUPABASE_SERVICE_ROLE_KEY') } })()
const YAHOO = env('YAHOO_BASE', 'https://query1.finance.yahoo.com')
const FINNHUB = env('FINNHUB_BASE', 'https://finnhub.io')
const FX = env('FX_BASE', 'https://api.frankfurter.dev')
const FINNHUB_KEY = env('FINNHUB_API_KEY')
const TTL = { quote: Number(env('QUOTE_TTL_SECONDS', '60')), history: 6 * 3600, day: 60, week: 300, fx: 3 * 3600, search: 86400, profile: 30 * 86400, earnings: 86400, news: 600 }

const CORS = { 'Access-Control-Allow-Origin': env('ALLOWED_ORIGIN', '*'), 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' }
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
// Neue sb_secret_-Schlüssel gehören nur in `apikey`; alte JWT-Schlüssel zusätzlich in `Authorization`.
const admin = () => ({ apikey: SECRET, ...(SECRET.startsWith('eyJ') ? { Authorization: `Bearer ${SECRET}` } : {}) })

type Source = 'Yahoo' | 'Finnhub' | 'EZB'
const health = new Map<Source, { at: number; error: string | null }>()
/** Merkt sich den Zustand der Quelle, höchstens einmal je Minute oder wenn er sich ändert. Ohne Aktiennamen. */
async function note(source: Source, error: string | null) {
  const h = health.get(source)
  if (h && h.error === error && Date.now() - h.at < 60_000) return
  health.set(source, { at: Date.now(), error })
  await rpc('source_result', { p_source: source, p_error: error }).catch(e => console.error('Quellenzustand nicht gespeichert:', (e as Error).message))
}
const reason = (e: Error) => (/^HTTP \d+$/.test(e.message) ? e.message : e.name === 'TimeoutError' ? 'Zeitüberschreitung' : e instanceof SyntaxError ? 'Antwort nicht lesbar' : 'Keine Verbindung')

async function getJson(source: Source, url: string, headers: Record<string, string> = {}): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(8000) })
      if (r.ok) { const j = await r.json(); await note(source, null); return j }
      await r.body?.cancel()
      throw Object.assign(new Error(`HTTP ${r.status}`), { retry: r.status >= 500 })
    } catch (e) {
      if (attempt >= 1 || (e as { retry?: boolean }).retry === false) {
        // 404 heißt nur: Dieses Symbol gibt es dort nicht.
        if ((e as Error).message !== 'HTTP 404') await note(source, reason(e as Error))
        throw e
      }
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
  getJson('Yahoo', `${YAHOO}/v8/finance/chart/${encodeURIComponent(symbol)}?${query}`, { 'User-Agent': 'Mozilla/5.0' })
const yahoo = (symbol: string, query: string) => yahooRaw(symbol, `interval=1d&events=div%2Csplit&${query}`).then(j => parseYahooChart(j, symbol))

async function loadQuote(symbol: string): Promise<Omit<ChartData, 'closes' | 'splits' | 'dividends'>> {
  let d: ChartData
  try { d = await yahoo(symbol, 'range=10d') } catch (e) {
    if (!FINNHUB_KEY || /[.^=-]/.test(symbol)) throw e
    d = parseFinnhubQuote(await getJson('Finnhub', `${FINNHUB}/api/v1/quote?symbol=${symbol}`, { 'X-Finnhub-Token': FINNHUB_KEY }), symbol)
  }
  const { closes: _c, splits: _s, dividends: _d, ...quote } = d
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
          return { symbol: s, currency: d.currency, closes: d.closes, splits: d.splits, dividends: d.dividends, from }
        }, hits.get(`history:${s}`), p => p.from <= from && Array.isArray(p.dividends))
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
          return { from, series: parseFx(await getJson('EZB', `${FX}/v1/${start}..?symbols=${c}`), c) }
        }, hits.get(`fx:${c}`), p => p.from <= from)
        rates[c] = data.series
      } catch { errors[c] = 'Kein Umrechnungskurs verfügbar' }
    })
    return { rates, errors }
  }
  if (b?.action === 'profile') {
    const symbols = symbolsOf(b.symbols, 200), keyed = !!FINNHUB_KEY
    const hits = await readCache(symbols.map(s => `profile:${s}`))
    const profiles: Record<string, unknown> = {}
    await pool(symbols, 4, async s => {
      try {
        const { data } = await cached(`profile:${s}`, TTL.profile, async () => {
          const p = parseProfile(await getJson('Yahoo', `${YAHOO}/v1/finance/search?q=${encodeURIComponent(s)}&quotesCount=6&newsCount=0`, { 'User-Agent': 'Mozilla/5.0' }), s)
          // Das Land kennt nur Finnhub, im kostenlosen Tarif nur für Aktien an US-Börsen. Ohne Antwort beim nächsten Mal erneut fragen.
          let country: string | null = null, asked = keyed
          if (keyed && p.type === 'EQUITY' && !/[.^=-]/.test(s)) try { country = parseCountry(await getJson('Finnhub', `${FINNHUB}/api/v1/stock/profile2?symbol=${s}`, { 'X-Finnhub-Token': FINNHUB_KEY })) } catch { asked = false }
          return { ...p, country, asked }
        }, hits.get(`profile:${s}`), p => p.asked === keyed)
        profiles[s] = { type: data.type, sector: data.sector, country: data.country }
      } catch { errors[s] = 'Kein Vorschlag verfügbar' }
    })
    return { profiles, errors }
  }
  if (b?.action === 'earnings') {
    // Nur Finnhub, im kostenlosen Tarif nur Aktien an US-Börsen; ohne Schlüssel bleibt die Liste leer.
    const symbols = symbolsOf(b.symbols, 200), earnings: Record<string, unknown> = {}
    if (!FINNHUB_KEY) return { earnings, keyed: false, errors }
    const own = symbols.filter(s => !/[.^=-]/.test(s)), hits = await readCache(own.map(s => `earnings:${s}`)), iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
    await pool(own, 4, async s => {
      try {
        const { data } = await cached(`earnings:${s}`, TTL.earnings, async () => ({ dates: parseEarnings(await getJson('Finnhub', `${FINNHUB}/api/v1/calendar/earnings?from=${iso(0)}&to=${iso(180)}&symbol=${s}`, { 'X-Finnhub-Token': FINNHUB_KEY }), s) }), hits.get(`earnings:${s}`))
        if (data.dates.length) earnings[s] = data.dates
      } catch { errors[s] = 'Keine Termine verfügbar' }
    })
    return { earnings, keyed: true, errors }
  }
  if (b?.action === 'news') {
    const symbols = symbolsOf(b.symbols, 60), hits = await readCache(symbols.map(s => `news:${s}`)), news: Record<string, News[]> = {}
    const find = (q: string) => getJson('Yahoo', `${YAHOO}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=6&newsCount=10&lang=de-DE&region=DE`, { 'User-Agent': 'Mozilla/5.0' })
    let stale = false, at = Infinity
    await pool(symbols, 6, async s => {
      try {
        const r = await cached(`news:${s}`, b.fresh === true ? 60 : TTL.news, async () => {
          const now = Date.now(), first = await find(s), name = nameOf(first, s), list = parseNews(first, s, now, name)
          // Das Symbol allein findet bei deutschen Aktien oft wenig, der Firmenname mehr.
          if (list.length < 4 && name) try { list.push(...parseNews(await find(name), s, now, name)) } catch { /* es bleibt bei der ersten Suche */ }
          if (list.length < 4 && FINNHUB_KEY && !/[.^=-]/.test(s)) try {
            const iso = (d: number) => new Date(now - d * 86_400_000).toISOString().slice(0, 10)
            list.push(...parseFinnhubNews(await getJson('Finnhub', `${FINNHUB}/api/v1/company-news?symbol=${s}&from=${iso(14)}&to=${iso(0)}`, { 'X-Finnhub-Token': FINNHUB_KEY }), now))
          } catch { /* Ergänzung, kein Ausfall */ }
          return { at: now, list: [...new Map(list.map(n => [n.url, n])).values()].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 10) }
        }, hits.get(`news:${s}`))
        news[s] = r.data.list; stale ||= r.stale; at = Math.min(at, r.data.at)
      } catch { errors[s] = 'Keine Nachrichten verfügbar' }
    })
    // Der älteste Abruf gilt als Stand, damit die Anzeige nie zu frisch wirkt.
    return { news, stale, asOf: at === Infinity ? null : new Date(at).toISOString(), errors }
  }
  if (b?.action === 'search') {
    const q = String(b.q ?? '').trim().slice(0, 60)
    if (q.length < 2) return { hits: [] }
    const key = `search:${q.toLowerCase().replace(/["\\]/g, '')}`
    const { data } = await cached(key, TTL.search, async () =>
      parseSearch(await getJson('Yahoo', `${YAHOO}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0`, { 'User-Agent': 'Mozilla/5.0' })), (await readCache([key])).get(key))
    return { hits: data }
  }
  throw new RangeError('Unbekannte Aktion')
}

// ---------- Kursalarme ----------
const RESEND = env('RESEND_BASE', 'https://api.resend.com')
const RESEND_KEY = env('RESEND_API_KEY')
const MAIL_FROM = env('ALERT_FROM', 'StockWatch <onboarding@resend.dev>')

async function rpc(name: string, args: object = {}): Promise<any> {
  const r = await fetch(`${BASE}/rest/v1/rpc/${name}`, { method: 'POST', headers: { ...admin(), 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status} ${await r.text()}`)
  const t = await r.text()
  return t ? JSON.parse(t) : null
}
/** Grenze je Konto. Vor dem Einspielen von 5.12 gibt es die Funktion noch nicht; dann, und bei einer Störung, wird nicht gesperrt. */
async function allowed(uid: string, body: any): Promise<boolean> {
  const units = Array.isArray(body?.symbols) ? body.symbols.length : 1
  try { return await rpc('use_market', { p_user: uid, p_units: units }) !== false } catch (e) { if (!/HTTP 404/.test((e as Error).message)) console.error('Grenze nicht prüfbar:', (e as Error).message); return true }
}
async function adminRows(query: string): Promise<any[]> {
  const r = await fetch(`${BASE}/rest/v1/${query}`, { headers: admin() })
  if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text()}`)
  return await r.json()
}
/** null = angenommen, sonst Fehlertext. `once` verhindert beim Anbieter doppelten Versand nach einem Abbruch. */
async function sendMail(to: string, mail: { subject: string; text: string }, once: string): Promise<string | null> {
  if (!RESEND_KEY) return 'Im Kursdienst fehlt der Schlüssel RESEND_API_KEY.'
  try {
    const r = await fetch(`${RESEND}/emails`, { method: 'POST', headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': once }, body: JSON.stringify({ from: MAIL_FROM, to: [to], ...mail }), signal: AbortSignal.timeout(10_000) })
    if (r.ok) { await r.body?.cancel(); return null }
    const why = await r.json().then(j => String(j?.message ?? ''), () => '')
    if (/own email address/i.test(why)) return 'Resend sendet ohne eigene Domain nur an die Adresse deines Resend-Kontos. Bitte genau diese Adresse eintragen.'
    return `Der E-Mail-Dienst hat abgelehnt (${r.status}). ${why}`.trim()
  } catch { return 'Der E-Mail-Dienst ist nicht erreichbar.' }
}
// ---------- Push ----------
type Device = { id: string; endpoint: string; p256dh: string; auth: string }
let pushKeys: { public_key: string; private_key: string } | null = null
/** Eigenes Schlüsselpaar aus der Datenbank; beim ersten Mal entsteht es hier. */
async function keysForPush() {
  if (pushKeys) return pushKeys
  const read = async () => (await adminRows('push_config?select=public_key,private_key'))[0]
  let row = await read()
  if (!row) {
    // Zwei gleichzeitige Aufrufe: Nur einer kann anlegen, beide lesen danach dasselbe.
    const r = await fetch(`${BASE}/rest/v1/push_config`, { method: 'POST', headers: { ...admin(), 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(await newPushKeys()) })
    await r.body?.cancel(); row = await read()
    if (!row) throw new Error('Push-Schlüssel nicht gespeichert')
  }
  return pushKeys = row as { public_key: string; private_key: string }
}
/** null = angenommen, sonst Fehlertext. Abgemeldete Geräte werden entfernt. */
async function sendPush(d: Device, note: { title: string; body: string }, tag: string): Promise<string | null> {
  if (!pushHostOk(d.endpoint, env('PUSH_TEST_ORIGIN'))) return 'Unbekannter Push-Dienst.'
  try {
    const keys = await keysForPush(), contact = BASE.startsWith('https://') ? BASE : 'https://example.org'
    const r = await fetch(d.endpoint, { method: 'POST', headers: { Authorization: await pushAuthorization(d.endpoint, contact, keys), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' }, body: await encryptPush(JSON.stringify({ ...note, tag }), d.p256dh, d.auth), signal: AbortSignal.timeout(10_000) })
    await r.body?.cancel()
    if (r.ok) return null
    if (r.status === 404 || r.status === 410) { const x = await fetch(`${BASE}/rest/v1/push_subscriptions?id=eq.${d.id}`, { method: 'DELETE', headers: admin() }); await x.body?.cancel(); return 'Das Gerät hat Push abgeschaltet und wurde entfernt.' }
    return `Der Push-Dienst hat abgelehnt (${r.status}).`
  } catch (e) { console.error('Push:', (e as Error).message); return 'Der Push-Dienst ist nicht erreichbar.' }
}
async function testPush(uid: string) {
  const devices = await adminRows(`push_subscriptions?select=id,endpoint,p256dh,auth&user_id=eq.${uid}`) as Device[]
  if (!devices.length) return { ok: false, reason: 'Auf keinem Gerät ist Push eingeschaltet.' }
  const key = `pushtest:${uid}`, last = (await readCache([key])).get(key)
  if (last && Date.now() - last.at < 10_000) return { ok: false, reason: 'Bitte zehn Sekunden warten.' }
  await writeCache(key, {})
  const why = await Promise.all(devices.map(d => sendPush(d, { title: 'StockWatch: Testnachricht', body: 'Push-Nachrichten für deine Kursalarme funktionieren.' }, 'test')))
  return why.includes(null) ? { ok: true } : { ok: false, reason: why[0] }
}

async function checkAlerts() {
  const list: OpenAlert[] = await rpc('open_alerts')
  const symbols = [...new Set(list.filter(a => !a.triggered_at).map(a => a.symbol))]
  const { quotes } = symbols.length ? await handle({ action: 'quotes', symbols }) as { quotes: Record<string, { price: number; currency: string; asOf: string; stale: boolean }> } : { quotes: {} }
  let fired = 0, sent = 0, notes = 0, failed = 0, skipped = 0
  await pool(list, 4, async a => {
    try {
      let price = Number(a.triggered_price), at = a.quote_at ?? ''
      if (!a.triggered_at) {
        const q = quotes[a.symbol]
        // Veraltete Kurse und fremde Währungen lösen nie aus.
        const why = !q ? 'Kein Kurs verfügbar.' : q.stale ? 'Kursquelle nicht erreichbar, letzter Kurs ist veraltet.' : q.currency !== a.currency ? `Kurs kommt in ${q.currency}, die Grenze gilt in ${a.currency}.` : ''
        if (why || !q) { skipped++; return void await rpc('alert_check_failed', { p_id: a.id, p_reason: why }).catch(() => {}) }
        const hit = reached(a.kind, q.price, Number(a.price_limit))
        if (a.waiting) { if (!hit) await rpc('arm_alert', { p_id: a.id }); return }
        if (!hit || !(await rpc('trigger_alert', { p_id: a.id, p_price: q.price, p_quote_at: q.asOf }))) return
        fired++; price = q.price; at = q.asOf; a.push_state = null // der gelesene Wert gehört zur vorigen Auslösung
      }
      // Push genau einmal je Auslösung. Wiederholt wird danach nur noch die E-Mail.
      let pushed = a.push_state === 'sent'
      if (a.channel && a.channel !== 'mail' && a.devices?.length && !a.push_state) {
        const why = await Promise.all(a.devices.map(d => sendPush(d, alertPush(a, price), `alarm-${a.id}`))), good = why.filter(w => w === null).length
        pushed = good > 0; if (pushed) notes++
        await rpc('alert_push_result', { p_id: a.id, p_state: pushed ? 'sent' : 'failed', p_detail: pushed ? String(good) : why[0] ?? '' })
      }
      // Nur Push gewünscht: Kam sie auf keinem Gerät an, geht die E-Mail als Ersatz raus.
      if (a.channel === 'push' && pushed) return void await rpc('alert_mail_result', { p_id: a.id, p_state: 'skipped', p_error: '' })
      if (!a.email) return void await rpc('alert_mail_result', { p_id: a.id, p_state: 'no_address', p_error: '' })
      const problem = await sendMail(a.email, alertMail(a, price, at), `alarm-${a.id}-${at}`)
      if (problem) failed++; else sent++
      await rpc('alert_mail_result', { p_id: a.id, p_state: problem ? 'failed' : 'sent', p_error: problem ?? '' })
    } catch (e) { failed++; console.error(`Alarm ${a.id}:`, (e as Error).message) }
  })
  await rpc('alert_run_done', { p_result: `${list.length} geprüft, ${fired} ausgelöst, ${sent} E-Mails gesendet${notes ? `, ${notes} per Push` : ''}${failed ? `, ${failed} fehlgeschlagen` : ''}${skipped ? `, ${skipped} nicht prüfbar` : ''}` })
  return { checked: list.length, fired, sent, pushed: notes, failed }
}
async function testMail(uid: string) {
  const key = `mailtest:${uid}`, last = (await readCache([key])).get(key)
  if (last && Date.now() - last.at < 60_000) return { ok: false, reason: 'Bitte eine Minute warten, bevor du noch eine Testmail sendest.' }
  const to = (await adminRows(`user_settings?select=alert_email&user_id=eq.${uid}`))[0]?.alert_email
  if (!to) return { ok: false, reason: 'Es ist noch keine E-Mail-Adresse gespeichert.' }
  if ((await rpc('mail_allowed', { p_user: uid }).catch(() => true)) === false) return { ok: false, reason: 'Für dein Konto sind E-Mails nicht freigeschaltet.' }
  const now = new Date().toISOString()
  const problem = await sendMail(to, { subject: 'StockWatch: Testnachricht', text: 'Der E-Mail-Versand für deine Kursalarme funktioniert.' }, `test-${uid}-${now}`)
  if (!problem) await writeCache(key, {})
  return problem ? { ok: false, reason: problem } : { ok: true }
}

// ---------- Adminbereich ----------
/** Ohne verwechselbare Zeichen, zum Vorlesen in vier Gruppen */
const newPassword = () => { const set = 'abcdefghjkmnpqrstuvwxyz23456789', b = crypto.getRandomValues(new Uint8Array(16)); return [0, 4, 8, 12].map(i => [...b.slice(i, i + 4)].map(x => set[x % set.length]).join('')).join('-') }
/** Passwort setzen oder Konto löschen. Ob der Aufrufer das darf, entscheidet die Datenbank mit seinem eigenen Token (admin_claim), die auch protokolliert. */
async function adminAction(kind: 'passwort' | 'loeschen', user: unknown, auth: string): Promise<Response> {
  if (typeof user !== 'string' || !/^[0-9a-f-]{36}$/.test(user)) throw new RangeError('Ungültiges Konto')
  const c = await fetch(`${BASE}/rest/v1/rpc/admin_claim`, { method: 'POST', headers: { apikey: SECRET, Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_action: kind, p_user: user }) })
  if (!c.ok) return reply({ error: String((await c.json().catch(() => null))?.message ?? 'Nicht erlaubt') }, 403)
  await c.body?.cancel()
  const password = kind === 'passwort' ? newPassword() : null
  const r = await fetch(`${BASE}/auth/v1/admin/users/${user}`, { method: password ? 'PUT' : 'DELETE', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, ...(password ? { body: JSON.stringify({ password }) } : {}) })
  if (!r.ok) { console.error(`${kind}: HTTP ${r.status} ${await r.text()}`); return reply({ error: 'Supabase hat die Änderung abgelehnt. Einzelheiten stehen im Protokoll der Funktion market.' }, 502) }
  await r.body?.cancel()
  return reply(password ? { password } : { ok: true })
}

const levelOf = (auth: string): string => { try { return JSON.parse(atob(auth.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))).aal ?? '' } catch { return '' } }

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return reply({ error: 'Nur POST' }, 405)
  const auth = req.headers.get('Authorization') ?? ''
  try {
    const key = req.headers.get('x-alarm-key')
    if (key) {
      if ((await adminRows('alert_config?select=key'))[0]?.key !== key) return reply({ error: 'Falscher Schlüssel' }, 401)
      try { return reply(await checkAlerts()) }
      // Einzelheiten nur ins Protokoll der Funktion: Den Ausgang des Laufs sehen alle Konten.
      catch (e) { await rpc('alert_run_done', { p_result: 'Lauf fehlgeschlagen. Einzelheiten stehen in Supabase im Protokoll der Funktion market.' }).catch(() => {}); throw e }
    }
    const user = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: SECRET, Authorization: auth } })
    if (!user.ok) { await user.body?.cancel(); return reply({ error: 'Nicht angemeldet' }, 401) }
    const who = await user.json(), uid = who.id, raw = await req.text()
    if (raw.length > 100_000) return reply({ error: 'Anfrage zu groß' }, 413)
    const body = JSON.parse(raw)
    // Ist ein Code eingerichtet, gilt eine Anmeldung nur mit Passwort auch hier nicht. Das Token hat der Anmeldedienst eben geprüft.
    if (who.factors?.some((f: { status: string }) => f.status === 'verified') && levelOf(auth) !== 'aal2') return reply({ error: 'Code fehlt' }, 403)
    if (body?.action === 'admin-password' || body?.action === 'admin-delete') return await adminAction(body.action === 'admin-password' ? 'passwort' : 'loeschen', body.user, auth)
    if (!(await allowed(uid, body))) return reply({ error: 'Zu viele Abfragen' }, 429)
    return reply(body?.action === 'test-alert-mail' ? await testMail(uid) : body?.action === 'test-push' ? await testPush(uid) : body?.action === 'push-key' ? { key: (await keysForPush()).public_key } : await handle(body))
  } catch (e) {
    if (e instanceof RangeError || e instanceof SyntaxError) return reply({ error: e.message }, 400)
    console.error(e)
    return reply({ error: 'Datenquelle nicht erreichbar' }, 502)
  }
})
