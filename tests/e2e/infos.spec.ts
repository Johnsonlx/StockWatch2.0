/** 5.13: Fußbereich, Impressum, Datenschutz, Einladungscode, Suchmaschinen */
import { expect, test, type Page } from '@playwright/test'

let n = 0
const mock = (page: Page, data: object) => page.request.post('/__mock', { data })
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()
const nav = (page: Page) => page.getByRole('navigation', { name: 'Hauptnavigation' })
async function signUp(page: Page, code?: string) {
  await page.goto('/'); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await page.getByLabel('E-Mail').fill(`i${Date.now()}${n++}@test.de`); await page.getByRole('textbox', { name: /^Passwort/ }).fill('ein-langes-passwort')
  if (code !== undefined) await page.getByLabel('Einladungscode').fill(code); await page.getByRole('button', { name: 'Konto anlegen' }).click()
}
test.beforeEach(async ({ page }) => { await mock(page, { cut: false, invite: false, down: false, fxDown: false, price: {}, clearCache: true }) })
test.afterEach(async ({ page }) => { await mock(page, { invite: false }) })

test('Suchmaschinen sollen die Seite nicht aufnehmen', async ({ page }) => {
  await page.goto('/'); await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/)
})

test('Impressum, Datenschutz, Hinweise und Hilfe ohne Anmeldung, auf 320 px ohne Überlauf', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 }); await page.goto('/')
  for (const [link, title, text] of [['Impressum', 'Impressum', 'Erika Beispiel'], ['Datenschutz', 'Datenschutz', 'erika@example.org'], ['Nutzungshinweise', 'Nutzungshinweise', 'keine Steuerberatung'], ['Hilfe und häufige Fragen', 'Hilfe und häufige Fragen', 'Wie fange ich an?']] as const) {
    await page.getByRole('navigation', { name: 'Informationen' }).getByRole('link', { name: link }).click(); await expect(page.getByRole('heading', { level: 1 })).toHaveText(title); await expect(page.locator('main')).toContainText(text)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), title).toBeLessThanOrEqual(0)
  }
  await page.getByRole('link', { name: 'Zurück zur Anmeldung' }).click(); await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible()
})

test('Konto nur mit gültigem Einladungscode', async ({ page }) => {
  await mock(page, { invite: true }); const code = (await sql(page, `select public.new_invite(1, 30, 'Test') c`) as { c: string }[])[0]!.c
  await signUp(page); await expect(page.getByRole('alert')).toContainText('Einladungscode fehlt'); await expect(nav(page)).toHaveCount(0)
  await page.getByLabel('Einladungscode').fill('AAAA-BBBB-CCCC'); await expect(page.getByRole('alert')).toHaveCount(0); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await expect(page.getByRole('alert')).toContainText('stimmt nicht')
  await page.getByLabel('Einladungscode').fill(code.toLowerCase()); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await expect(nav(page)).toBeVisible()
  await page.goto('/#/einstellungen'); await page.getByRole('button', { name: 'Abmelden', exact: true }).click(); await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible(); await signUp(page, code); await expect(page.getByRole('alert')).toContainText('abgelaufen') // schon verbraucht
})

test('Fußbereich in der App: Märkte öffnen den Chart in Punkten und ohne Kaufknopf, Aktien bleiben unverändert', async ({ page }) => {
  await signUp(page); await expect(nav(page)).toBeVisible(); const foot = page.locator('footer')
  await foot.getByRole('link', { name: 'DAX', exact: true }).click(); await expect(page.getByRole('heading', { level: 2, name: 'DAX', exact: true })).toBeVisible(); const main = page.locator('main')
  await expect(main.locator('.big')).toHaveText(/20\.000,00\sPunkte/); await expect(main).toContainText(/Tief [\d.,]+\sPunkte/); await expect(main).not.toContainText('€')
  for (const b of ['Kauf erfassen', 'Zur Watchlist', 'Kursalarm anlegen']) await expect(main.getByRole('button', { name: b })).toHaveCount(0)
  await page.goto('/#/charts/BMW.DE'); await expect(main.locator('.big')).toHaveText(/80,00\s€/); await expect(main.getByRole('button', { name: 'Kauf erfassen' })).toBeVisible()
  await foot.getByRole('link', { name: 'Impressum' }).click(); await expect(main).toContainText('Musterweg 1'); await expect(nav(page).locator('[aria-current]')).toHaveCount(0)
})
