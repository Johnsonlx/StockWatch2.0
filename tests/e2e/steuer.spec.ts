import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

let n = 0
const mock = (page: Page, data: object) => page.request.post('/__mock', { data })
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()
const fact = (page: Page, label: string) => page.locator('.fact', { has: page.getByText(label, { exact: true }) }).locator('dd').first()
const iso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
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

// Kurse im Teststack: BMW 80, SAP 200 (Ausschüttung 4 EUR vor 100 Tagen), EUNL 100 (ETF)
const Y = new Date().getFullYear()
test('Verlusttöpfe: Übertrag, Teilfreistellung, Werte der Bank haben Vorrang', async ({ page }) => {
  const email = await login(page)
  // Vorjahr: BMW-Verlust 300. Dieses Jahr: SAP-Gewinn 500, ETF-Gewinn 1.000. Ohne Fondsart: 500 - 300 + 1.000 = 1.200, mit 30 %: 200 + 700 = 900
  await seed(page, email, [['BMW.DE', 'EUR', 'buy', `${Y - 1}-01-07`, 10, 80], ['BMW.DE', 'EUR', 'sell', `${Y - 1}-02-04`, 10, 50], ['SAP.DE', 'EUR', 'buy', `${Y - 1}-01-07`, 10, 100], ['SAP.DE', 'EUR', 'sell', `${Y}-01-02`, 5, 200], ['EUNL.DE', 'EUR', 'buy', `${Y - 1}-01-07`, 20, 50], ['EUNL.DE', 'EUR', 'sell', `${Y}-01-02`, 10, 150]])
  await open(page, 'auswertung/freibetrag', 'Sparer-Pauschbetrag'); await expect(page.locator('.notice', { hasText: 'Fondsart fehlt' })).toContainText('EUNL.DE AG'); await expect(fact(page, 'Erfasste Erträge')).toHaveText('1.200,00 €'); await expect(region(page, 'wie')).toContainText(`Aktienverluste aus ${Y - 1}−300,00 €`)
  await page.getByRole('link', { name: 'EUNL.DE AG' }).click(); const e = region(page, 'einordnung'); await expect(e.getByLabel('Für die Steuer').locator('option:checked')).toHaveText('Vorgabe: Fonds ohne Teilfreistellung')
  await e.getByLabel('Für die Steuer').selectOption({ label: 'Aktienfonds oder Aktien-ETF' }); await e.getByRole('button', { name: 'Einordnung speichern' }).click(); await expect(page.getByRole('status')).toContainText('gespeichert')
  await open(page, 'auswertung/freibetrag', 'Sparer-Pauschbetrag'); await expect(fact(page, 'Erfasste Erträge')).toHaveText('900,00 €'); await expect(page.locator('.big')).toHaveText('100,00 €'); await expect(region(page, 'wie')).toContainText('Durch die Teilfreistellung nicht angesetzt: 300,00 €')
  await page.getByLabel('Jahr', { exact: true }).selectOption(String(Y - 1)); await expect(region(page, 'toepfe')).toContainText('Aktien300,00 €')
  await page.getByLabel('Verlusttopf Aktien laut Bank in EUR').fill('-5'); await page.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(page.locator('.toasts')).toContainText('Bitte die Beträge prüfen')
  await page.getByLabel('Verlusttopf Aktien laut Bank in EUR').fill('100'); await page.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(region(page, 'toepfe')).toContainText('laut Bank; nach StockWatch 300,00 €')
  await page.getByLabel('Jahr', { exact: true }).selectOption(String(Y)); await expect(fact(page, 'Erfasste Erträge')).toHaveText('1.100,00 €'); await expect(page.locator('.big')).toHaveText('0,00 €')
  await page.reload(); await expect(fact(page, 'Erfasste Erträge')).toHaveText('1.100,00 €'); await expect(region(page, 'quellen').getByRole('link', { name: /2 BvL 3\/21/ })).toHaveAttribute('href', /bundesverfassungsgericht/)
})

