import { expect, test, type Browser, type Page } from '@playwright/test'


let n = 0
const mail = () => `t${Date.now()}${n++}@test.de`
const PASS = 'ein-langes-passwort'
const mock = (page: Page, data: object) => page.request.post('/__mock', { data })
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()

async function login(page: Page, email = mail(), create = true) {
  await page.goto('/')
  if (create) await page.getByRole('button', { name: 'Konto anlegen' }).click()
  await page.getByLabel('E-Mail').fill(email)
  await page.getByRole('textbox', { name: /^Passwort/ }).fill(PASS)
  await page.getByRole('button', { name: create ? 'Konto anlegen' : 'Anmelden' }).click()
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible()
  return email
}
interface B { kind?: string; symbol?: string; date?: string; qty?: string; price?: string; fee?: string; currency?: string; rate?: string; amount?: string }
async function book(page: Page, b: B) {
  await page.getByRole('button', { name: 'Buchung erfassen' }).click()
  const d = page.getByRole('dialog')
  if (b.kind) await d.getByRole('radio', { name: b.kind }).click()
  await d.getByRole('combobox', { name: 'Aktie oder ETF' }).fill(b.symbol ?? 'SAP.DE')
  await d.getByRole('option').filter({ hasText: b.symbol ?? 'SAP.DE' }).first().click()
  await d.getByLabel('Datum').fill(b.date ?? '2025-01-06')
  if (b.currency) await d.getByLabel('Währung').selectOption(b.currency)
  if (b.qty) await d.getByLabel('Stück', { exact: true }).fill(b.qty)
  if (b.price) await d.getByLabel('Kurs je Stück').fill(b.price)
  if (b.amount) await d.getByLabel('Bruttobetrag gesamt').fill(b.amount)
  if (b.rate) await d.getByLabel(/Umrechnung/).fill(b.rate)
  if (b.fee) await d.getByLabel('Gebühren in EUR').fill(b.fee)
  await d.getByRole('button', { name: /buchen$/ }).click()
}
const done = (page: Page) => expect(page.getByRole('dialog')).toHaveCount(0)
const fact = (page: Page, label: string) => page.locator('.fact', { has: page.getByText(label, { exact: true }) }).locator('dd').first()

test.beforeEach(async ({ page }) => {
  await mock(page, { down: false, fxDown: false, price: {}, clearCache: true })
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|interactive-widget|Refused to apply a stylesheet/.test(m.text())) errors.push(m.text()) })
  ;(page as Page & { errors: string[] }).errors = errors
})
test.afterEach(async ({ page }) => { expect((page as Page & { errors: string[] }).errors, 'Fehler in der Browser-Konsole').toEqual([]) })

test('Kauf, Nachkauf, Teilverkauf, Komplettverkauf und Neukauf rechnen richtig', async ({ page }) => {
  await login(page)
  await expect(page.getByRole('heading', { name: 'Noch keine Buchungen' })).toBeVisible()
  await book(page, { qty: '10', price: '100', fee: '10' }); await done(page)
  await expect(page.locator('.big')).toHaveText('2.000,00 €')
  await book(page, { qty: '10', price: '150,50', date: '2025-02-03' }); await done(page)
  await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('2.515,00 €')
  await expect(page.locator('.big .changed')).toHaveText('4.000,00 €') // geänderter Betrag wird kurz hervorgehoben
  await expect(fact(page, 'Nicht realisiert')).toContainText('+1.485,00 €')
  // 15 Stück zu 180: Erlös 2.700 - 5 Gebühr; Kaufwert 1.010 + 5*150,5 = 1.762,50 -> 932,50
  await book(page, { kind: 'Verkauf', qty: '15', price: '180', fee: '5', date: '2025-03-03' }); await done(page)
  await expect(fact(page, 'Realisiert')).toHaveText('+932,50 €')
  await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('752,50 €')
  await expect(fact(page, 'Gesamtergebnis')).toHaveText('+1.180,00 €')
  await book(page, { kind: 'Verkauf', qty: '5', price: '150,50', date: '2025-03-04' }); await done(page)
  await expect(page.locator('.big')).toHaveText('0,00 €')
  await expect(fact(page, 'Realisiert')).toHaveText('+932,50 €')
  await page.getByRole('link', { name: 'Portfolio', exact: true }).click(); await page.getByLabel('Filter').selectOption('closed')
  await expect(page.locator('.positions tbody tr')).toHaveCount(1)
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
  await book(page, { qty: '2', price: '190', date: '2025-04-01' }); await done(page)
  await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('380,00 €')
  await page.reload()
  await expect(fact(page, 'Realisiert')).toHaveText('+932,50 €')
  await page.getByRole('button', { name: 'Mehr' }).click(); await page.getByRole('dialog').getByRole('link', { name: 'Trades' }).click()
  await expect(page.locator('.big')).toHaveText('+932,50 €')
  await expect(fact(page, 'Gewinnquote')).toHaveText('50,0 %') // zweiter Verkauf exakt ausgeglichen
  await page.getByRole('button', { name: 'Rechnung zeigen' }).last().click()
  await expect(page.locator('.calc')).toContainText('Kaufwert 10 Stück vom 06.01.2025')
})

