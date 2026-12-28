/**
 * CSV-Import von Banken und Brokern. Reine Funktionen: Datei lesen, Spalten erkennen, Zeilen deuten, prüfen.
 * Grundsatz: Was nicht eindeutig ist, wird gemeldet und nie geraten. Geschrieben wird hier nichts.
 */
import { buildLedger, dec, OversoldError } from './ledger'
import type { ImportTransaction } from './transfer'
import type { FxTable, Kind, SecurityDraft, Transaction } from './types'
import { fxAt } from './valuation'

// ---------- Datei ----------
export function decode(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf)
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { return new TextDecoder('windows-1252').decode(buf) }
}
export function splitCsv(text: string, sep: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = '' }
    else if (c === sep) { row.push(cell.trim()); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row) }
  return rows
}
export interface Table { headers: string[]; rows: { line: number; cells: string[] }[]; separator: string }
export function readTable(text: string): Table {
  const clean = text.replace(/^\uFEFF/, '')
  let best: { sep: string; score: number; all: string[][]; head: number } | null = null
  for (const sep of [';', ',', '\t', '|']) {
    const all = splitCsv(clean, sep)
    let head = 0, score = 0
    all.slice(0, 40).forEach((r, i) => { const s = Object.values(suggest(r)).length * 10 + Math.min(r.filter(Boolean).length, 9); if (r.filter(Boolean).length > 1 && s > score) { score = s; head = i } })
    if (!best || score > best.score) best = { sep, score, all, head }
  }
  if (!best || best.score === 0) throw new Error('In der Datei wurden keine Spalten erkannt. Erwartet wird eine CSV-Datei mit Kopfzeile.')
  const headers = best.all[best.head]!
  const rows = best.all.map((cells, i) => ({ line: i + 1, cells })).slice(best.head + 1).filter(r => r.cells.some(Boolean))
  if (!rows.length) throw new Error('Die Datei enthält unter der Kopfzeile keine Daten.')
  if (rows.length > 10_000) throw new Error('Die Datei hat mehr als 10.000 Zeilen. Bitte in kleinere Zeiträume aufteilen.')
  return { headers, rows, separator: best.sep }
}

