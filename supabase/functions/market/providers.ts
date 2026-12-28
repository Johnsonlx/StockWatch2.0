/** Anbieterformate -> einheitliche Kursdaten. Reine Funktionen ohne Netzwerk, dadurch automatisiert testbar. */
export type Series = [string, number][]
export interface ChartData {
  symbol: string; name: string; exchange: string; currency: string
  price: number; previousClose: number | null; asOf: string
  closes: Series; splits: Series; dividends: Series; source: string
}
/** Kurse in Untereinheiten (Pence, Agorot, Cent) werden immer in die Hauptwährung umgerechnet. */
const MINOR: Record<string, [string, number]> = { GBp: ['GBP', 100], GBX: ['GBP', 100], ILA: ['ILS', 100], ZAc: ['ZAR', 100] }
export const SYMBOL = /^[A-Z0-9.^=-]{1,24}$/

const round = (n: number) => Number(n.toPrecision(12))
const isPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

export function parseYahooChart(json: any, wanted: string): ChartData {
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
export interface Intraday { symbol: string; currency: string; previous: number | null; points: Series }
export function parseYahooIntraday(json: any, wanted: string): Intraday {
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
export function parseFinnhubQuote(json: any, symbol: string): ChartData {
  // Finnhub meldet unbekannte Symbole als c = 0 mit HTTP 200
  if (!isPrice(json?.c) || !json.t) throw new Error(`Finnhub: kein Kurs für ${symbol}`)
  return { symbol, name: symbol, exchange: 'US', currency: 'USD', price: json.c, previousClose: isPrice(json.pc) ? json.pc : null, asOf: new Date(json.t * 1000).toISOString(), closes: [], splits: [], dividends: [], source: 'Finnhub' }
}
export function parseSearch(json: any): { symbol: string; name: string; exchange: string; type: string }[] {
  const kinds = new Set(['EQUITY', 'ETF', 'MUTUALFUND', 'CRYPTOCURRENCY'])
  return (Array.isArray(json?.quotes) ? json.quotes : [])
    .filter((q: any) => typeof q.symbol === 'string' && SYMBOL.test(q.symbol.toUpperCase()) && kinds.has(q.quoteType))
    .slice(0, 8).map((q: any) => ({ symbol: q.symbol.toUpperCase(), name: q.longname ?? q.shortname ?? q.symbol, exchange: q.exchDisp ?? q.exchange ?? '', type: q.typeDisp ?? q.quoteType }))
}
/** Vorschlag für die Einordnung. Nur das genau gleiche Symbol zählt, ähnliche Treffer sind andere Firmen oder Börsen. */
export function parseProfile(json: any, wanted: string): { type: string | null; sector: string | null } {
  const q = (Array.isArray(json?.quotes) ? json.quotes : []).find((x: any) => String(x?.symbol).toUpperCase() === wanted)
  return { type: typeof q?.quoteType === 'string' ? q.quoteType : null, sector: typeof q?.sector === 'string' && q.sector ? q.sector : null }
}
/** Termine für Quartalszahlen des genau gleichen Symbols, der nächste zuerst */
export function parseEarnings(json: any, wanted: string): { date: string; hour: string | null }[] {
  return (Array.isArray(json?.earningsCalendar) ? json.earningsCalendar : [])
    .filter((x: any) => x?.symbol === wanted && /^\d{4}-\d{2}-\d{2}$/.test(x?.date)).map((x: any) => ({ date: x.date, hour: ['bmo', 'amc', 'dmh'].includes(x.hour) ? x.hour : null }))
    .sort((a: { date: string }, b: { date: string }) => (a.date < b.date ? -1 : 1))
}
export const parseCountry = (json: any): string | null => (typeof json?.country === 'string' && /^[A-Z]{2}$/.test(json.country) ? json.country : null)
export function parseFx(json: any, currency: string): Series {
  if (json?.base !== 'EUR' || typeof json.rates !== 'object') throw new Error('Frankfurter: unerwartete Antwort')
  const s = Object.entries(json.rates as Record<string, Record<string, number>>)
    .map(([d, r]): [string, number] => [d, r[currency]!]).filter(r => isPrice(r[1])).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  if (!s.length) throw new Error(`Frankfurter: keine Kurse für ${currency}`)
  return s
}

// ---------- Kursalarme ----------
export interface OpenAlert {
  id: string; kind: 'buy' | 'sell' | 'below' | 'above'; waiting: boolean; triggered_at: string | null; triggered_price: number | null; quote_at: string | null
  mail_state: string | null; symbol: string; name: string; currency: string; email: string | null; price_limit: number | null
}
export const reached = (kind: OpenAlert['kind'], price: number, limit: number) => (kind === 'buy' || kind === 'below' ? price <= limit : price >= limit)
export function alertMail(a: OpenAlert, price: number, quoteAt: string): { subject: string; text: string } {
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