test('Überverkauf wird im Formular und in der Datenbank verhindert', async ({ page }) => {
  await login(page)
  await book(page, { qty: '3', price: '100' }); await done(page)
  await book(page, { kind: 'Verkauf', qty: '4', price: '100', date: '2025-02-03' })
  await expect(page.getByRole('dialog')).toContainText('höchstens 3 Stück verkaufen')
  await page.getByRole('button', { name: 'Alle verkaufen' }).click()
  await page.getByRole('button', { name: 'Verkauf buchen' }).click(); await done(page)
  await page.getByRole('button', { name: 'Mehr' }).click(); await page.getByRole('dialog').getByRole('link', { name: 'Buchungen' }).click()
  await page.locator('.entries li', { has: page.getByText(/^Kauf:/) }).getByRole('button', { name: 'Löschen' }).click()
  // Die Vorschau sagt es vorher; die Datenbank lehnt es unabhängig davon ab (tests/db).
  await expect(page.getByRole('dialog')).toContainText('Am 03.02.2025 sind 3 Stück verkauft oder übertragen, ohne sie wären nur 0 im Depot')
  await expect(page.getByRole('button', { name: 'Buchung löschen' })).toBeDisabled(); await page.getByRole('button', { name: 'Abbrechen' }).click()
  await expect(page.locator('.entries li')).toHaveCount(2)
})

test('Nachgetragener Verkauf: verfügbare Stücke zählen spätere Verkäufe mit, spätere Ergebnisse passen sich an', async ({ page }) => {
  await login(page)
  await book(page, { qty: '11', price: '100', date: '2024-01-02' }); await done(page)
  await book(page, { qty: '11', price: '200', date: '2025-07-16' }); await done(page)
  await book(page, { kind: 'Verkauf', qty: '6', price: '300', date: '2025-02-18' }); await done(page)
  await book(page, { kind: 'Verkauf', qty: '6', price: '300', date: '2025-12-15' }); await done(page)
  await page.getByRole('button', { name: 'Mehr' }).click(); await page.getByRole('dialog').getByRole('link', { name: 'Trades' }).click()
  const late = page.locator('.entries li', { hasText: '15.12.2025' }); await expect(late).toContainText('+1.100,00') // 5 zu 100, 1 zu 200
  // Nachtrag vor dem Verkauf vom Februar: von 11 Stück sind 6 schon vergeben
  await book(page, { kind: 'Verkauf', qty: '11', price: '150', date: '2024-03-13' }); const d = page.getByRole('dialog')
  await expect(d).toContainText('höchstens 5 Stück verkaufen'); await expect(d).toContainText('Verfügbar: 5'); await expect(d).toContainText('Am 13.03.2024 waren 11 Stück im Depot, 6 davon sind für den späteren Verkauf vom 18.02.2025 schon vergeben')
  await d.getByRole('button', { name: 'Alle verkaufen' }).click(); await expect(d.getByLabel('Stück', { exact: true })).toHaveValue('5')
  await expect(d.locator('.preview')).toContainText('Ändert auch einen späteren Verkauf'); await expect(d.locator('.preview')).toContainText('15.12.2025 von +1.100,00 € auf +600,00 €')
  await d.getByRole('button', { name: 'Verkauf buchen' }).click(); await done(page)
  await expect(late).toContainText('+600,00') // jetzt alle 6 aus dem Kauf zu 200
})