// ---------- Spalten ----------
export const FIELDS = {
  date: 'Datum', time: 'Uhrzeit', kind: 'Art der Buchung', status: 'Status', isin: 'ISIN', symbol: 'Börsensymbol', wkn: 'WKN', name: 'Name der Aktie', quantity: 'Stück', price: 'Kurs je Stück',
  amount: 'Betrag', ratio: 'Split-Verhältnis', currency: 'Währung', fx: 'Umrechnungskurs', fee: 'Gebühren', tax: 'Steuern', ref: 'Auftragsnummer', note: 'Notiz',
} as const
export type FieldKey = keyof typeof FIELDS
export type Mapping = Partial<Record<FieldKey, number>>
const ALIASES: Record<FieldKey, RegExp[]> = {
  date: [/^(datum|date|buchungstag|buchungsdatum|handelstag|handelsdatum|ausführungsdatum|ausführungstag|trade ?date|zahltag|zahlungsdatum|schlusstag|geschäftstag)$/, /^(datetime|zeitpunkt|valuta|valutadatum|time|date\/time|datum\/uhrzeit)$/, /datum|date/],
  time: [/^(uhrzeit|zeit|time|ausführungszeit)$/],
  kind: [/^(art|typ|type|transaktionstyp|transaktionsart|umsatzart|geschäftsart|vorgang|buchungsart|action|orderart|kauf\/verkauf|buy\/sell|aktion|transaktion|side)$/],
  status: [/^(status|orderstatus)$/],
  isin: [/^isin$/, /isin/, /^identifier$/], symbol: [/^(symbol|ticker|ticker[- ]?symbol|börsensymbol|kürzel)$/], wkn: [/^wkn$/, /wkn/],
  name: [/^(name|wertpapiername|wertpapier|bezeichnung|produkt|product|wertpapierbezeichnung|instrument|security|security name|titel|description|beschreibung)$/, /bezeichnung|wertpapier/],
  quantity: [/^(stück|stücke|stk\.?|anzahl|menge|stück \/ nom\.?|stück\/nominale|nominale|shares|quantity|no\. of shares|qty|ausgeführt|stück\/nom\.?)$/, /^(stück|anzahl|shares)/],
  price: [/^(kurs|ausführungskurs|preis|price|kurs je stück|kurs pro aktie|price \/ share|stückpreis|quote|t\. ?price|preis je stück)$/, /^(kurs|ausführungskurs|preis)\b/],
  amount: [/^(betrag|bruttobetrag|kurswert|amount|gross amount|total|gesamt|gesamtbetrag|wert|umsatz|gegenwert|proceeds|value|ausmachender betrag)$/, /^(betrag|umsatz|kurswert|total|bruttobetrag|nettobetrag|gegenwert)\b/],
  ratio: [/^(split|verhältnis|ratio)$/],
  currency: [/^(währung|currency|handelswährung|whg\.?|wkz|währung \(kurs\)|currency \(price \/ share\)|buchungswährung)$/],
  fx: [/^(kurs 1 eur|umrechnungskurs|devisenkurs|wechselkurs|fx[_ ]?rate|exchange rate|fxrate)$/],
  fee: [/^(gebühr|gebühren|gebühr eur|gebühren eur|fee|fees|provision|spesen|entgelt|entgelte|kosten|transaktionsgebühren|transaktionskosten|commission|comm\/fee)$/, /gebühr|provision|entgelt/],
  tax: [/^(steuer|steuern|steuer eur|tax|taxes|withholding tax|kapitalertragsteuer|kapitalertragssteuer)$/, /^steuer/],
  ref: [/^(auftragsnummer|ordernummer|order-?id|transaction_id|transaktionsnummer|referenz|reference|id|order-?nr\.?)$/],
  note: [/^(notiz|note|notes|kommentar|bemerkung)$/],
}
const norm = (s: string) => s.replace(/^\uFEFF/, '').toLowerCase().replace(/\s+/g, ' ').trim()
/** Erst exakte Namen über alle Felder, dann ungefähre. Jede Spalte wird nur einmal vergeben. */
export function suggest(headers: string[]): Mapping {
  const h = headers.map(norm), used = new Set<number>(), out: Mapping = {}
  for (const level of [0, 1, 2]) for (const f of Object.keys(FIELDS) as FieldKey[]) {
    const re = ALIASES[f][level]
    if (out[f] != null || !re) continue
    const i = h.findIndex((x, k) => x !== '' && !used.has(k) && re.test(x))
    if (i >= 0) { out[f] = i; used.add(i) }
  }
  return out
}
export interface Options { numbers: 'de' | 'en'; dates: 'dmy' | 'mdy'; currency: string; dividends: 'gross' | 'net'; /** Währung von Gebühren und Steuern in der Datei */ fees: 'eur' | 'row' }
interface Profile { name: string; needs: string[]; map: Partial<Record<FieldKey, string>>; options?: Partial<Options>; next?: Partial<Record<FieldKey, string>> }
/** Bekannte Exportformate. `needs` muss vollständig in der Kopfzeile stehen. */
const PROFILES: Profile[] = [
  { name: 'StockWatch', needs: ['datum', 'art', 'symbol', 'kurs 1 eur', 'wert eur'], map: { date: 'datum', kind: 'art', symbol: 'symbol', name: 'name', quantity: 'stück', price: 'kurs', amount: 'betrag', ratio: 'split', currency: 'währung', fx: 'kurs 1 eur', fee: 'gebühr eur', tax: 'steuer eur', note: 'notiz' }, options: { fees: 'eur' } },
  { name: 'Trade Republic', needs: ['datetime', 'account_type', 'category', 'type', 'shares', 'transaction_id'], map: { date: 'date', kind: 'type', isin: 'symbol', name: 'name', quantity: 'shares', price: 'price', amount: 'amount', fee: 'fee', tax: 'tax', currency: 'currency', ref: 'transaction_id' }, options: { numbers: 'en', dividends: 'gross' } },
  { name: 'Scalable Capital', needs: ['date', 'status', 'reference', 'assettype', 'type', 'isin', 'shares'], map: { date: 'date', time: 'time', status: 'status', ref: 'reference', name: 'description', kind: 'type', isin: 'isin', quantity: 'shares', price: 'price', amount: 'amount', fee: 'fee', tax: 'tax', currency: 'currency' }, options: { numbers: 'de' } },
  { name: 'Trading 212', needs: ['action', 'time', 'isin', 'no. of shares', 'price / share'], map: { date: 'time', kind: 'action', isin: 'isin', name: 'name', quantity: 'no. of shares', price: 'price / share', currency: 'currency (price / share)', fx: 'exchange rate', ref: 'id' }, options: { numbers: 'en' } },
  { name: 'DEGIRO', needs: ['datum', 'produkt', 'isin', 'anzahl', 'kurs', 'order-id'], map: { date: 'datum', time: 'uhrzeit', name: 'produkt', isin: 'isin', quantity: 'anzahl', price: 'kurs', fx: 'wechselkurs', ref: 'order-id' }, next: { currency: 'kurs' }, options: { fees: 'eur' } },
  { name: 'Portfolio Performance', needs: ['datum', 'typ', 'stück', 'isin', 'wertpapiername'], map: { date: 'datum', kind: 'typ', isin: 'isin', wkn: 'wkn', symbol: 'ticker-symbol', name: 'wertpapiername', quantity: 'stück', amount: 'bruttobetrag', currency: 'buchungswährung', fee: 'gebühren', tax: 'steuern', note: 'notiz' } },
]
export function detect(t: Table): { profile: string | null; mapping: Mapping; options: Options; hints: string[] } {
  const h = t.headers.map(norm), p = PROFILES.find(x => x.needs.every(n => h.includes(n)))
  let mapping = suggest(t.headers)
  if (p) {
    mapping = {}
    for (const [f, n] of Object.entries(p.map) as [FieldKey, string][]) { const i = h.indexOf(n); if (i >= 0) mapping[f] = i }
    for (const [f, n] of Object.entries(p.next ?? {}) as [FieldKey, string][]) { const i = h.indexOf(n); if (i >= 0) mapping[f] = i + 1 }
  }
  // Gebühren- und Steuerspalten heißen je nach Exportversion anders
  if (p) { const s = suggest(t.headers), taken = new Set(Object.values(mapping)); for (const f of ['fee', 'tax'] as const) if (mapping[f] == null && s[f] != null && !taken.has(s[f])) mapping[f] = s[f] }
  const inEur = [mapping.fee, mapping.tax].some(i => i != null && /\beur\b/.test(h[i] ?? ''))
  const col = (f: FieldKey) => (mapping[f] == null ? [] : t.rows.map(r => r.cells[mapping[f]!] ?? '').filter(Boolean))
  const n = numberStyle([...col('quantity'), ...col('price'), ...col('amount'), ...col('fee'), ...col('tax')], t.separator), d = dateOrder(col('date'))
  const hints: string[] = []
  if (!p?.options?.numbers && n.unsure) hints.push(`Bitte das Zahlenformat prüfen: Werte wie „${n.sample}“ sind nicht eindeutig.`)
  if (d.unsure) hints.push(`Bitte das Datumsformat prüfen: „${d.sample}“ kann Tag/Monat oder Monat/Tag heißen.`)
  return { profile: p?.name ?? null, mapping, hints, options: { numbers: n.style, dates: d.order, currency: 'EUR', dividends: 'gross', fees: inEur ? 'eur' : 'row', ...p?.options } }
}

