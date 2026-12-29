import { expect, test, type Page } from '@playwright/test'

let n = 0
const mock = (page: Page, data: object) => page.request.post('/__mock', { data })
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()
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

const META: [string, string, string, string, number | null, number][] = [['SAP.DE', 'EUR', 'buy', '2025-01-06', 10, 100], ['SAP.DE', 'EUR', 'buy', '2025-02-03', 10, 150], ['SAP.DE', 'EUR', 'sell', '2025-03-03', 6, 180], ['SAP.DE', 'EUR', 'sell', '2025-04-07', 8, 200]]
const codeFor = async (page: Page, secret: string) => (await (await page.request.get(`/__code?secret=${secret}`)).json()).code as string
const enter = async (page: Page, secret: string) => { await page.getByLabel('Code', { exact: true }).fill(await codeFor(page, secret)); await page.getByRole('button', { name: 'Anmelden' }).click(); await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible() }
const signIn = async (page: Page, email: string) => { await page.getByLabel('E-Mail').fill(email); await page.getByLabel('Passwort', { exact: true }).fill('ein-langes-passwort'); await page.getByRole('button', { name: 'Anmelden' }).click() }

// Verkauf 1: 6*(180-100)=480 (80 %). Verkauf 2: 8*200 - (4*100+4*150) = 600 (60 %). Ohne Verkauf 1: 8*(200-100)=800.
test('Buchungen zeigen das Ergebnis je Verkauf wie Trades und Aktienseite; Löschen zeigt vorher die Folgen', async ({ page }) => {
  const email = await login(page); await seed(page, email, META); await goto(page, 'buchungen')
  const row = (d: string) => page.locator('.entries').first().locator('li', { hasText: d })
  await expect(row('07.04.2025').locator('.r')).toContainText('+600,00 € +60,0'); await expect(row('03.03.2025').locator('.r')).toContainText('+480,00 € +80,0'); await expect(row('06.01.2025').locator('.r')).not.toContainText('Ergebnis')
  const both = async () => (await page.locator('main').innerText()).replace(/\s+/g, ' ')
  await goto(page, 'auswertung/trades'); await expect(page.locator('main')).toContainText('+600,00 €'); await expect(page.locator('main')).not.toContainText('Wird geladen'); expect(await both()).toContain('+480,00 €')
  await goto(page, 'portfolio'); await page.getByRole('link', { name: /SAP/ }).first().click(); await expect(page.locator('main')).toContainText('+600,00 €'); expect(await both()).toContain('+480,00 €')
  await goto(page, 'buchungen'); await row('03.03.2025').getByRole('button', { name: 'Löschen' }).click(); const dlg = page.getByRole('dialog')
  await expect(dlg).toContainText('Bestand danach: 12 Stück'); await expect(dlg).toContainText('entfällt: +480,00 €'); await expect(dlg.locator('tbody tr')).toHaveText(['07.04.2025+600,00 €+800,00 €'])
  await dlg.getByRole('button', { name: 'Buchung löschen' }).click(); await done(page); await expect(row('07.04.2025').locator('.r')).toContainText('+800,00 €')
})

