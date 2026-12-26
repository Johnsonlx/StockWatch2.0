/**
 * Reproduziert Fehler der Vorversion im echten Browser. Externe Netzzugriffe sind gesperrt.
 * Aufruf: node tests/altsystem/nachweis.mjs /pfad/zu/StockWatch-main
 */
import { chromium } from '@playwright/test'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join, basename } from 'node:path'
const dir = process.argv[2]
const srv = createServer((q, r) => { try { const b = readFileSync(join(dir, basename(q.url.split('?')[0]))); r.writeHead(200, { 'content-type': q.url.includes('.js') ? 'text/javascript' : 'text/html' }); r.end(b) } catch { r.writeHead(404); r.end() } }).listen(0)
const base = `http://127.0.0.1:${srv.address().port}/`
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const lot = (id, buyPrice, shares, buyDate) => ({ id, buyPrice, shares, buyDate, buyTime: '' })
const stock = (o = {}) => ({ id: 's1', symbol: 'SAP.DE', name: 'SAP', currency: 'EUR', targetPrice: 999, purchases: [lot('a', 100, 10, '2025-01-02'), lot('b', 200, 10, '2025-02-03')], sales: [], price: 300, ...o })
/** `repair`: ergänzt die zwei fehlenden Elemente, damit die Logik hinter dem Startabbruch prüfbar wird. */
async function open(file, store = {}, repair = true) {
  const ctx = await browser.newContext({ locale: 'de-DE' }), p = await ctx.newPage(), requests = []
  await ctx.route('**/*', async r => { const u = r.request().url(); if (u.startsWith(base)) { if (!repair || !u.includes('beta')) return r.continue(); const x = await r.fetch(); return r.fulfill({ response: x, body: (await x.text()).replace('<script src="sw-engine.js">', '<i id="fMktDot"></i><i id="fMktTxt"></i><script src="sw-engine.js">') }) } requests.push(u); return r.abort() })
  p.on('dialog', d => d.accept())
  await p.addInitScript(s => { if (!localStorage.getItem('init')) { localStorage.setItem('init', '1'); localStorage.setItem('sw_setup_done', '1'); for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])) } }, store)
  await p.goto(base + file); await p.waitForTimeout(400)
  return Object.assign(p, { requests })
}
const sellTen = n => p => p.evaluate(n => { openSellModal('s1'); document.getElementById('sellDate').value = '2025-03-03'; document.getElementById('sellPrice').value = 300; document.getElementById('sellShares').value = n; executeSell() }, n)
const results = []
const check = (name, expected, actual) => { const bug = JSON.stringify(expected) !== JSON.stringify(actual); results.push(bug); console.log(`${bug ? 'FEHLER BESTÄTIGT ' : 'nicht reproduziert'} | ${name} | richtig: ${JSON.stringify(expected)} | Altsystem: ${JSON.stringify(actual)}`) }
const B = 'stockwatch_beta.html', S = 'stockwatch.html', T = 'stockwatch_trades.html'