test('Fremdwährung: EZB-Kurs des Tages, eigener Kurs, Pence', async ({ page }) => {
  await login(page)
  await book(page, { symbol: 'AAPL', qty: '10', price: '110' }); await done(page)
  await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('1.000,00 €')
  await expect(page.locator('.big')).toHaveText('2.000,00 €') // 10 × 220 / 1,1
  await book(page, { symbol: 'AAPL', qty: '1', price: '100', rate: '1,25', date: '2025-01-07' }); await done(page)
  await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('1.080,00 €')
  await book(page, { symbol: 'AAPL', qty: '1', price: '90', currency: 'EUR', date: '2025-01-08' }); await done(page)
  await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('1.170,00 €')
  await book(page, { symbol: 'SHEL.L', qty: '1', price: '25,50' }); await done(page)
  await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('1.200,00 €') // 25,50 GBP / 0,85
  await page.getByRole('link', { name: 'Portfolio', exact: true }).click(); await expect(page.locator('.positions tr', { hasText: 'Shell' })).toContainText('26,00 GBP')
})

test('Dividende und Split; historischer Schlusskurs ist der damals gehandelte', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: 'Buchung erfassen' }).click()
  const d = page.getByRole('dialog')
  await d.getByRole('combobox', { name: 'Aktie oder ETF' }).fill('NVDA'); await d.getByRole('option').filter({ hasText: 'NVIDIA' }).first().click()
  await d.getByLabel('Datum').fill('2024-05-06'); await d.getByLabel('Stück', { exact: true }).fill('1')
  await d.getByRole('button', { name: 'Schlusskurs des Tages übernehmen' }).click()
  await expect(d.getByLabel('Kurs je Stück')).toHaveValue(/^1[01]\d\d|^1[23]\d\d/) // rund 1.200 USD vor dem 10:1-Split
  await d.getByRole('button', { name: 'Kauf buchen' }).click(); await done(page)
  await page.getByRole('link', { name: 'Portfolio', exact: true }).click(); await page.locator('.positions').getByRole('link', { name: 'NVIDIA' }).click()
  await expect(page.getByRole('alert')).toContainText('Aktiensplit 1 zu 10')
  await page.getByRole('button', { name: 'Split buchen' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Aktiensplit buchen' }).click(); await done(page)
  await expect(fact(page, 'Bestand')).toHaveText('10 Stück')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await book(page, { kind: 'Dividende', symbol: 'NVDA', amount: '11', date: '2024-07-01' }); await done(page)
  await expect(fact(page, 'Dividenden')).toHaveText('10,00 €')
})

test('Ausfall der Kursquelle: letzter Kurs wird als veraltet gekennzeichnet, nichts wird erfunden', async ({ page }) => {
  await login(page)
  await book(page, { qty: '1', price: '100' }); await done(page)
  await expect(page.locator('.big')).toHaveText('200,00 €')
  await mock(page, { down: true, staleCache: true }); await page.reload()
  await expect(page.getByRole('alert')).toContainText('letzter bekannter Stand bei: SAP.DE')
  await expect(page.locator('.big')).toHaveText('200,00 €')
  await mock(page, { clearCache: true }); await page.reload()
  await expect(page.getByRole('alert')).toContainText('nicht im Depotwert enthalten: SAP.DE')
  await expect(page.locator('.big')).toHaveText('–')
  await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('100,00 €')
  await mock(page, { down: false }); await page.getByRole('button', { name: 'Erneut abrufen' }).click()
  await expect(page.locator('.big')).toHaveText('200,00 €')
})

test('Ausfall der Währungskurse: Betrag bleibt leer statt 1:1; Buchung mit eigenem Kurs möglich', async ({ page }) => {
  await login(page); await mock(page, { fxDown: true })
  await page.getByRole('button', { name: 'Buchung erfassen' }).click()
  const d = page.getByRole('dialog')
  await d.getByRole('combobox').first().fill('AAPL'); await d.getByRole('option').filter({ hasText: 'Apple' }).first().click()
  await d.getByLabel('Datum').fill('2025-01-06'); await d.getByLabel('Stück', { exact: true }).fill('1'); await d.getByLabel('Kurs je Stück').fill('110')
  await expect(d.getByText('Kein EZB-Kurs gefunden')).toBeVisible()
  await d.getByRole('button', { name: 'Kauf buchen' }).click(); await expect(d).toBeVisible()
  await d.getByLabel(/Umrechnung/).fill('1,1'); await d.getByRole('button', { name: 'Kauf buchen' }).click(); await done(page)
  await expect(page.getByRole('alert')).toContainText('AAPL')
  await expect(page.locator('.big')).toHaveText('–')
})