test('Jahresbericht: Summen wie auf den anderen Seiten, Druck ohne Bedienelemente, hell in jedem Design', async ({ page }) => {
  const email = await login(page)
  await seed(page, email, [['BMW.DE', 'EUR', 'buy', `${Y - 1}-01-07`, 10, 70], ['BMW.DE', 'EUR', 'sell', `${Y - 1}-06-04`, 4, 90], ['SAP.DE', 'EUR', 'buy', `${Y - 1}-01-07`, 10, 100], ['SAP.DE', 'EUR', 'dividend', `${Y - 1}-05-12`, null, 40]])
  await sql(page, `update public.transactions set fee = 1.5, tax = case when kind = 'dividend' then 10 else 0 end where user_id = (select id from auth.users where email = '${email}')`); await page.reload()
  await goto(page, 'auswertung'); await page.getByLabel('Zeitraum').selectOption(String(Y - 1)); const trades = await page.locator('.big').innerText()
  await goto(page, 'auswertung/dividenden'); await page.getByLabel('Zeitraum').selectOption(String(Y - 1)); const net = await fact(page, 'Netto').innerText()
  await goto(page, 'auswertung/bericht'); await page.getByLabel('Jahr', { exact: true }).selectOption(String(Y - 1)); await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Jahresbericht ${Y - 1}`)
  await expect(region(page, 'jb-verk').locator('tfoot')).toContainText(trades); await expect(region(page, 'jb-div').locator('tfoot')).toContainText('38,50 €'); await expect(region(page, 'jb-div').locator('tfoot')).toContainText(net)
  await expect(region(page, 'jb-geb')).toContainText('Gebühren zusammen6,00 €'); await expect(region(page, 'jb-geb')).toContainText('Steuern zusammen10,00 €'); await expect(fact(page, 'Zu Beginn')).toHaveText('0,00 €'); await expect(fact(page, 'Am Ende')).toHaveText(/\d\s€$/)
  await page.evaluate(() => { (window as unknown as { printed: string }).printed = ''; window.print = () => { (window as unknown as { printed: string }).printed = document.title; window.dispatchEvent(new Event('afterprint')) } })
  await page.getByRole('button', { name: 'Drucken oder als PDF sichern' }).click(); expect(await page.evaluate(() => [(window as unknown as { printed: string }).printed, document.title])).toEqual([`StockWatch Jahresbericht ${Y - 1}`, 'StockWatch'])
  for (const look of ['Hell', 'Alternativ', 'Dunkel']) {
    await page.emulateMedia({ media: 'screen' }); await page.getByRole('radio', { name: look }).click(); await page.emulateMedia({ media: 'print' })
    for (const s of ['.top', '.subnav', 'main button', '.no-print']) await expect(page.locator(s).first(), s).toBeHidden()
    expect(await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('h1')!).color]), look).toEqual(['rgb(255, 255, 255)', 'rgb(17, 24, 39)']); await expect(region(page, 'jb-verk')).toBeVisible()
  }
})

test('Dividendenvorschau und Termine sind als Schätzung erkennbar', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', iso(20), 10, 100], ['BMW.DE', 'EUR', 'buy', iso(20), 1, 70]])
  await goto(page, 'auswertung/dividenden'); const v = region(page, 'vorschau'); await expect(v).toContainText('Schätzung'); await expect(v.locator('.estimate')).toHaveText('rund 40 €') // 10 x 4 €, obwohl der Kauf erst nach der Ausschüttung war
  const t = region(page, 'termine'); await expect(t.locator('li')).toHaveCount(1); await expect(t.locator('li')).toContainText(/um den \d\d\.\d\d\.\d{4} Ex-Tag Schätzung/); await expect(t.locator('li')).toContainText('4,00 € je Aktie, zusammen 40,00 €'); await expect(t).toContainText('brauchen einen eigenen, kostenlosen Finnhub-Schlüssel')
  await page.setViewportSize({ width: 320, height: 640 }); await noOverflow(page); await page.getByRole('button', { name: 'Beträge ausblenden' }).click(); await expect(v.locator('.estimate')).toHaveText('rund •••••• €'); await expect(t).not.toContainText('40,00')
})

test('Vor dem Einspielen in Supabase: Freibetrag, Bericht und Vorschau laufen, Speichern geht', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', iso(30), 10, 70]])
  await page.route('**/functions/v1/market', r => (r.request().postData()?.includes('"earnings"') ? r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"Unbekannte Aktion"}' }) : r.continue()))
  await sql(page, 'alter table public.securities drop column tax_class'); await sql(page, 'alter table public.tax_years drop column bank_loss_shares, drop column bank_loss_other')
  try {
    await page.reload(); await open(page, 'auswertung/freibetrag', 'Sparer-Pauschbetrag'); await expect(page.getByText('sobald die Datenbank für Version 5.7 erweitert ist')).toBeVisible(); await page.getByLabel('Laut Bank ausgeschöpft in EUR').fill('250'); await page.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(page.locator('.big')).toHaveText('750,00 €')
    await goto(page, 'auswertung/dividenden'); await expect(region(page, 'termine')).toContainText('sobald der Kursdienst „market“ in Supabase aktualisiert ist'); await goto(page, 'portfolio'); await expect(region(page, 'zielgewichte').getByRole('button', { name: 'Ziele festlegen' })).toBeVisible()
    await page.getByRole('link', { name: 'SAP.DE AG' }).first().click(); await expect(region(page, 'einordnung').getByLabel('Branche')).toBeVisible(); await expect(page.getByLabel('Für die Steuer')).toHaveCount(0)
  } finally { await page.request.post('/__sql', { data: { sql: readFileSync('supabase/migrations/20261228400000_steuer.sql', 'utf8') } }) }
})