let p = await open(B, { sw_p: [stock()] }, false)
check('stockwatch_beta.html zeigt ein gespeichertes Depot an (Positionen)', 1, await p.evaluate(() => document.querySelectorAll('.sc').length))
p = await open(B, { sw_p: [stock()] }); await sellTen(4)(p)
check('Verkauf löschen erhöht den Bestand', 20, await p.evaluate(() => { deleteSale('s1', portfolio[0].sales[0].id); return activeShares(portfolio[0]) }))
p = await open(B, { sw_p: [stock()] }); await sellTen(20)(p)
check('Kaufhistorie bleibt nach Komplettverkauf erhalten (Zahl der Käufe)', 2, await p.evaluate(() => JSON.parse(localStorage.sw_p).reduce((n, s) => n + s.purchases.length, 0) + JSON.parse(localStorage.sw_trades).filter(t => t.type === 'buy').length))
p = await open(B, { sw_p: [stock()] }); await sellTen(4)(p)
check('Verkauf auf mehr Stücke ändern, als vorhanden sind, wird abgelehnt (Bestand)', 16, await p.evaluate(() => { const id = portfolio[0].sales[0].id; openPop('s1'); document.getElementById('ses_' + id).value = 99; saveSaleEdit('s1', id); return activeShares(portfolio[0]) }))
p = await open(B, { sw_p: [stock()] })
check('100 USD ohne Wechselkurs werden nicht als 100 EUR gezählt', null, await p.evaluate(() => toBase(100, 'USD')))
check('2.600 Pence ergeben bei 1 GBP = 1,17 EUR 30,42 EUR (Kursquelle erreichbar)', 30.42, await p.evaluate(async () => {
  portfolio = [{ symbol: 'SHEL.L', currency: 'GBp', purchases: [], sales: [] }]; fxRates = {}; fxLastUpdate = 0; SWEngine.clearAllCache()
  window.fetch = async u => { const q = decodeURIComponent(decodeURIComponent(u)), s = (/symbols=([^&]*)/.exec(q)?.[1] ?? '').split(',').filter(Boolean); const b = JSON.stringify({ quoteResponse: { result: s.map(symbol => ({ symbol, regularMarketPrice: 1.17 })) } }); return new Response(u.includes('/get?') ? JSON.stringify({ contents: b }) : b) }
  await loadFxRates(); return Math.round(toBase(2600, 'GBp') * 100) / 100
}))
check('Lokales Depot bleibt bei erster Anmeldung mit leerer Cloud erhalten (Positionen)', 1, await p.evaluate(async () => { sbUser = { id: 'u', email: 'x@y' }; sbClient = { from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }) }; await loadFromSb(); sbUser = null; return JSON.parse(localStorage.sw_p).length }))
p = await open(B, { sw_p: [stock({ symbol: 'AAPL', currency: 'EUR' })] })
check('Selbst gewählte Währung EUR bei US-Symbol bleibt erhalten', 'EUR', await p.evaluate(() => portfolio[0].currency))
p = await open(B, { sw_p: [stock()] })
check('JSON-Export enthält das Verkaufsprotokoll', true, await p.evaluate(async () => { let blob; URL.createObjectURL = b => { blob = b; return 'blob:x' }; HTMLAnchorElement.prototype.click = () => {}; exportJSON(); return 'trades' in JSON.parse(await blob.text()) }))
check('Reset löscht auch das Verkaufsprotokoll in der Cloud (Tabellen)', ['sw_portfolio', 'sw_userdata'], await p.evaluate(async () => { const t = []; sbUser = { id: 'u' }; sbClient = { from: n => ({ delete: () => ({ eq: async () => t.push(n) }) }), auth: { signOut: async () => {} } }; const b = document.getElementById('hrExecuteBtn'); b.classList.add('ready'); setTimeout = () => 0; await hardResetApp(); return t }))
p = await open(S, { sw_p: [stock({ purchases: [lot('a', 100, 10, '2025-01-02'), lot('b', 200, 10, '2025-04-03')], sales: [{ id: 'v', shares: 5, sellPrice: 300, sellDate: '2025-02-02', avgBuyPrice: 100, realizedPL: 1000, adjustments: [{ purchaseId: 'a', sharesReduced: 5, buyPrice: 100 }] }] })] })
check('stockwatch.html: Einstand je Stück nach Verkauf und Nachkauf', 166.67, await p.evaluate(() => Math.round(avgBuyPrice(portfolio[0]) * 100) / 100))
const log = (o = {}) => ({ id: 'v1', type: 'sell', symbol: 'SAP.DE', name: 'SAP', currency: 'EUR', shares: 10, price: 300, avgBuyPrice: 150, date: '2025-03-03', realizedPL: 2000, ...o })
p = await open(T, { sw_trades: [log()] })
check('Trade öffnen und unverändert speichern verändert den Gewinn nicht', 2000, await p.evaluate(() => { toggleTradeEdit('v1'); saveTradeEdit('v1'); return allTrades[0].realizedPL }))
p = await open(T, { sw_trades: [log({ realizedPL: 0 })] })
check('Ergebnis 0 zählt nicht als Gewinn (Trefferquote)', 0, await p.evaluate(() => computeGlobalStats(allTrades).winRate))
p = await open(T, { sw_trades: [log({ realizedPL: 100 }), log({ id: 'v2', symbol: 'AAPL', currency: 'USD', realizedPL: 110 })] })
check('100 EUR + 110 USD (1 EUR = 1,10 USD) ergeben 200 EUR', 200, await p.evaluate(() => computeGlobalStats(allTrades).totalPnL))
const sold = stock({ sales: [{ id: 'v1', shares: 10, sellPrice: 300, sellDate: '2025-03-03', avgBuyPrice: 150, realizedPL: 2000, adjustments: [{ purchaseId: 'a', sharesReduced: 10, buyPrice: 100 }] }] })
p = await open(T, { sw_p: [sold], sw_trades: [log()] })
check('Trade im Dashboard löschen entfernt ihn (verbleibende Trades)', 0, await p.evaluate(() => { deleteTrade('v1'); return allTrades.length }))
p = await open(T, { sw_trades: [log({ name: '<img src=x onerror="window.xss=1">' })] }); await p.waitForTimeout(200)
check('Eingeschleuster Code aus Importdaten wird nicht ausgeführt', false, await p.evaluate(() => !!window.xss))
p = await open(B, { sw_p: [stock()] }); await p.waitForTimeout(2500)
check('Fremde CORS-Proxys, die alle Abfragen mitlesen können', [], [...new Set(p.requests.map(u => new URL(u).host).filter(h => /allorigins|corsproxy/.test(h)))].sort())
console.log(`\n${results.filter(Boolean).length} von ${results.length} Fehlern im Browser reproduziert`)
await browser.close(); srv.close()