async function second(browser: Browser, email: string) { const c = await browser.newContext({ baseURL: 'http://127.0.0.1:54330', locale: 'de-DE' }), p = await c.newPage(); await login(p, email, false); return p }
test('Zwei Geräte: Abgleich, Änderungskonflikt, getrennte Konten', async ({ page, browser }) => {
  const email = await login(page)
  await book(page, { qty: '4', price: '100' }); await done(page)
  const b = await second(browser, email)
  await expect(fact(b, 'Eingesetztes Kapital')).toHaveText('400,00 €')
  await book(b, { qty: '1', price: '50', date: '2025-01-07' }); await done(b)
  await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('450,00 €', { timeout: 35_000 }) // ohne Neuladen
  await page.goto('/#/buchungen'); await b.goto('/#/buchungen')
  for (const p of [page, b]) { await p.locator('.entries li', { hasText: '06.01.2025' }).getByRole('button', { name: 'Ändern' }).click(); await p.getByLabel('Kurs je Stück').fill(p === b ? '120' : '110') }
  await b.getByRole('button', { name: 'Änderung speichern' }).click(); await done(b)
  await page.getByRole('button', { name: 'Änderung speichern' }).click()
  await expect(page.getByRole('status')).toContainText('auf einem anderen Gerät geändert')
  await page.getByRole('button', { name: 'Abbrechen' }).click()
  await expect(page.locator('.entries')).toContainText('4 × 120,00 €')
  const other = await (await browser.newContext({ baseURL: 'http://127.0.0.1:54330', locale: 'de-DE' })).newPage()
  await login(other)
  await expect(other.getByRole('heading', { name: 'Noch keine Buchungen' })).toBeVisible()
})

test('Verbindungsabbruch beim Speichern: Eingaben bleiben, Wiederholung bucht einmal', async ({ page }) => {
  const email = await login(page)
  let sent = 0
  // Anfrage erreicht den Server, die Antwort geht verloren
  await page.route('**/rpc/record_transaction', async r => { if (sent++ === 0) { await r.fetch(); await r.abort() } else await r.continue() })
  await book(page, { qty: '7', price: '100' })
  await expect(page.getByRole('status')).toContainText('Keine Verbindung zum Server')
  await expect(page.getByLabel('Stück', { exact: true })).toHaveValue('7')
  await page.getByRole('button', { name: 'Kauf buchen' }).click(); await done(page)
  expect(sent).toBe(2)
  expect(await sql(page, `select count(*)::int n from public.transactions t join auth.users u on u.id = t.user_id where u.email = '${email}'`)).toEqual([{ n: 1 }])
})

test('Watchlist: beobachten, Kauflimit, ins Depot übernehmen, entfernen', async ({ page }) => {
  await login(page)
  await page.getByRole('link', { name: 'Watchlist' }).click()
  await page.getByRole('button', { name: 'Erste Aktie beobachten' }).click()
  await page.getByRole('combobox').fill('Bayer'); await page.getByRole('option', { name: /BMW.DE/ }).click(); await done(page)
  await expect(page.locator('.entries li')).toContainText('80,00 €')
  await page.getByRole('link', { name: 'Kauflimit oder Notiz hinterlegen' }).click()
  await page.getByLabel('Kauflimit in EUR').fill('85'); await page.getByRole('textbox', { name: 'Notiz' }).fill('<img src=x onerror=alert(1)>')
  await page.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(page.getByRole('status')).toContainText('gespeichert')
  await page.getByRole('link', { name: 'Watchlist' }).click()
  await expect(page.locator('.entries li')).toContainText('Kauflimit erreicht')
  await expect(page.locator('.entries li')).toContainText('<img src=x') // als Text, nicht als HTML
  await page.getByRole('button', { name: 'Kauf erfassen' }).click()
  await page.getByLabel('Stück', { exact: true }).fill('1'); await page.getByRole('button', { name: 'Schlusskurs' }).click()
  await expect(page.getByLabel('Kurs je Stück')).toHaveValue('80'); await page.getByRole('button', { name: 'Kauf buchen' }).click(); await done(page)
  await expect(page.locator('.entries li')).toContainText('im Depot')
  await page.getByRole('button', { name: 'Entfernen' }).click()
  await expect(page.locator('.entries li')).toHaveCount(0)
  await page.getByRole('link', { name: 'Portfolio', exact: true }).click(); await expect(page.locator('.positions tbody tr')).toHaveCount(1)
})

