import { describe, expect, it } from 'vitest'
import { check, dateOrder, decode, detect, numberStyle, oversold, rateFor, readDate, readKind, readNumber, readRows, readTable } from '../../src/core/csvImport'
import type { SecurityDraft, Transaction } from '../../src/core/types'
import { buy } from './helpers'

const SAP: SecurityDraft = { symbol: 'SAP.DE', name: 'SAP SE', currency: 'EUR', exchange: 'XETRA' }
const none = { transactions: [] as Transaction[], idOf: () => undefined }
const load = (text: string) => { const t = readTable(text), d = detect(t); return { t, d, rows: readRows(t, d.mapping, d.options) } }
const run = (text: string, ex: { transactions: Transaction[]; idOf: (s: string) => string | undefined } = none, fx = {}) => { const { d, rows } = load(text); return { d, rows, c: check(rows, Object.fromEntries(rows.map(r => [r.security, SAP])), ex, fx, 'test.csv', '2026-12-26', d.options.fees) } }

describe('Formate', () => {
  it('deutsche und englische Zahlen', () => {
    expect(readNumber('1.234,56 €', 'de')).toBe('1234.56'); expect(readNumber('1,234.56', 'en')).toBe('1234.56'); expect(readNumber('-12,5', 'de')).toBe('-12.5'); expect(readNumber('12,50-', 'de')).toBe('-12.5')
    expect(readNumber('(5.00)', 'en')).toBe('-5'); expect(readNumber('', 'de')).toBeNull(); expect(readNumber('0,125', 'de')).toBe('0.125')
    expect(() => readNumber('12,5', 'en')).toThrow(); expect(() => readNumber('12.5', 'de')).toThrow(); expect(() => readNumber('abc', 'de')).toThrow()
  })
  it('meldet mehrdeutige Zahlen und Daten, statt zu raten', () => {
    expect(numberStyle(['1.234'], ';')).toMatchObject({ style: 'de', unsure: true }); expect(numberStyle(['1.234', '5,50'], ';')).toMatchObject({ style: 'de', unsure: false })
    expect(dateOrder(['03/04/2026'])).toMatchObject({ unsure: true }); expect(dateOrder(['03/04/2026', '03/25/2026']).order).toBe('mdy'); expect(dateOrder(['25/03/2026']).order).toBe('dmy')
  })
  it('Datumsformate', () => {
    for (const x of ['2026-03-04', '04.03.2026', '4.3.26', '20260304', '04/03/2026', '2026-03-04 10:11:12']) expect(readDate(x, 'dmy')!.date, x).toBe('2026-03-04')
    expect(readDate('04.03.2026 09:05', 'dmy')!.time).toBe('09:05'); expect(readDate('31.02.2026', 'dmy')).toBeNull(); expect(readDate('03/04/2026', 'mdy')!.date).toBe('2026-03-04')
  })
  it('Buchungsarten', () => {
    const k = (s: string) => { const r = readKind(s); return 'kind' in r ? r.kind : 'ignored' in r ? 'ignored' : 'problem' }
    expect(['Kauf', 'Verkauf', 'Wertpapierverkauf', 'BUY', 'Market sell', 'Sparplanausführung', 'Dividend (Ordinary)', 'Ausschüttung', 'Distribution', 'Einzahlung', 'Interest', 'Einlieferung', 'Kapitalmaßnahme', 'xyz'].map(k)).toEqual(['buy', 'sell', 'sell', 'buy', 'sell', 'buy', 'dividend', 'dividend', 'dividend', 'ignored', 'ignored', 'problem', 'problem', 'problem'])
  })
  it('Zeichensatz Windows-1252', () => expect(decode(Uint8Array.from([0x53, 0x74, 0xfc, 0x63, 0x6b]).buffer)).toBe('Stück'))
  it('Kopfzeile nach Vorspann, Anführungszeichen, Trennzeichen im Feld', () => {
    const { t, d } = load('Depot 123;;\nZeitraum;01.01.2026 - 31.12.2026;\n\n"Datum";"Typ";"Bezeichnung";"ISIN";"Stück";"Kurs";"Währung"\n"02.01.2026";"Kauf";"SAP; ""SE""";"DE0007164600";"5";"100,50";"EUR"\n')
    expect(t.headers[0]).toBe('Datum'); expect(t.rows[0]!.line).toBe(5); expect(t.rows[0]!.cells[2]).toBe('SAP; "SE"'); expect(d.mapping).toMatchObject({ date: 0, kind: 1, name: 2, isin: 3, quantity: 4, price: 5, currency: 6 })
  })
  it('leere oder fremde Dateien werden abgelehnt', () => { expect(() => readTable('')).toThrow(); expect(() => readTable('Datum;Stück;Kurs\n')).toThrow() })
})
describe('Profile', () => {
  it('Scalable Capital', () => {
    const { d, c } = run('date;time;status;reference;description;assetType;type;isin;shares;price;amount;fee;tax;currency\n2026-02-03;10:11:12;Executed;R1;SAP;Security;Buy;DE0007164600;5;100,50;-502,50;0,99;0,00;EUR\n2026-02-04;10:11:12;Cancelled;R2;SAP;Security;Buy;DE0007164600;5;100,50;-502,50;0,00;0,00;EUR\n2026-05-13;01:00:00;Executed;R3;SAP;Cash;Distribution;DE0007164600;;;11,75;0,00;3,10;EUR\n2026-05-14;01:00:00;Executed;R4;Einzahlung;Cash;Deposit;;;;100,00;0,00;0,00;EUR\n')
    expect(d.profile).toBe('Scalable Capital'); expect(c.map(x => x.state)).toEqual(['ready', 'ignored', 'ready', 'ignored'])
    expect(c[0]!.tx).toMatchObject({ kind: 'buy', quantity: '5', price: '100.5', fee: '0.99', trade_time: '10:11', fx_rate: '1', note: 'Import test.csv, Zeile 2' })
    expect(c[2]!.tx).toMatchObject({ kind: 'dividend', amount: '11.75', tax: '3.1', quantity: null })
  })
  it('Trade Republic: Kontobewegungen ausgelassen, Storno gemeldet', () => {
    const h = 'datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,original_amount,original_currency,fx_rate,description,transaction_id'
    const { d, c } = run(`${h}\n"2026-02-03T09:00:00.000Z","2026-02-03","DEFAULT","TRADING","BUY","STOCK","SAP","DE0007164600","2.5","100.00","-250.00","-1.00","","EUR","","","","","a1"\n"2026-05-13T09:00:00.000Z","2026-05-13","DEFAULT","CASH","DIVIDEND","STOCK","SAP","DE0007164600","2.5","","5.88","","-1.55","EUR","","","","","a2"\n"2026-05-14T09:00:00.000Z","2026-05-14","DEFAULT","CASH","DIVIDEND","STOCK","SAP","DE0007164600","2.5","","-5.88","","1.55","EUR","","","","","a3"\n"2026-06-01T09:00:00.000Z","2026-06-01","DEFAULT","CASH","TRANSFER_INSTANT_INBOUND","","","","","","500.00","","","EUR","","","","","a4"\n`)
    expect(d.profile).toBe('Trade Republic'); expect(c.map(x => x.state)).toEqual(['ready', 'ready', 'problem', 'ignored'])
    expect(c[0]!.tx).toMatchObject({ quantity: '2.5', price: '100', fee: '1' }); expect(c[1]!.tx).toMatchObject({ amount: '5.88', tax: '1.55' }); expect(c[2]!.messages[0]).toContain('Stornierung')
  })
  it('DEGIRO: Vorzeichen bestimmt die Art, Währung steht neben dem Kurs, Gebühren in EUR', () => {
    const { d, c } = run('Datum,Uhrzeit,Produkt,ISIN,Referenzbörse,Anzahl,Kurs,,Wert in Lokalwährung,,Wert,,Wechselkurs,Transaktionsgebühren,,Gesamt,,Order-ID\n03-02-2026,15:31,APPLE,US0378331005,NDQ,-4,"200,00",USD,"800,00",USD,"727,27",EUR,"1,1000","-2,00",EUR,"725,27",EUR,o1\n', none, { USD: [['2026-01-01', 1.1]] })
    expect(d.profile).toBe('DEGIRO'); expect(c[0]!.tx).toMatchObject({ kind: 'sell', quantity: '4', price: '200', currency: 'USD', fx_rate: '1.1', fee: '2', trade_date: '2026-02-03' })
  })
  it('eigener StockWatch-Export lässt sich wieder einlesen', () => {
    const { d, c } = run('\uFEFFDatum;Art;Symbol;Name;Stück;Kurs;Betrag;Split;Währung;Kurs 1 EUR;Gebühr EUR;Steuer EUR;Wert EUR;Notiz\r\n06.01.2025;Kauf;SAP.DE;SAP SE;10,000000;110,0000;;;USD;1,100000;5,00;0,00;1005,00;\r\n10.06.2025;Aktiensplit;SAP.DE;SAP SE;;;;4,000000;EUR;1,000000;0,00;0,00;0,00;\r\n', none, { USD: [['2025-01-01', 1.1]] })
    expect(d.profile).toBe('StockWatch'); expect(c[0]!.tx).toMatchObject({ quantity: '10', price: '110', fee: '5', fx_rate: '1.1' }); expect(c[1]!.tx).toMatchObject({ kind: 'split', ratio: '4', currency: 'EUR' })
  })
})
describe('Prüfung', () => {
  const H = 'Datum;Typ;ISIN;Stück;Kurs;Betrag;Währung;Umrechnungskurs\n', line = '03.02.2026;Kauf;DE0007164600;5;100,00;;EUR;\n'
  it('zweiter Import derselben Datei wird erkannt, auch nach Korrektur in der Vorschau', () => {
    const first = run(H + line).c[0]!.tx!, stored: Transaction = { ...first, depot_id: 'd1', to_depot_id: null, quantity: '6', id: 'x', security_id: 's1', created_at: '', updated_at: '' }
    expect(run(H + line, { transactions: [stored], idOf: () => 's1' }).c[0]!.state).toBe('imported')
  })
  it('von Hand gebuchte Zwillinge und doppelte Zeilen sind nicht vorausgewählt', () => {
    expect(run(H + line, { transactions: [buy('2026-02-04', 5, 100.4)], idOf: () => 's1' }).c[0]!.state).toBe('duplicate')
    expect(run(H + line, { transactions: [buy('2026-02-04', 7, 100)], idOf: () => 's1' }).c[0]!.state).toBe('ready')
    expect(run(H + line + line).c.map(x => x.state)).toEqual(['ready', 'duplicate'])
    expect(new Set(run(H + line + line).rows.map(r => r.ref)).size).toBe(2)
  })
  it('unvollständige Zeilen werden gemeldet', () => {
    const c = run(H + '32.02.2026;Kauf;DE0007164600;5;100,00;;EUR;\n03.02.2026;Kauf;DE0007164600;;;;EUR;\n03.02.2099;Kauf;DE0007164600;1;1,00;;EUR;\n03.02.2026;Kauf;DE0007164600;5;100,00;;USD;\n').c
    expect(c.every(x => x.state === 'problem' && !x.tx)).toBe(true); expect(c[3]!.messages.join()).toContain('Kein Umrechnungskurs für USD')
  })
  it('ohne Zuordnung keine Buchung', () => { const { rows } = load(H + line); expect(check(rows, {}, none, {}, 'x', '2026-12-26')[0]!.state).toBe('problem') })
  it('fehlender Kurs wird aus dem Betrag berechnet, Widerspruch gemeldet', () => {
    const c = run(H + '03.02.2026;Kauf;DE0007164600;4;;500,00;EUR;\n03.02.2026;Kauf;DE0007164600;4;100,00;900,00;EUR;\n').c
    expect(c[0]!.tx!.price).toBe('125'); expect(c[1]!.messages[0]).toContain('passt nicht zum Betrag')
  })
  it('Umrechnungskurs: Kehrwert erkannt, unplausibler ersetzt', () => {
    const fx = { USD: [['2026-01-01', 1.25]] as [string, number][] }, r = (v: string) => rateFor({ currency: 'USD', fx: v, date: '2026-02-03' }, fx)
    expect(r('1.24').rate).toBe('1.24'); expect(r('0.8').rate).toBe('1.25'); expect(r('7').rate).toBe('1.25'); expect(r('7').hint).toBeTruthy(); expect(r('').rate).toBe('1.25')
  })
  it('Verkauf ohne Bestand wird vor dem Speichern erkannt', () => {
    const c = run(H + '03.02.2026;Verkauf;DE0007164600;5;100,00;;EUR;\n').c.map(x => x.tx!)
    expect(oversold(c, none).get('SAP.DE')!.available.toNumber()).toBe(0)
    expect(oversold(c, { transactions: [buy('2026-01-05', 5, 90)], idOf: () => 's1' }).size).toBe(0)
  })
})
