import { expect, test, type Page } from '@playwright/test'

const demo = async (page: Page) => { await page.goto('/'); await page.getByRole('button', { name: 'Demo ansehen' }).click(); await expect(page.locator('.big')).toContainText('€') }

test('Nachrichten: Zahl in der Kopfleiste, drei auf dem Dashboard, nach dem Öffnen gelesen', async ({ page }) => {
  await demo(page); const sign = page.locator('.inbox-link'); await expect(sign).toHaveAccessibleName('Nachrichten, 1 ungelesen')
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'Aus deinem Depot', exact: true }) }); await expect(card.getByRole('listitem')).toHaveCount(3)
  await sign.click(); await expect(page.getByRole('heading', { level: 1, name: 'Nachrichten' })).toBeVisible(); await expect(page).toHaveTitle('Ereignisse im Depot – StockWatch')
  const fresh = page.locator('.inbox li.new'); await expect(fresh).toHaveCount(1); await expect(fresh).toContainText('Dein Kursalarm hat ausgelöst.'); await expect(fresh).toContainText('Neu'); await expect(sign).toHaveAccessibleName('Nachrichten')
  await page.reload(); await page.getByRole('button', { name: 'Demo ansehen' }).click(); await expect(page.locator('.inbox li').first()).toBeVisible(); await expect(page.locator('.inbox li.new')).toHaveCount(0)
  await page.getByRole('link', { name: /Dein Kursalarm hat ausgelöst/ }).click(); await expect(page).toHaveURL(/#\/charts\/FJRB/)
})
test('Nachrichten: ausgeblendete Beträge bleiben verborgen; am Handy passt die Kopfleiste', async ({ page }) => {
  await demo(page); await page.getByRole('button', { name: 'Beträge ausblenden' }).click(); await page.locator('.inbox-link').click(); const d = page.locator('.inbox li', { hasText: 'Dividende von' }).first(); await expect(d).toBeVisible(); await expect(d).not.toContainText(/\d+,\d\d/)
  for (const width of [320, 390, 430]) { await page.setViewportSize({ width, height: 800 }); expect((await page.getByRole('button', { name: 'Buchung erfassen' }).boundingBox())!.width).toBeGreaterThanOrEqual(42); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0) }
})
test('Hilfe: Die offene Frage hebt sich in jedem Design von ihrer Antwort ab', async ({ page }) => {
  await page.goto('/#/hilfe'); await page.getByText('Wie fange ich an?').click(); const look = (s: string) => page.locator('details[open]').locator(s).first().evaluate(e => { const c = getComputedStyle(e); return { weight: Number(c.fontWeight), color: c.color, back: c.backgroundColor } })
  for (const t of ['light', 'alt', 'dark', 'blue']) { await page.evaluate(x => { document.documentElement.dataset.theme = x }, t); await page.waitForTimeout(350); const q = await look('summary'), a = await look('.answer p'); expect(q.weight - a.weight, t).toBeGreaterThanOrEqual(200); expect(q.color, t).not.toBe(a.color); expect(q.back, t).not.toBe(a.back) }
})

// ---------- Aktien-News über den echten Kursdienst, der Anbieter ist nachgebildet ----------
const sql = (page: Page, q: string) => page.request.post('/__sql', { data: { sql: q } })
async function withStocks(page: Page) {
  await page.request.post('/__mock', { data: { down: false, fxDown: false, price: {}, clearCache: true } })
  const email = `news${Date.now()}@test.de`; await page.goto('/'); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await page.getByLabel('E-Mail').fill(email); await page.getByRole('textbox', { name: /^Passwort/ }).fill('ein-langes-passwort'); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible()
  for (const [s, n] of [['SAP.DE', 'SAP'], ['AAPL', 'Apple']]) await sql(page, `insert into public.securities (user_id,symbol,name,currency,watched) select id,'${s}','${n}','EUR',true from auth.users where email='${email}'`)
  await page.goto('/#/nachrichten'); await page.reload()
}
test('Aktien-News: nur passende Meldungen mit Quelle, Zeit und sicherem Link; nach Aktie filtern; auch im Chart', async ({ page }) => {
  await withStocks(page); const rows = page.locator('.news li'); await expect(rows).toHaveCount(2); await expect(page.locator('main')).not.toContainText('Ganz andere Firma')
  await expect(rows.first()).toContainText('SAP'); await expect(rows.first()).toContainText('Testblatt'); const a = rows.first().getByRole('link', { name: 'SAP hebt die Prognose an' }); await expect(a).toHaveAttribute('href', 'https://news.example/2'); await expect(a).toHaveAttribute('rel', 'noopener noreferrer'); await expect(a).toHaveAttribute('target', '_blank')
  await expect(page.getByText(/^Abgerufen \d\d\.\d\d\.\d{4}, \d\d:\d\d/)).toBeVisible(); const again = page.waitForRequest(r => !!r.postData()?.includes('"fresh":true')); await page.getByRole('button', { name: 'Jetzt aktualisieren' }).click(); await again
  await page.getByLabel('Aktie', { exact: true }).selectOption('AAPL'); await expect(rows).toHaveCount(1); await expect(rows).toContainText('Apple stellt Geräte vor')
  await page.goto('/#/charts/SAP.DE'); await expect(page.locator('section', { has: page.getByRole('heading', { name: 'News', exact: true }) }).getByRole('listitem')).toHaveCount(1)
})
test('Aktien-News: Ausfall der Quelle und alter Kursdienst werden gesagt, nichts wird erfunden', async ({ page }) => {
  await withStocks(page); await expect(page.locator('.news li')).toHaveCount(2)
  await page.request.post('/__mock', { data: { down: true, clearCache: true } }); await page.reload(); await expect(page.getByText('Die Quelle für News ist gerade nicht erreichbar.')).toBeVisible({ timeout: 20_000 }); await expect(page.locator('.news li')).toHaveCount(0)
  await page.request.post('/__mock', { data: { down: false, clearCache: true } })
  await page.route('**/functions/v1/market', r => (r.request().postData()?.includes('"news"') ? r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"Unbekannte Aktion"}' }) : r.continue())); await page.reload(); await expect(page.getByText('sobald der Betreiber die Funktion „market“ in Supabase aktualisiert hat')).toBeVisible()
})
test('Aktien-News auf dem Dashboard: vier neueste mit Link zu allen', async ({ page }) => {
  await demo(page); const card = page.locator('section', { has: page.getByRole('heading', { name: 'News zu deinen Aktien' }) }); await expect(card.getByRole('listitem')).toHaveCount(4); await card.getByRole('link', { name: 'Alle News' }).click(); await expect(page.getByRole('navigation', { name: 'Nachrichten' }).getByRole('link', { name: 'Aktien-News' })).toHaveAttribute('aria-current', 'page')
})