test('Anmeldung in zwei Schritten: einrichten, anmelden, zweites Gerät, entfernen', async ({ page, browser }) => {
  const email = await login(page); await seed(page, email, META)
  // zweites Gerät ist schon angemeldet, bevor der Code eingerichtet wird
  const other = await (await browser.newContext({ baseURL: 'http://127.0.0.1:54330', locale: 'de-DE' })).newPage(); await other.goto('/'); await signIn(other, email); await expect(other.locator('.big')).toBeVisible()

  await goto(page, 'einstellungen'); const sec = page.locator('section', { has: page.getByRole('heading', { name: 'Anmeldung in zwei Schritten' }) }); await expect(sec).toContainText('Ausgeschaltet')
  await sec.getByRole('button', { name: 'Code einrichten' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Abbrechen' }).click(); await done(page); await expect(sec).toContainText('Ausgeschaltet') // Abbruch sperrt niemanden aus
  await sec.getByRole('button', { name: 'Code einrichten' }).click(); await expect(page.getByRole('img', { name: /QR-Code/ })).toBeVisible(); const secret = await page.locator('.secret-key').innerText()
  const on = page.getByRole('button', { name: 'Einschalten' }); await page.getByLabel('Code aus der App').fill('000000'); await expect(on).toBeDisabled(); await page.getByLabel('Ich habe den Schlüssel aufbewahrt').check(); await on.click(); await expect(page.getByRole('dialog')).toContainText('Der Code stimmt nicht')
  await page.getByLabel('Code aus der App').fill(await codeFor(page, secret)); await on.click(); await done(page); await expect(sec).toContainText('Eingeschaltet')

  // Das andere Gerät zeigt kein leeres Depot, sondern fragt nach dem Code
  await other.reload(); await expect(other.getByRole('heading', { name: 'Code eingeben' })).toBeVisible(); await expect(other.getByText('Noch keine Buchungen')).toHaveCount(0); await enter(other, secret); await expect(other.locator('.big')).toBeVisible()

  // Neue Anmeldung: Passwort allein reicht nicht, auch nicht nach dem Neuladen
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click(); await signIn(page, email); await expect(page.getByRole('heading', { name: 'Code eingeben' })).toBeVisible(); await page.reload(); await expect(page.getByRole('heading', { name: 'Code eingeben' })).toBeVisible()
  // Direkt an der Oberfläche vorbei: die Datenbank gibt nichts heraus, der Kursdienst auch nicht
  const direct = await page.evaluate(async () => { const t = JSON.parse(Object.entries(localStorage).find(([k]) => k.includes('auth-token'))![1]).access_token, h = { apikey: 'sb_publishable_test', authorization: `Bearer ${t}`, 'content-type': 'application/json' }
    return [await (await fetch('/rest/v1/transactions?select=id', { headers: h })).json(), (await fetch('/functions/v1/market', { method: 'POST', headers: h, body: '{"action":"quotes","symbols":["SAP.DE"]}' })).status] })
  expect(direct).toEqual([[], 403])
  await page.getByLabel('Code', { exact: true }).fill('000000'); await page.getByRole('button', { name: 'Anmelden' }).click(); await expect(page.getByRole('alert')).toContainText('Der Code stimmt nicht')
  await enter(page, secret); await goto(page, ''); await expect(page.locator('.big')).toContainText('€')

  // zweite App, dann beide entfernen
  await goto(page, 'einstellungen'); await sec.getByRole('button', { name: 'Zweites Gerät einrichten' }).click(); const second = await page.locator('.secret-key').innerText(); await page.getByLabel('Ich habe den Schlüssel aufbewahrt').check(); await page.getByLabel('Code aus der App').fill(await codeFor(page, second)); await on.click(); await done(page); await expect(sec.locator('li')).toHaveCount(2)
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click(); await signIn(page, email); await expect(page.getByRole('heading', { name: 'Code eingeben' })).toBeVisible(); await enter(page, second); await goto(page, 'einstellungen')
  for (const left of [1, 0]) { await sec.getByRole('button', { name: 'Entfernen' }).first().click(); await page.getByRole('dialog').getByRole('button', { name: 'Entfernen' }).click(); await done(page); await expect(sec.locator('li')).toHaveCount(left) }
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click(); await signIn(page, email); await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible(); await expect(page.locator('h1')).toHaveCount(1)
  await other.context().close()
})

test('Automatische Sicherung: Liste, Vorschau, Wiederherstellen, Herunterladen und monatliche Erinnerung', async ({ page }) => {
  const email = await login(page); await seed(page, email, META); await sql(page, 'select public.weekly_backup()')
  await sql(page, `delete from public.transactions t using auth.users u where u.id=t.user_id and u.email='${email}' and kind='sell' and trade_date='2025-03-03'`); await sql(page, `update public.transactions t set price=111 from auth.users u where u.id=t.user_id and u.email='${email}' and trade_date='2025-01-06'`); await page.reload()
  await goto(page, 'einstellungen'); const sec = page.locator('section', { has: page.getByRole('heading', { name: 'Sicherung', exact: true }) })
  await expect(sec).toContainText('4 Buchungen, 1 Aktie'); await expect(sec).toContainText('noch nie')
  await sec.locator('li').getByRole('button', { name: 'Wiederherstellen' }).click(); const dlg = page.getByRole('dialog'); await expect(dlg).toContainText('1 Buchung. Schon vorhanden: 3 Buchungen.'); await expect(dlg).toContainText('03.03.2025: Verkauf SAP.DE'); await expect(dlg).toContainText('Eine Buchung wurde seit der Sicherung geändert'); await expect(dlg).toContainText('06.01.2025: Kauf SAP.DE')
  await dlg.getByRole('button', { name: 'Fehlendes ergänzen' }).click(); await done(page); await goto(page, 'buchungen'); await expect(page.locator('.entries').first().locator('li')).toHaveCount(4); await expect(page.locator('main')).toContainText('111,00 €')
  // Erinnerung erst nach 30 Tagen, Herunterladen beendet sie
  await goto(page, ''); await expect(page.locator('.big')).toBeVisible(); await expect(page.getByText('noch keine Sicherung heruntergeladen')).toHaveCount(0)
  await sql(page, `alter table public.transactions disable trigger touch`); await sql(page, `update public.transactions t set created_at=t.created_at - interval '31 days' from auth.users u where u.id=t.user_id and u.email='${email}'`); await sql(page, `update public.transactions t set updated_at=now() from auth.users u where u.id=t.user_id and u.email='${email}'`); await sql(page, `alter table public.transactions enable trigger touch`); await page.reload()
  await expect(page.getByText('noch keine Sicherung heruntergeladen')).toBeVisible(); await noOverflow(page)
  const dl = page.waitForEvent('download'); await page.getByRole('button', { name: 'Jetzt herunterladen' }).click(); expect((await dl).suggestedFilename()).toMatch(/^stockwatch-sicherung-.*json$/); await expect(page.getByText('noch keine Sicherung heruntergeladen')).toHaveCount(0)
  await sql(page, `update public.user_settings s set prefs=prefs||'{"backupFile":"2025-01-01"}' from auth.users u where u.id=s.user_id and u.email='${email}'`); await page.reload(); await page.getByRole('button', { name: 'In einem Monat erinnern' }).click(); await expect(page.getByText('Deine letzte heruntergeladene Sicherung')).toHaveCount(0); await page.reload(); await expect(page.locator('.big')).toBeVisible(); await expect(page.getByText('Deine letzte heruntergeladene Sicherung')).toHaveCount(0)
})

test('Kursquellen: Zustand mit letztem Abruf und Fehler; bei Ausfall bleibt der letzte Kurs mit Datum', async ({ page }) => {
  const email = await login(page); await seed(page, email, META); await expect(page.locator('.big')).toHaveText(/€/)
  await goto(page, 'einstellungen'); const li = (n: string) => page.locator('section', { has: page.getByRole('heading', { name: 'Kursquellen' }) }).locator('li', { hasText: n })
  await expect(li('Yahoo')).toContainText('In Ordnung'); await expect(li('Yahoo')).toContainText('Letzter Abruf')
  await mock(page, { down: true }); await sql(page, `update public.market_cache set fetched_at = now() - interval '2 days'`); await page.reload(); await expect(li('Yahoo')).toContainText('Gestört', { timeout: 15_000 }); await expect(li('Yahoo')).toContainText('HTTP 503')
  await goto(page, ''); await expect(page.locator('.big')).toHaveText('1.200,00 €'); await expect(page.locator('main')).toContainText('letzter bekannter Stand bei: SAP.DE')
  expect(JSON.stringify(await sql(page, 'select * from public.source_status'))).not.toContain('SAP')
  await mock(page, { down: false }); await sql(page, `update public.market_cache set fetched_at = now() - interval '2 days'`); await page.reload(); await expect(page.locator('main')).not.toContainText('letzter bekannter Stand'); await goto(page, 'einstellungen'); await expect(li('Yahoo')).toContainText('In Ordnung', { timeout: 15_000 })
})
