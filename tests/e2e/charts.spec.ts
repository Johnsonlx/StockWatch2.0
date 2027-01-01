import { expect, test, type Page } from '@playwright/test'

let n = 0
const mock = (page: Page, data: object) => page.request.post('/__mock', { data })
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()
const done = (page: Page) => expect(page.getByRole('dialog')).toHaveCount(0)
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name }).click()
const mine = async (page: Page, email: string) => sql(page, `select s.symbol, s.watched, (select count(*)::int from public.transactions t where t.security_id=s.id) tx from public.securities s join auth.users u on u.id=s.user_id where u.email='${email}' order by symbol`)
async function login(page: Page) {
  const email = `c${Date.now()}${n++}@test.de`
  await page.goto('/'); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await page.getByLabel('E-Mail').fill(email); await page.getByRole('textbox', { name: /^Passwort/ }).fill('ein-langes-passwort'); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible()
  return email
}
const find = async (page: Page, text: string) => { await page.getByRole('main').getByRole('combobox').fill(text); await page.getByRole('main').getByRole('option').first().click() }
test.beforeEach(async ({ page }) => {
  await mock(page, { down: false, fxDown: false, mailDown: false, price: {}, clearCache: true }); await sql(page, 'truncate public.alerts')
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|interactive-widget|Refused to apply a stylesheet/.test(m.text())) errors.push(m.text()) }); (page as Page & { errors: string[] }).errors = errors
})
test.afterEach(async ({ page }) => { expect((page as Page & { errors: string[] }).errors).toEqual([]) })

