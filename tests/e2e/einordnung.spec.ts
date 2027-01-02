import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

let n = 0
const mock = (page: Page, data: object) => page.request.post('/__mock', { data })
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()
const fact = (page: Page, label: string) => page.locator('.fact', { has: page.getByText(label, { exact: true }) }).locator('dd').first()
const iso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
const done = (page: Page) => expect(page.getByRole('dialog')).toHaveCount(0)
const goto = async (page: Page, hash: string) => { await page.evaluate(h => { location.hash = '#/' + h }, hash) }
async function login(page: Page) {
  const email = `x${Date.now()}${n++}@test.de`
  await page.goto('/'); await page.getByRole('button', { name: 'Konto anlegen' }).click()
  await page.getByLabel('E-Mail').fill(email); await page.getByRole('textbox', { name: /^Passwort/ }).fill('ein-langes-passwort')
  await page.getByRole('button', { name: 'Konto anlegen' }).click(); await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible()
  return email
}
/** Buchungen direkt in die Datenbank, die Eingabe selbst prüft app.spec.ts */
async function seed(page: Page, email: string, rows: [string, string, string, string, number | null, number][]) {
  for (const [symbol, cur, kind, date, q, v] of rows)
    await sql(page, `with u as (select id from auth.users where email='${email}'), s as (insert into public.securities (user_id,symbol,name,currency) select id,'${symbol}','${symbol} AG','${cur}' from u on conflict (user_id,symbol) do update set name=excluded.name returning id,user_id) insert into public.transactions (id,user_id,security_id,kind,trade_date,quantity,price,amount,currency,fx_rate) select gen_random_uuid(),user_id,id,'${kind}','${date}',${q},${kind === 'dividend' ? null : v},${kind === 'dividend' ? v : null},'${cur}',${cur === 'EUR' ? 1 : 1.1} from s`)
  await page.reload()
}
const noOverflow = async (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: page.url() }).toBeLessThanOrEqual(0)

test.beforeEach(async ({ page }) => {
  await mock(page, { down: false, fxDown: false, mailDown: false, price: {}, clearCache: true }); await sql(page, 'truncate public.alerts'); await sql(page, 'update public.alert_config set last_run = null')
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|interactive-widget|Refused to apply a stylesheet/.test(m.text())) errors.push(m.text()) })
  ;(page as Page & { errors: string[] }).errors = errors
})
test.afterEach(async ({ page }) => { expect((page as Page & { errors: string[] }).errors, 'Fehler in der Browser-Konsole').toEqual([]) })

const open = async (page: Page, h: string, title: string) => { await goto(page, h); await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible() }
const region = (page: Page, id: string) => page.locator(`section[aria-labelledby=${id}]`)