test('Sicherung, alles löschen, Wiederherstellen ohne Doppelungen', async ({ page }) => {
  await login(page)
  await book(page, { qty: '1,5', price: '100' }); await done(page)
  await book(page, { kind: 'Verkauf', qty: '0,5', price: '130', date: '2025-02-03' }); await done(page)
  await page.getByRole('button', { name: 'Mehr' }).click(); await page.getByRole('dialog').getByRole('link', { name: 'Einstellungen' }).click()
  const dl = page.waitForEvent('download'); await page.getByRole('button', { name: 'Sicherung herunterladen' }).click()
  const file = await (await dl).path()
  const restore = () => page.locator('label', { hasText: 'Sicherung wiederherstellen' }).locator('input').setInputFiles(file)
  await restore(); await expect(page.getByRole('dialog')).toContainText('schon vorhanden (2 Buchungen)'); await page.getByRole('dialog').getByRole('button', { name: 'Schließen' }).last().click(); await done(page)
  await page.getByRole('button', { name: 'Alle Daten löschen' }).click()
  await expect(page.getByRole('button', { name: 'Endgültig löschen' })).toBeDisabled()
  await page.getByLabel(/LÖSCHEN eingeben/).fill('LÖSCHEN'); await page.getByRole('button', { name: 'Endgültig löschen' }).click(); await done(page)
  await restore(); await expect(page.getByRole('dialog')).toContainText('2 Buchungen, 1 Aktie'); await page.getByRole('button', { name: 'Fehlendes ergänzen' }).click()
  await expect(page.getByRole('status')).toContainText('2 Buchungen wiederhergestellt')
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
  await expect(fact(page, 'Realisiert')).toHaveText('+15,00 €')
})

test('Altdaten-Übernahme ist entfernt, früher übernommene Buchungen bleiben erhalten', async ({ page }) => {
  const email = await login(page)
  await sql(page, `with u as (select id from auth.users where email = '${email}'), o as (insert into sw_portfolio (id, user_id, symbol, target_price, name, currency, purchases) select 'x' || id, id, 'AAPL', 300, 'Apple', 'USD', '[]' from u), s as (insert into public.securities (user_id, symbol, name, currency) select id, 'SAP.DE', 'SAP SE', 'EUR' from u returning id, user_id) insert into public.transactions (id, user_id, security_id, kind, trade_date, quantity, price, currency, fx_rate, import_ref) select gen_random_uuid(), user_id, id, 'buy', '2025-01-06', 10, 100, 'EUR', 1, 'legacy:SAP.DE:b1' from s`)
  await page.reload(); await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('1.000,00 €')
  await page.getByRole('button', { name: 'Mehr' }).click(); await page.getByRole('dialog').getByRole('link', { name: 'Einstellungen' }).click(); await expect(page.getByRole('heading', { name: 'Buchungen importieren' })).toBeVisible()
  await expect(page.locator('main')).not.toContainText(/Altdaten|StockWatch 1 bis 3/)
  const left = await page.request.post('/__sql', { data: { sql: `select (select count(*)::int from sw_portfolio p join auth.users u on u.id = p.user_id where u.email = '${email}') alt, (select count(*)::int from public.transactions t join auth.users u on u.id = t.user_id where u.email = '${email}') neu` } })
  expect(await left.json()).toEqual([{ alt: 1, neu: 1 }])
})

test('Mehr als 1000 Buchungen werden vollständig geladen', async ({ page }) => {
  const email = await login(page)
  await sql(page, `with s as (insert into public.securities (user_id, symbol, name, currency) select id, 'SAP.DE', 'SAP SE', 'EUR' from auth.users where email = '${email}' returning id, user_id) insert into public.transactions (id, user_id, security_id, kind, trade_date, quantity, price, currency, fx_rate) select gen_random_uuid(), user_id, id, 'buy', '2025-01-06', 1, 1, 'EUR', 1 from s, generate_series(1, 2300)`)
  await page.reload()
  await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('2.300,00 €')
})