// ---------- Zahlen und Daten ----------
const bare = (s: string) => s.replace(/[\s\u00a0'’€$£]/g, '').replace(/^[+-]|[+-]$/g, '').replace(/[A-Za-z]{3}$/, '')
export function numberStyle(values: string[], sep: string): { style: 'de' | 'en'; unsure: boolean; sample: string } {
  let de = 0, en = 0, sample = ''
  for (const raw of values) {
    const v = bare(raw)
    if (/^\d{1,3}([.,]\d{3})+$/.test(v) && !/^0/.test(v)) { sample ||= raw; continue } // 1.234 oder 1,234: allein nicht deutbar
    if (/,\d+$/.test(v)) de++
    else if (/\.\d+$/.test(v)) en++
  }
  if (de || en) return { style: de >= en ? 'de' : 'en', unsure: de > 0 && en > 0, sample }
  return { style: sep === ',' ? 'en' : 'de', unsure: !!sample, sample }
}
/** Dezimaltext mit Vorzeichen, leer = null, unlesbar = Fehler. */
export function readNumber(raw: string | undefined, style: 'de' | 'en'): string | null {
  const t = (raw ?? '').trim()
  if (!t || /^[-–—]$/.test(t)) return null
  const negative = /^\(.*\)$/.test(t) || /^[-−]/.test(t) || /[-−]$/.test(t)
  const v = bare(t.replace(/^\(|\)$/g, '').replace(/−/g, '-'))
  const [th, dp] = style === 'de' ? ['\\.', ','] : [',', '\\.']
  if (!new RegExp(`^(\\d{1,3}(${th}\\d{3})+|\\d+)?(${dp}\\d+)?$`).test(v) || !/\d/.test(v)) throw new Error(`„${t}“ ist im gewählten Zahlenformat keine gültige Zahl.`)
  const n = dec(style === 'de' ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '')).toFixed()
  return negative && n !== '0' ? '-' + n : n
}
export function dateOrder(values: string[]): { order: 'dmy' | 'mdy'; unsure: boolean; sample: string } {
  let sample = '', slash = false
  for (const v of values) {
    const m = /^(\d{1,2})([./-])(\d{1,2})[./-]\d{2,4}/.exec(v)
    if (!m) continue
    if (m[2] === '.') return { order: 'dmy', unsure: false, sample: v }
    if (Number(m[1]) > 12) return { order: 'dmy', unsure: false, sample: v }
    if (Number(m[3]) > 12) return { order: 'mdy', unsure: false, sample: v }
    slash = true; sample ||= v
  }
  return { order: 'dmy', unsure: slash, sample }
}
export function readDate(raw: string, order: 'dmy' | 'mdy'): { date: string; time: string | null } | null {
  const t = raw.trim(), clock = /[T ,]+(\d{1,2}):(\d{2})(?::\d{2})?/.exec(t), time = clock ? `${clock[1]!.padStart(2, '0')}:${clock[2]}` : null
  if (/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:?\d\d)$/.test(t)) {
    const d = new Date(t); if (Number.isNaN(d.getTime())) return null
    const p = (n: number) => String(n).padStart(2, '0')
    return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` }
  }
  let y: string, m: string, d: string
  let r = /^(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})(?!\d)/.exec(t)
  if (r) [, y, m, d] = r as unknown as [string, string, string, string]
  else {
    r = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)/.exec(t)
    if (!r) return null
    y = r[3]!.length === 2 ? `20${r[3]}` : r[3]!
    ;[d, m] = order === 'dmy' || t.includes('.') ? [r[1]!, r[2]!] : [r[2]!, r[1]!]
  }
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`, x = new Date(iso + 'T00:00:00Z')
  return Number.isNaN(x.getTime()) || x.toISOString().slice(0, 10) !== iso ? null : { date: iso, time }
}

// ---------- Zeilen ----------
export interface Row {
  line: number
  kind: Kind | null
  date: string; time: string | null
  /** gemeinsamer Schlüssel aller Zeilen desselben Papiers */
  security: string
  symbol: string; isin: string; wkn: string; name: string
  quantity: string; price: string; amount: string; ratio: string
  currency: string; fx: string; fee: string; tax: string
  note: string
  /** aus der unveränderten Zeile gebildet: Korrekturen in der Vorschau ändern sie nicht */
  ref: string
  repeated: boolean
  /** keine Wertpapierbuchung oder nicht ausgeführt */
  ignored: string | null
  problems: string[]
  hints: string[]
  /** Umzug oder Kapitalmaßnahme mit Vorzeichen der Stückzahl; settle() deutet sie im Zusammenhang */
  event?: { type: 'move' | 'action'; shares: string; price: string } | undefined
  /** Zahlung mit Minus: Stornierung einer früheren */
  reversal?: boolean
  /** später vom Broker storniert */
  cancelled?: boolean
  /** Auftragsnummer der Datei */
  order: string
}
const MINOR: Record<string, string> = { GBX: 'GBP', GBp: 'GBP', ILA: 'ILS', ZAc: 'ZAR' }
type Reading = { kind: Kind } | { ignored: string } | { problem: string }
export function readKind(text: string): Reading {
  const t = text.toLowerCase()
  if (/^depotübertrag$/i.test(text.trim())) return { ignored: 'Depotübertrag: bitte unter „Depots“ selbst erfassen' }
  if (/dividend|ausschütt|distribution|ertragsgutschrift|erträgnis/.test(t)) return { kind: 'dividend' }
  if (/split/.test(t)) return { kind: 'split' }
  if (/einlieferung|auslieferung|übertrag|transfer|einbuchung|ausbuchung|spin|fusion|merger|umtausch|bezugsrecht|kapitalma/.test(t)) return { problem: `„${text}“ ist kein normaler Kauf oder Verkauf. Bitte die Art selbst festlegen oder die Zeile auslassen.` }
  if (/verkauf|sell|\bsale\b/.test(t)) return { kind: 'sell' }
  if (/kauf|\bbuy\b|buy|purchase|sparplan|savings|saveback|round.?up/.test(t)) return { kind: 'buy' }
  if (/einzahl|auszahl|deposit|withdraw|zins|interest|gebühr|\bfee|steuer|\btax|card|karte|überweis|payment|entnahme|einlage|cash|bonus|gutschrift|lastschrift/.test(t)) return { ignored: `Keine Wertpapierbuchung („${text}“)` }
  return { problem: `Art „${text}“ nicht erkannt.` }
}
/** Kurzer, stabiler Fingerabdruck (cyrb53, zweifach). */
export function fingerprint(s: string): string {
  const one = (seed: number) => {
    let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
  }
  return one(1) + '-' + one(2)
}
export function readRows(t: Table, m: Mapping, o: Options): Row[] {
  const seen = new Map<string, number>()
  return settle(t.rows.map(({ line, cells }) => {
    const cell = (f: FieldKey) => (m[f] == null ? '' : (cells[m[f]!] ?? '').trim())
    const problems: string[] = [], hints: string[] = []
    const number = (f: FieldKey) => { try { return readNumber(cell(f), o.numbers) } catch (e) { problems.push(`${FIELDS[f]}: ${(e as Error).message}`); return null } }
    const abs = (v: string | null) => (v == null ? '' : v.replace('-', ''))
    const q = number('quantity'), p = number('price'), a = number('amount'), fee = number('fee'), tax = number('tax'), fx = number('fx'), ratio = number('ratio')
    const status = cell('status')
    let kind: Kind | null = null, ignored: string | null = null
    if (/cancel|storn|reject|abgelehnt|expired|verfallen|pending|offen|gelöscht/i.test(status)) ignored = `Nicht ausgeführt (${status})`
    else if (cell('kind')) { const r = readKind(cell('kind')); if ('kind' in r) kind = r.kind; else if ('ignored' in r) ignored = r.ignored; else problems.push(r.problem) }
    else if (m.kind == null && q && q !== '0') { kind = q.startsWith('-') ? 'sell' : 'buy' }
    else problems.push('Die Art der Buchung fehlt.')
    const when = readDate(cell('date'), o.dates)
    if (!when) problems.push(cell('date') ? `Datum „${cell('date')}“ nicht lesbar.` : 'Das Datum fehlt.')
    const time = /^(\d{1,2}):(\d{2})/.exec(cell('time')), isin = /\b[A-Z]{2}[A-Z0-9]{9}\d\b/.exec(cell('isin').toUpperCase())?.[0] ?? '', wkn = cell('wkn').toUpperCase()
    let currency = cell('currency') || o.currency, quantity = abs(q), price = abs(p), amount = abs(a)
    if (MINOR[currency]) { currency = MINOR[currency]!; for (const f of ['p', 'a'] as const) { if (f === 'p' && price) price = dec(price).div(100).toFixed(); if (f === 'a' && amount) amount = dec(amount).div(100).toFixed() } }
    currency = currency.toUpperCase()
    if (!/^[A-Z]{3}$/.test(currency)) problems.push(`Währung „${currency}“ nicht erkannt.`)
    const trade = kind === 'buy' || kind === 'sell', zero = (v: string) => !v || dec(v).isZero()
    if (trade) {
      if (zero(quantity) && !zero(price) && !zero(amount)) { quantity = dec(amount).div(price).toDecimalPlaces(8).toFixed(); hints.push('Stückzahl aus Betrag und Kurs berechnet.') }
      if (zero(price) && !zero(quantity) && !zero(amount)) { price = dec(amount).div(quantity).toDecimalPlaces(8).toFixed(); hints.push('Kurs aus Betrag und Stückzahl berechnet.') }
      if (currency === 'EUR' && !zero(quantity) && !zero(price) && !zero(amount)) {
        const calc = dec(quantity).mul(price), gap = calc.sub(amount).abs()
        if (gap.gt(dec(abs(fee) || 0).add(abs(tax) || 0).add(calc.mul(0.005)).add(0.05))) hints.push('Stück mal Kurs passt nicht zum Betrag in der Datei. Bitte prüfen.')
      }
    }
    if (kind === 'dividend') {
      if (a?.startsWith('-')) problems.push('Negativer Dividendenbetrag, vermutlich eine Stornierung. Bitte die ursprüngliche Zahlung prüfen und diese Zeile auslassen.')
      if (zero(amount) && !zero(quantity) && !zero(price)) amount = dec(quantity).mul(price).toFixed()
      else if (o.dividends === 'net' && !zero(amount)) amount = dec(amount).add(abs(tax) || 0).add(abs(fee) || 0).toFixed()
    }
    const symbol = cell('symbol').toUpperCase(), name = cell('name')
    if (!ignored && !kind && !isin && !symbol && !wkn && !q) ignored = `Keine Wertpapierbuchung${cell('kind') ? ` („${cell('kind')}“)` : ''}`
    const key = [when?.date ?? cell('date'), cell('kind'), isin || symbol || wkn || name, q, p, a, cell('ref')].join('|'), n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    if (!ignored && !isin && !symbol && !wkn && !name) problems.push('Kein Wertpapier angegeben.')
    return {
      line, kind, date: when?.date ?? '', time: time ? `${time[1]!.padStart(2, '0')}:${time[2]}` : when?.time ?? null, security: isin || symbol || wkn || name, symbol, isin, wkn, name,
      quantity, price, amount, ratio: abs(ratio), currency, fx: zero(abs(fx)) ? '' : abs(fx), fee: abs(fee) || '0', tax: abs(tax) || '0', note: cell('note'),
      ref: `csv:${fingerprint(`${key}#${n}`)}`, repeated: n > 1, ignored, problems: ignored ? [] : problems, hints: ignored ? [] : hints, order: cell('ref'),
      event: ignored || !q || q === '0' ? undefined : /^security transfer$/i.test(cell('kind')) ? { type: 'move', shares: q, price: abs(p) } : /^(corporate action|kapitalma(ß|ss)nahme)$/i.test(cell('kind')) ? { type: 'action', shares: q, price: abs(p) } : undefined,
      reversal: kind === 'dividend' && !!a?.startsWith('-'),
    }
  }))
}

// ---------- Umzug, Kapitalmaßnahmen, Stornos ----------
/** glattes Verhältnis im Bereich, das runden kann: 9.862 bis 10.400 ergibt 10.000. Sonst null. */
function roundest(lo: number, hi: number): number | null {
  if (!(lo > 0) || hi / lo > 1.1) return null
  for (let step = 10 ** Math.floor(Math.log10(hi)); step >= 1; step /= 10) for (const s of [step, step / 2]) { const n = Math.ceil(lo / s - 1e-9) * s; if (Number.isInteger(n) && n > 1 && n <= hi + 1e-9) return n }
  return null
}
const digits = (s: string) => (s.split('.')[1] ?? '').length
const word = (s: string) => /[a-zäöüß0-9]{3,}/i.exec(s)?.[0].toLowerCase() ?? ''
const show = (s: string | number) => String(s).replace('-', '').replace('.', ',')
/** Zeilen, die nur zusammen einen Sinn ergeben. Was nicht eindeutig ist, bleibt zur Prüfung stehen. */
function settle(rows: Row[]): Row[] {
  const skip = (r: Row, why: string) => { r.ignored = why; r.problems = []; r.hints = [] }
  const group = (list: Row[], by: (r: Row) => string) => { const m = new Map<string, Row[]>(); for (const r of list) m.set(by(r), [...(m.get(by(r)) ?? []), r]); return [...m.values()] }
  const sum = (l: Row[]) => l.reduce((s, r) => s.add(r.event!.shares), dec(0))
  for (const l of group(rows.filter(r => r.event?.type === 'move'), r => r.security)) if (sum(l).isZero()) l.forEach(r => skip(r, 'Umzug zu einer anderen Verwahrstelle, der Bestand bleibt gleich'))

  // Stornierte Zahlungen: erst über die Auftragsnummer, sonst die letzte mit demselben Betrag
  for (const r of rows.filter(x => x.reversal && !x.ignored)) {
    const same = rows.filter(x => x.kind === 'dividend' && !x.ignored && !x.reversal && x.security === r.security && x.currency === r.currency && x.date <= r.date && dec(x.amount || 0).sub(r.amount || 0).abs().lte(0.005))
    const hit = same.find(x => x.order && r.order.endsWith(x.order)) ?? same.sort((a, b) => (a.date < b.date ? 1 : -1))[0]
    if (!hit) continue
    hit.cancelled = true; skip(hit, `Vom Broker am ${r.date.split('-').reverse().join('.')} storniert`); skip(r, `Stornierung der Zahlung vom ${hit.date.split('-').reverse().join('.')}`)
  }

  let open = rows.filter(r => r.event?.type === 'action')
  // Buchung und Gegenbuchung heben sich auf; Paare vom selben Tag zuerst
  for (const near of [true, false]) for (const r of open.filter(x => x.event!.shares.startsWith('-'))) {
    const twin = open.find(x => !x.ignored && !r.ignored && x.security === r.security && x.event!.shares === r.event!.shares.slice(1) && (!near || x.date === r.date))
    if (twin) for (const x of [r, twin]) skip(x, 'Kapitalmaßnahme mit Gegenbuchung, der Bestand bleibt gleich')
  }
  open = open.filter(r => !r.ignored).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const asSplit = (r: Row, ratio: string, hint: string) => Object.assign(r, { kind: 'split', ratio, quantity: '', price: '', amount: '', fee: '0', tax: '0', problems: [], hints: [hint] })
  const ratioOf = new Map<Row, string>()
  const held = (security: string, date: string) => {
    let q = dec(0)
    const list = rows.filter(r => !r.ignored && r.security === security && r.date && r.date <= date && (r.kind === 'buy' || r.kind === 'sell' || ratioOf.has(r))).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    for (const r of list) { const s = ratioOf.get(r); if (s) q = q.mul(s); else if (r.date < date) q = r.kind === 'buy' ? q.add(r.quantity || 0) : q.sub(r.quantity || 0) }
    return q
  }
  for (const day of group(open, r => r.date)) {
    const out = day.filter(r => r.event!.shares.startsWith('-')), into = day.filter(r => !r.event!.shares.startsWith('-'))
    const swap = out.length === 1 && into.length === 1 && out[0]!.security !== into[0]!.security ? [out[0]!, into[0]!] as const : null
    if (swap) {
      const [from, to] = swap, a = Number(from.event!.shares.slice(1)), b = Number(to.event!.shares), unit = 10 ** -digits(to.event!.shares), text = `${show(from.event!.shares)} Stück ${from.name || from.security} wurden ${show(to.event!.shares)} Stück ${to.name || to.security}`
      if (word(from.name) && word(from.name) === word(to.name)) {
        const merge = b < a, n = merge ? (Number.isInteger(a / b) ? a / b : roundest(a / (b + unit), a / Math.max(b - unit / 2, unit / 2))) : Number.isInteger(b / a) ? b / a : roundest((b - unit / 2) / a, (b + unit) / a)
        if (n) {
          const ratio = merge ? dec(1).div(n).toDecimalPlaces(10).toFixed() : String(n)
          asSplit(from, ratio, `Aus der Datei abgeleitet: ${text}. Das entspricht ${merge ? `${n.toLocaleString('de-DE')} zu 1` : `1 zu ${n.toLocaleString('de-DE')}`}. Bitte prüfen.`); ratioOf.set(from, ratio); skip(to, 'Im Aktiensplit der alten Aktie enthalten'); continue
        }
      }
      for (const r of swap) r.problems = [`Umtausch: ${text}. Das lässt sich nicht eindeutig buchen. Zeile auslassen oder die Art selbst festlegen.`]
      continue
    }
    for (const l of group(into, r => r.security)) {
      const had = held(l[0]!.security, l[0]!.date), plus = sum(l)
      const factor = had.gt(0) ? had.add(plus).div(had) : dec(0), simple = [1, 2, 3, 4, 5, 10].some(k => factor.mul(k).sub(factor.mul(k).round()).abs().lt(1e-6))
      if (!had.gt(0) || !simple || out.some(r => r.security === l[0]!.security) || l.some(r => Number(r.event!.price || 0) !== 0)) { for (const r of l) r.problems = [`Kapitalmaßnahme: ${show(r.event!.shares)} Stück zugebucht. Das lässt sich nicht eindeutig buchen. Bitte beim Broker nachsehen.`]; continue }
      const ratio = factor.toDecimalPlaces(10).toFixed(); asSplit(l[0]!, ratio, `Aus der Datei abgeleitet: ${show(had.toFixed())} Stück vorher, ${show(plus.toFixed())} kostenlos dazu, also 1 zu ${show(ratio)}. Bitte prüfen.`); ratioOf.set(l[0]!, ratio)
      l.slice(1).forEach(r => skip(r, 'Im Aktiensplit vom selben Tag enthalten'))
    }
    for (const r of out) if (!r.problems[0]?.startsWith('Umtausch')) r.problems = [`Kapitalmaßnahme: ${show(r.event!.shares)} Stück ausgebucht. Das lässt sich nicht eindeutig buchen. Bitte beim Broker nachsehen.`]
  }
  return rows
}
/** ISINs, die die Suche der Kursquelle nicht kennt (geprüft am 28.12.2026) */
export const KNOWN: Record<string, string> = { US02079K3059: 'ABEA.DE' }

// ---------- Prüfung gegen Bestand und Kursquelle ----------
export type State = 'ready' | 'problem' | 'duplicate' | 'imported' | 'ignored'
export interface Checked { row: Row; state: State; messages: string[]; tx: ImportTransaction | null }
const DAY = 86_400_000
const close = (a: string | null, b: string | null, tol: number) => { const x = dec(a), y = dec(b); return x.sub(y).abs().lte(y.abs().mul(tol)) }

/** Umrechnungskurs in EZB-Schreibweise. Manche Dateien nennen den Kehrwert; der EZB-Kurs entscheidet, was gemeint ist. */
export function rateFor(row: Pick<Row, 'currency' | 'fx' | 'date'>, fx: FxTable): { rate: string | null; hint?: string } {
  if (row.currency === 'EUR') return { rate: '1' }
  const ecb = fxAt(fx, row.currency, row.date)
  if (!row.fx) return { rate: ecb ? String(ecb) : null }
  if (!ecb) return { rate: row.fx }
  const own = Number(row.fx), off = (x: number) => Math.abs(x / ecb - 1)
  if (off(own) <= 0.1) return { rate: row.fx }
  if (off(1 / own) <= 0.1) return { rate: dec(1).div(row.fx).toDecimalPlaces(10).toFixed() }
  return { rate: String(ecb), hint: `Der Umrechnungskurs ${row.fx.replace('.', ',')} in der Datei passt nicht zur EZB. Verwendet wird der EZB-Kurs.` }
}
export function check(rows: Row[], picks: Record<string, SecurityDraft | null | undefined>, existing: { transactions: Transaction[]; idOf: (symbol: string) => string | undefined }, fx: FxTable, file: string, today: string, fees: Options['fees'] = 'row', depot?: string): Checked[] {
  const refs = new Set(existing.transactions.map(t => t.import_ref).filter(Boolean))
  const bySecurity = new Map<string, Transaction[]>()
  for (const t of existing.transactions) { const l = bySecurity.get(t.security_id); if (l) l.push(t); else bySecurity.set(t.security_id, [t]) }
  return rows.map((row): Checked => {
    if (row.cancelled && refs.has(row.ref)) return { row, state: 'imported', messages: ['Schon importiert, der Broker hat diese Zahlung aber storniert. Bitte unter „Buchungen“ löschen.'], tx: null }
    if (row.ignored) return { row, state: 'ignored', messages: [row.ignored], tx: null }
    if (refs.has(row.ref)) return { row, state: 'imported', messages: ['Wurde schon importiert.'], tx: null }
    const bad = [...row.problems], messages = [...row.hints], pick = picks[row.security]
    const need = (v: string, label: string) => { if (!v || !/^\d+(\.\d+)?$/.test(v) || dec(v).lte(0)) bad.push(`${label} fehlt oder ist 0.`) }
    if (!row.kind) { if (!bad.length) bad.push('Die Art der Buchung fehlt.') }
    else if (row.kind === 'dividend') need(row.amount, 'Betrag')
    else if (row.kind === 'split') { need(row.ratio, 'Split-Verhältnis'); if (row.ratio === '1') bad.push('Ein Split-Verhältnis von 1 ändert nichts.') }
    else { need(row.quantity, 'Stückzahl'); need(row.price, 'Kurs') }
    if (row.date && (row.date > today || row.date < '1970-01-01')) bad.push('Das Datum liegt in der Zukunft oder zu weit zurück.')
    if (!pick) bad.push('Die Aktie ist noch nicht zugeordnet.')
    const split = row.kind === 'split', r = split ? { rate: '1' } : rateFor(row, fx)
    if (r.hint) messages.push(r.hint)
    if (!r.rate && row.date) bad.push(`Kein Umrechnungskurs für ${row.currency}. Bitte eintragen.`)
    if (bad.length || !pick || !row.kind || !r.rate) return { row, state: 'problem', messages: [...new Set([...bad, ...messages])], tx: null }
    const trade = row.kind === 'buy' || row.kind === 'sell', eur = (v: string) => (row.currency === 'EUR' || fees === 'eur' ? v : dec(v).div(r.rate!).toDecimalPlaces(4).toFixed())
    const tx: ImportTransaction = {
      symbol: pick.symbol, ...(depot ? { depot_id: depot } : {}), import_ref: row.ref, kind: row.kind, trade_date: row.date, trade_time: trade ? row.time : null,
      quantity: trade ? row.quantity : null, price: trade ? row.price : null, amount: row.kind === 'dividend' ? row.amount : null, ratio: split ? row.ratio : null,
      currency: split ? 'EUR' : row.currency, fx_rate: r.rate, fee: split ? '0' : eur(row.fee), tax: split || row.kind === 'buy' ? '0' : eur(row.tax),
      note: [`Import ${file.slice(0, 120)}, Zeile ${row.line}`, row.note].filter(Boolean).join(' – ').slice(0, 1000),
    }
    const id = existing.idOf(pick.symbol), near = (t: Transaction, days: number) => Math.abs(Date.parse(t.trade_date) - Date.parse(row.date)) <= days * DAY
    const twin = (id ? bySecurity.get(id) ?? [] : []).find(t => t.kind === row.kind && (split || !depot || t.depot_id === depot) && (trade ? near(t, 4) && close(t.quantity, row.quantity, 0.0001) && close(dec(t.price).div(dec(t.fx_rate)).toString(), dec(row.price).div(r.rate!).toString(), 0.03)
      : split ? near(t, 7) && close(t.ratio, row.ratio, 0.0001) : near(t, 10) && close(dec(t.amount).div(dec(t.fx_rate)).toString(), dec(row.amount).div(r.rate!).toString(), 0.35)))
    if (twin) return { row, state: 'duplicate', messages: [`Sieht aus wie die vorhandene Buchung vom ${twin.trade_date.split('-').reverse().join('.')}.`, ...messages], tx }
    if (row.repeated) return { row, state: 'duplicate', messages: ['Diese Zeile steht mehrfach in der Datei.', ...messages], tx }
    return { row, state: 'ready', messages, tx }
  })
}
/** Verkäufe ohne Bestand je Symbol. Die Datenbank würde den ganzen Import sonst ablehnen. */
export function oversold(chosen: ImportTransaction[], existing: { transactions: Transaction[]; idOf: (symbol: string) => string | undefined }): Map<string, OversoldError> {
  const out = new Map<string, OversoldError>()
  for (const symbol of new Set(chosen.map(t => t.symbol))) {
    const id = existing.idOf(symbol)
    const all: Transaction[] = [...existing.transactions.filter(t => t.security_id === id), ...chosen.filter(t => t.symbol === symbol).map((t, i) => ({ ...t, depot_id: t.depot_id ?? 'd1', to_depot_id: null, id: `neu${String(i).padStart(6, '0')}`, security_id: id ?? 'neu', created_at: '9999', updated_at: '' }))]
    try { buildLedger(all) } catch (e) { if (e instanceof OversoldError) out.set(symbol, e); else throw e }
  }
  return out
}