// Kurse im Teststack: BMW 80, SAP 200, EUNL 100, AAPL 220 USD bei 1,1 = 200 EUR
test('Aufteilung nach Branche, Land und Anlageklasse; eigene Angaben bleiben', async ({ page }) => {
  const email = await login(page)
  await seed(page, email, [['BMW.DE', 'EUR', 'buy', iso(30), 10, 70], ['SAP.DE', 'EUR', 'buy', iso(30), 5, 190], ['EUNL.DE', 'EUR', 'buy', iso(30), 22, 90]]) // 800, 1.000, 2.200 = 4.000
  await open(page, 'portfolio', 'Portfolio'); const a = region(page, 'aufteilung'), row = (name: string) => a.locator('.shares li', { has: page.locator('.share-name', { hasText: name }) })
  await a.getByRole('button', { name: 'Branche' }).click(); await expect(row('ETF, gemischt')).toContainText('55,0 %'); await expect(row('Technologie')).toContainText('25,0 %'); await expect(row('Zyklischer Konsum')).toContainText('BMW.DE AG')
  await a.getByRole('button', { name: 'Land' }).click(); await expect(row('nicht zugeordnet')).toContainText('45,0 %'); await expect(row('ETF, gemischt')).toContainText('55,0 %')
  await a.getByRole('button', { name: 'Anlageklasse' }).click(); await expect(row('Aktie')).toContainText('45,0 %')
  await a.getByRole('button', { name: 'Land' }).click(); await row('nicht zugeordnet').getByRole('link', { name: 'SAP.DE AG' }).click()
  const e = region(page, 'einordnung'); await expect(e.getByLabel('Branche').locator('option:checked')).toHaveText('Vorschlag: Technologie'); await expect(e.getByLabel('Land').locator('option:checked')).toHaveText('kein Vorschlag, bitte wählen')
  // Ein angefangener Text darunter geht beim Speichern der Einordnung nicht verloren.
  await page.getByRole('textbox', { name: 'Notiz' }).fill('halb fertig'); await e.getByLabel('Land').selectOption({ label: 'Deutschland' }); await e.getByLabel('Branche').selectOption({ label: 'Industrie' }); await e.getByRole('button', { name: 'Einordnung speichern' }).click()
  await expect(page.getByRole('status')).toContainText('Einordnung gespeichert'); await expect(page.getByRole('textbox', { name: 'Notiz' })).toHaveValue('halb fertig')
  await mock(page, { clearCache: true }); await page.reload(); await expect(e.getByLabel('Branche').locator('option:checked')).toHaveText('Industrie')
  await goto(page, 'portfolio'); await a.getByRole('button', { name: 'Land' }).click(); await expect(row('Deutschland')).toContainText('25,0 %'); await a.getByRole('button', { name: 'Branche' }).click(); await expect(row('Industrie')).toContainText('SAP.DE AG')
  expect(await sql(page, `select symbol, sector, country, asset_class from public.securities where symbol = 'SAP.DE' and user_id = (select id from auth.users where email = '${email}')`)).toEqual([{ symbol: 'SAP.DE', sector: 'Industrials', country: 'DE', asset_class: null }])
})

test('Zielgewichte: Abweichung und Verteilung ohne Verkäufe', async ({ page }) => {
  const email = await login(page)
  // BMW 800, SAP 1.000, EUNL 2.200 = 4.000. Ziele 40 / 40 / 20 %. Mit 1.000 neu: Soll 2.000 / 2.000 / 1.000, es fehlen 1.200 / 1.000 / 0. Kürzung je 600: 600 und 400.
  await seed(page, email, [['BMW.DE', 'EUR', 'buy', iso(30), 10, 70], ['SAP.DE', 'EUR', 'buy', iso(30), 5, 190], ['EUNL.DE', 'EUR', 'buy', iso(30), 22, 90]])
  await open(page, 'portfolio', 'Portfolio'); const z = region(page, 'zielgewichte'), row = (s: string) => z.locator('.targets li', { hasText: s }); await z.getByRole('button', { name: 'Ziele festlegen' }).click()
  const d = page.getByRole('dialog'); await d.getByLabel('BMW.DE AG').fill('40'); await d.getByLabel('SAP.DE AG').fill('50'); await d.getByLabel('EUNL.DE AG').fill('20'); await expect(d.getByRole('status')).toContainText('110 %, höchstens 100 %'); await expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled()
  await d.getByLabel('SAP.DE AG').fill('abc'); await expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled(); await d.getByLabel('SAP.DE AG').fill('40'); await d.getByRole('button', { name: 'Speichern' }).click(); await done(page)
  await expect(row('BMW.DE')).toContainText('20,0 % Ziel 40 %'); await expect(row('BMW.DE')).toContainText('20,0 Prozentpunkte unter dem Ziel'); await expect(row('EUNL.DE')).toContainText('35,0 Prozentpunkte über dem Ziel')
  await z.getByLabel('Betrag in EUR').fill('1.000,00'); await z.getByLabel('Nur ganze Stücke').uncheck(); await expect(row('BMW.DE')).toContainText('600,00 € für etwa 7,5 Stück, danach 28,0 %'); await expect(row('SAP.DE')).toContainText('400,00 € für etwa 2 Stück, danach 28,0 %'); await expect(row('EUNL.DE').locator('.add-money')).toHaveCount(0)
  // Ganze Stücke: BMW 7 = 560, SAP 2 = 400, 40 bleiben
  await z.getByLabel('Nur ganze Stücke').check(); await expect(row('BMW.DE')).toContainText('560,00 € für 7 Stück'); await expect(z.getByRole('status')).toContainText('Übrig bleiben 40,00 €'); await expect(z).toContainText('Rechenhilfe, keine Empfehlung')
  await page.setViewportSize({ width: 320, height: 640 }); await noOverflow(page); await z.getByRole('button', { name: 'Ziele ändern' }).click(); await expect(d.getByRole('button', { name: 'Speichern' })).toBeInViewport(); await page.keyboard.press('Escape'); await done(page)
  // nichts gebucht
  expect((await sql(page, `select count(*)::int n from public.transactions where user_id = (select id from auth.users where email = '${email}')`))[0].n).toBe(3)
  await mock(page, { down: true, clearCache: true }); await page.reload(); await expect(z).toContainText('Für mindestens eine Position fehlt der Kurs')
})