test('Anmeldung: falsches Passwort, Abmelden, Kursdienst nur mit Anmeldung', async ({ page }) => {
  const email = await login(page)
  await page.getByRole('button', { name: 'Mehr' }).click(); await page.getByRole('dialog').getByRole('link', { name: 'Einstellungen' }).click(); await page.getByRole('button', { name: 'Abmelden', exact: true }).click()
  await page.getByLabel('E-Mail').fill(email); await page.getByRole('textbox', { name: 'Passwort' }).fill('falsch'); await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page.getByRole('alert')).toContainText('E-Mail oder Passwort stimmt nicht')
  const r = await page.request.post('/functions/v1/market', { data: { action: 'quotes', symbols: ['SAP.DE'] } })
  expect(r.status()).toBe(401)
  expect((await page.request.get('/rest/v1/transactions?select=*', { headers: { apikey: 'sb_publishable_test' } })).status()).toBe(403)
})

test('Auslieferung enthält keine Geheimnisse und keine fremden Server', async ({ page }) => {
  const js = await page.request.get('/').then(r => r.text()).then(h => page.request.get('/' + /assets\/index-[^"]+\.js/.exec(h)![0])).then(r => r.text())
  for (const s of ['sb_secret_test', 'service_role', 'FINNHUB', 'finnhub.io', 'allorigins', 'corsproxy', 'query1.finance']) expect(js.includes(s), s).toBe(false)

})

test('Konto anlegen: Passwort-Vorgaben sind sichtbar und werden geprüft', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Konto anlegen' }).click()
  await expect(page.getByText('So muss das Passwort aussehen')).toBeVisible()
  const pw = page.getByRole('textbox', { name: /^Passwort/ })
  await page.getByLabel('E-Mail').fill(mail()); await pw.fill('kurz123')
  await expect(page.getByText('es fehlen noch 3')).toBeVisible()
  await page.getByRole('button', { name: 'Konto anlegen' }).click()
  await expect(page.getByRole('alert')).toContainText('10 bis 72 Zeichen')
  await pw.fill('x'.repeat(73)); await expect(page.getByRole('alert')).toHaveCount(0); await expect(page.getByText('✗ höchstens 72 Zeichen')).toBeVisible()
  await page.getByLabel('Passwort anzeigen').check(); await expect(pw).toHaveAttribute('type', 'text')
  await pw.fill(PASS); await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: '/tmp/pw.png' })
  await page.getByRole('button', { name: 'Konto anlegen' }).click(); await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible()
})

test('Kursverlauf: Zeitraum wählen von 1T bis Max', async ({ page }) => {
  await login(page)
  await book(page, { qty: '10', price: '100' }); await done(page)
  await page.getByRole('link', { name: 'Portfolio', exact: true }).click(); await page.locator('.positions').getByRole('link', { name: 'SAP SE' }).click()
  const ranges = page.getByRole('group', { name: 'Zeitraum' })
  await expect(ranges.getByRole('button')).toHaveCount(9)
  await expect(ranges.getByRole('button', { name: /1J/ })).toHaveAttribute('aria-pressed', 'true')
  // Testquelle: Vortag 2 % unter bzw. Wochenstart 5 % über dem Ausgangswert
  await expect(ranges.getByRole('button', { name: /1T/ })).toContainText('%')
  await expect(ranges.getByRole('button', { name: /Max/ })).toContainText('%')
  const chart = page.locator('section[aria-labelledby="kurs"]')
  for (const r of ['1T', '1W', '1M', '3M', '6M', '1J', '3J', '5J', 'Max']) {
    await ranges.getByRole('button', { name: new RegExp(`${r}$`) }).click()
    await expect(chart.locator('.value-line')).toHaveCount(1)
    await expect(chart.locator('.summary')).toContainText('Tief')
  }
  await ranges.getByRole('button', { name: /1W$/ }).click()
  await chart.locator('.plot').focus(); await page.keyboard.press('ArrowLeft')
  await expect(chart.locator('.tip')).toContainText('Uhr')
  await page.screenshot({ path: '/tmp/kurs-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await chart.screenshot({ path: '/tmp/kurs-handy.png' })
})