test('Nicht gekaufte Aktie: Suche nach Name und ISIN, alle Zeiträume, nichts wird gespeichert, Wechsel', async ({ page }) => {
  const email = await login(page); await nav(page, 'Charts')
  await expect(page.locator('main')).toContainText('Du musst nichts gekauft oder vorgemerkt haben')
  await find(page, 'Apple'); await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible(); await expect(page.locator('.big')).toHaveText('220,00 USD'); await expect(page.locator('.chart-title')).toContainText('verzögert')
  const chart = page.locator('section[aria-labelledby=kurs]')
  for (const r of ['1T', '1W', '1M', '3M', '6M', '1J', '3J', '5J', 'Max']) { await chart.getByRole('group', { name: 'Zeitraum' }).getByRole('button', { name: new RegExp(`${r}$`) }).click(); await expect(chart.locator('.value-line')).toHaveCount(1); await expect(chart.locator('.summary')).toContainText('Tief') }
  await expect(chart.locator('.mark')).toHaveCount(0)
  await find(page, 'DE0005190003'); await expect(page.getByRole('heading', { name: 'Bayerische Motoren Werke' })).toBeVisible(); await expect(page.locator('.big')).toHaveText('80,00 €')
  await expect(chart.getByRole('button', { name: /Max$/ })).toHaveAttribute('aria-pressed', 'true') // Zeitraum bleibt beim Wechsel
  await page.getByRole('group', { name: 'Zuletzt angesehen' }).getByRole('link', { name: 'Apple' }).click(); await expect(page.locator('.big')).toHaveText('220,00 USD')
  await page.reload(); await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible()
  expect(await mine(page, email)).toEqual([])
})
test('Aus dem Chart: Watchlist, Kauf, Bestand mit Kaufmarke, gleicher Chart auf beiden Seiten', async ({ page }) => {
  const email = await login(page); await page.goto('/#/charts/BMW.DE'); await expect(page.locator('.big')).toHaveText('80,00 €')
  await page.getByRole('button', { name: 'Zur Watchlist' }).click(); await expect(page.getByRole('button', { name: 'Von der Watchlist entfernen' })).toBeVisible(); expect(await mine(page, email)).toEqual([{ symbol: 'BMW.DE', watched: true, tx: 0 }])
  await nav(page, 'Watchlist'); await page.locator('.entries').getByRole('link', { name: 'Chart', exact: true }).click(); await expect(page.getByRole('group', { name: 'Watchlist' }).getByRole('link')).toHaveCount(1)
  await page.getByRole('button', { name: 'Kauf erfassen' }).click(); const d = page.getByRole('dialog'); await d.getByLabel('Datum').fill('2026-03-02'); await d.getByLabel('Stück', { exact: true }).fill('3'); await d.getByLabel('Kurs je Stück').fill('78'); await d.getByRole('button', { name: 'Kauf buchen' }).click(); await done(page)
  const both = async () => { const c = page.locator('section[aria-labelledby=kurs]'); await expect(c.locator('.value-line')).toHaveCount(1); return { marks: await c.locator('.mark.buy').count(), legend: await c.locator('.legend').textContent(), ranges: await c.locator('.ranges button').count(), summary: await c.locator('.summary').textContent(), pick: await c.getByRole('button', { name: 'Kursalarm anlegen' }).count() } }
  await expect(page.getByRole('group', { name: 'Depot' }).getByRole('link')).toHaveCount(1); await expect(page.locator('.mark.buy')).toHaveCount(1); const a = await both(); expect(a.legend).toContain('Kaufwert je Stück'); expect(a.marks).toBe(1)
  await page.getByRole('link', { name: 'Bestand und Buchungen' }).click(); await expect(page.getByRole('heading', { name: 'Offene Käufe' })).toBeVisible(); await expect(page.locator('.mark.buy')).toHaveCount(1); expect(await both()).toEqual(a)
})
test('Alarm aus dem Chart für fremde Aktie: Niveau markieren, Mail bei geschlossener App, Protokoll, Bearbeiten, Aufräumen', async ({ page }) => {
  const email = await login(page); await page.goto('/#/watchlist/alarme'); await page.getByLabel('E-Mail-Adresse für Kursalarme').fill(email); await page.getByRole('button', { name: 'Adresse speichern' }).click(); await expect(page.getByRole('button', { name: 'Testmail senden' })).toBeVisible()
  await page.goto('/#/charts/AAPL'); const plot = page.locator('.plot'); await expect(page.locator('.value-line')).toHaveCount(1)
  const box = (await plot.boundingBox())!; await plot.click({ position: { x: box.width / 2, y: box.height - 40 } })
  const menu = page.getByRole('dialog', { name: /^Alarm bei/ }); await expect(menu).toContainText('zum aktuellen Kurs'); await expect(menu).toContainText('kein Auftrag an deine Bank'); await menu.getByRole('group', { name: 'Fällt der Kurs darauf' }).getByRole('button', { name: 'Nur melden' }).click()
  const d = page.getByRole('form', { name: 'Neuer Kursalarm' }), saved = async () => { await d.getByRole('button', { name: 'Alarm speichern' }).click(); await expect(page.locator('.alert-form')).toHaveCount(0) }
  await expect(d.getByLabel('Auslöser')).toHaveValue('below'); await expect(d.getByLabel(/Kursgrenze in USD/)).not.toHaveValue(''); await expect(page.locator('.price-line.picked')).toHaveCount(1); await expect(d).toContainText('kauft oder verkauft nichts')
  await d.getByLabel(/Kursgrenze/).fill('200'); await saved(); await expect(page.locator('.price-line.down.active')).toHaveCount(1)
  expect(await mine(page, email)).toEqual([{ symbol: 'AAPL', watched: false, tx: 0 }])
  await nav(page, 'Watchlist'); await expect(page.locator('.entries')).toHaveCount(0); await nav(page, 'Dashboard'); await expect(page.getByRole('heading', { name: 'Noch keine Buchungen' })).toBeVisible()
  // App geschlossen, nur der Zeitplan ruft den Kursdienst
  await page.goto('about:blank'); const base = 'http://127.0.0.1:54330', key = (await (await page.request.post(base + '/__sql', { data: { sql: 'select key from public.alert_config' } })).json())[0].key
  const run = () => page.request.post(base + '/functions/v1/market', { data: { action: 'check-alerts' }, headers: { 'x-alarm-key': key } })
  await page.request.post(base + '/__mock', { data: { down: true, clearCache: true } }); await run(); await page.request.post(base + '/__mock', { data: { down: false, mailDown: true, price: { AAPL: 199 } } }); await run(); await page.request.post(base + '/__mock', { data: { mailDown: false } }); await run(); await run()
  const mails = (await (await page.request.get(base + '/__mails')).json() as { to: string[]; subject: string; text: string }[]).filter(m => m.to[0] === email); expect(mails).toHaveLength(1); expect(mails[0]!.text).toContain('199,00 USD')
  await page.goto('/#/watchlist/alarme'); await page.getByText('Protokoll der Prüfungen').click(); const log = page.locator('.log')
  for (const t of ['Prüfung nicht möglich: Kein Kurs', 'Ausgelöst bei 199,00', 'Versuch 1 von 5', 'E-Mail gesendet', '1 nicht prüfbar']) await expect(log).toContainText(t)
  await page.getByRole('link', { name: 'Im Chart bearbeiten' }).click(); const e = page.getByRole('form', { name: 'Kursalarm bearbeiten' }); await expect(e.getByLabel(/Kursgrenze/)).toHaveValue('200'); await e.getByLabel('Auslöser').selectOption('above'); await e.getByLabel(/Kursgrenze/).fill('300'); await e.getByRole('button', { name: 'Alarm speichern' }).click(); await expect(page.locator('.alert-form')).toHaveCount(0); await page.getByRole('link', { name: 'Alle Alarme und Protokoll' }).click()
  await expect(page.getByRole('heading', { name: 'Aktiv' })).toBeVisible(); await expect(page.locator('.entries').first()).toContainText('Kurs steigt auf oder über: 300,00 USD')
  await page.locator('.entries').first().getByRole('button', { name: 'Löschen' }).click(); await page.getByRole('button', { name: 'Alarm löschen' }).click(); await done(page); await expect.poll(() => mine(page, email)).toEqual([])
})
test('Keine Kursdaten: klare Meldung statt erfundener Werte', async ({ page }) => {
  await login(page); await page.goto('/#/charts/GIBTSNICHT'); await expect(page.locator('main')).toContainText('liefert die Kursquelle gerade keinen Kurs'); await expect(page.locator('main')).toContainText('keine Kurse verfügbar'); await expect(page.locator('.value-line')).toHaveCount(0); await expect(page.locator('.big')).toHaveCount(0)
  await page.goto('/#/charts/%3Cscript%3E'); await expect(page.locator('main')).toContainText('kein gültiges Börsensymbol')
})