test('Risikokennzahlen folgen dem gewählten Zeitraum', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['BMW.DE', 'EUR', 'buy', iso(400), 10, 70]]); await page.goto('/#/auswertung/performance'); await page.reload()
  const v = region(page, 'markt'); await expect(v.getByText('Risiko im Zeitraum')).toBeVisible(); await expect(fact(page, 'Größter Rückgang')).toContainText(/^−\d+,\d\d\s%$/); await expect(fact(page, 'Schwankung pro Jahr')).toContainText(/^\d+,\d\s%$/); await expect(fact(page, 'Bester Monat')).toContainText(/\d{4}$/)
  await v.getByRole('button', { name: '1M', exact: true }).click(); await expect(fact(page, 'Bester Monat')).toHaveText('noch nicht genug Daten'); await expect(v).toContainText('mindestens 20 Handelstage und zwei volle Kalendermonate')
  await v.getByText('Risiko im Zeitraum').click(); await expect(page.getByText('Größter Rückgang')).toBeHidden(); await expect.poll(() => page.evaluate(() => Object.values(localStorage).includes('0'))).toBe(true); await page.reload(); await expect(v.getByText('Risiko im Zeitraum')).toBeVisible(); await expect(page.getByText('Größter Rückgang')).toBeHidden()
})

test('Junges Depot: noch nicht genug Daten', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['BMW.DE', 'EUR', 'buy', iso(12), 10, 70]]); await page.goto('/#/auswertung/performance'); await page.reload()
  for (const l of ['Größter Rückgang', 'Schwankung pro Jahr', 'Bester Monat', 'Schlechtester Monat']) await expect(fact(page, l)).toHaveText('noch nicht genug Daten')
})

test('Vor dem Einspielen in Supabase läuft alles Bisherige weiter, mit Hinweis statt Fehler', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['BMW.DE', 'EUR', 'buy', iso(30), 10, 70]]); await sql(page, `insert into public.depots (user_id, name) select id, 'Zweites' from auth.users where email = '${email}'`)
  await page.route('**/functions/v1/market', r => (r.request().postData()?.includes('"profile"') ? r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"Unbekannte Aktion"}' }) : r.continue()))
  await sql(page, 'alter table public.securities drop column sector, drop column country, drop column asset_class, drop column target_weight')
  try {
    await page.reload(); await open(page, 'portfolio', 'Portfolio'); await expect(page.getByLabel('Depot', { exact: true })).toContainText('Zweites'); await expect(region(page, 'positionen')).toContainText('800,00 €')
    await expect(region(page, 'zielgewichte')).toContainText('einmal die Datenbank erweitern'); await region(page, 'aufteilung').getByRole('button', { name: 'Branche' }).click(); await expect(region(page, 'aufteilung')).toContainText('sobald der Betreiber den Kursdienst „market“ aktualisiert'); await expect(region(page, 'aufteilung')).toContainText('nicht zugeordnet')
    await region(page, 'aufteilung').getByRole('link', { name: 'BMW.DE AG' }).click(); await expect(region(page, 'einordnung')).toContainText('einmal die Datenbank erweitern'); await page.getByRole('textbox', { name: 'Notiz' }).fill('geht'); await page.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(page.getByRole('status')).toContainText('gespeichert')
  } finally { await page.request.post('/__sql', { data: { sql: readFileSync('supabase/migrations/20261228300000_einordnung.sql', 'utf8') } }) }
})
