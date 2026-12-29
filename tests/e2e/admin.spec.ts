/** 5.14: Adminbereich mit eigener Anmeldung, Einladungslink, Rechte, Einstellungen */
import { expect, test, type Browser, type Page } from '@playwright/test'

let n = 0
const PASS = 'ein-langes-passwort'
const mock = (page: Page, data: object) => page.request.post('/__mock', { data })
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()
const goto = (page: Page, hash: string) => page.evaluate(h => { location.hash = '#/' + h }, hash)
const nav = (page: Page) => page.getByRole('navigation', { name: 'Hauptnavigation' })
async function login(page: Page, email = '', pass = PASS) {
  const create = !email; email ||= `a${Date.now()}${n++}@test.de`
  await page.goto('/'); if (create) await page.getByRole('button', { name: 'Konto anlegen' }).click()
  await page.getByLabel('E-Mail').fill(email); await page.getByRole('textbox', { name: /^Passwort/ }).fill(pass)
  await page.getByRole('button', { name: create ? 'Konto anlegen' : 'Anmelden', exact: true }).click(); await expect(nav(page)).toBeVisible()
  return email
}
const codeOf = async (page: Page, secret: string) => (await (await page.request.get(`/__code?secret=${secret}`)).json()).code as string
/** Konto mit Authenticator-App und Adminrolle, Adminbereich offen */
async function admin(page: Page) {
  const email = await login(page); await sql(page, `insert into public.user_access (user_id, role) select id, 'admin' from auth.users where email = '${email}'`); await page.reload()
  await nav(page).getByRole('link', { name: 'Adminbereich' }).click(); await expect(page.getByText('verlangt zusätzlich zum Passwort')).toBeVisible(); await page.getByRole('link', { name: 'Code in den Einstellungen einrichten' }).click()
  await page.getByRole('button', { name: 'Code einrichten' }).click(); const d = page.getByRole('dialog'), secret = (await d.locator('.secret-key').textContent())!; await d.getByLabel('Ich habe den Schlüssel aufbewahrt').check(); await d.getByLabel('3. Code aus der App').fill(await codeOf(page, secret)); await d.getByRole('button', { name: 'Einschalten' }).click(); await expect(d).toHaveCount(0)
  await page.goto('/#/admin'); await page.reload(); await expect(page.getByRole('navigation', { name: 'Adminbereich' })).toBeVisible()
  return { email, secret }
}
const other = async (browser: Browser) => { const c = await browser.newContext(), p = await c.newPage(); return { c, p } }
test.beforeEach(async ({ page }) => {
  await mock(page, { cut: false, invite: false, codeAge: 0, down: false, fxDown: false, price: {}, clearCache: true }); await sql(page, 'delete from public.user_access where true'); await sql(page, `update public.app_settings set signup_open = true, notice = '', imprint = '' where true`); await sql(page, 'delete from public.admin_log where true')
})
test.afterEach(async ({ page }) => { await mock(page, { invite: false, codeAge: 0 }); await sql(page, 'delete from public.user_access where true'); await sql(page, `update public.app_settings set signup_open = true, notice = '', imprint = '' where true`) })

test('Normale Nutzer sehen keinen Adminbereich und kommen auch über die Adresse nicht hinein', async ({ page }) => {
  await login(page); await expect(nav(page).getByRole('link', { name: 'Einstellungen' })).toBeVisible(); await expect(page.getByRole('link', { name: 'Adminbereich' })).toHaveCount(0)
  await goto(page, 'admin/benutzer'); await expect(page.locator('main')).toContainText('nur für Admins'); await expect(page.getByRole('navigation', { name: 'Adminbereich' })).toHaveCount(0)
})

test('Eigene Anmeldung: nach einer Stunde fragt der Adminbereich den Code neu ab, das Depot bleibt offen', async ({ page }) => {
  const { secret } = await admin(page); await expect(page.locator('main')).toContainText('Konten'); await expect(page.locator('main')).toContainText('Offen bis')
  await mock(page, { codeAge: 3700 }); await page.evaluate(() => { const k = 'sb-127-auth-token', s = JSON.parse(localStorage.getItem(k)!); s.expires_at = 1000; localStorage.setItem(k, JSON.stringify(s)) }); await page.reload()
  await expect(page.getByRole('heading', { name: 'Anmeldung für den Adminbereich' })).toBeVisible(); await goto(page, 'einstellungen'); await expect(page.getByRole('heading', { level: 1, name: 'Einstellungen' })).toBeVisible()
  await goto(page, 'admin'); await page.getByLabel('Code', { exact: true }).fill('000000'); await page.getByRole('button', { name: 'Öffnen' }).click(); await expect(page.getByRole('alert')).toContainText('Der Code stimmt nicht')
  await mock(page, { codeAge: 0 }); await page.getByLabel('Code', { exact: true }).fill(await codeOf(page, secret)); await page.getByRole('button', { name: 'Öffnen' }).click(); await expect(page.getByRole('navigation', { name: 'Adminbereich' })).toBeVisible()
})

test('Einladungslink: erstellen, öffnen, Konto anlegen, beenden; Registrierung schließen', async ({ page, browser }) => {
  await admin(page); await mock(page, { invite: true }); await page.getByRole('navigation', { name: 'Adminbereich' }).getByRole('link', { name: 'Einladungen' }).click()
  await page.getByLabel('Für wen?').fill('Familie'); await page.getByLabel('Anzahl Konten').fill('0'); await expect(page.getByRole('button', { name: 'Einladungslink erstellen' })).toBeDisabled(); await page.getByLabel('Anzahl Konten').fill('2'); await page.getByRole('button', { name: 'Einladungslink erstellen' }).click()
  const link = (await page.locator('.notice .link-row code').textContent())!; expect(link).toMatch(/\/#\/einladung\/[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/)
  const { c, p } = await other(browser); await p.goto(link); await expect(p.getByRole('heading', { name: 'Konto anlegen' })).toBeVisible(); await expect(p.getByLabel('Einladungscode')).toHaveValue(link.slice(-14))
  const mail = `g${Date.now()}@test.de`; await p.getByLabel('E-Mail').fill(mail); await p.getByRole('textbox', { name: /^Passwort/ }).fill(PASS); await p.getByRole('button', { name: 'Konto anlegen' }).click(); await expect(nav(p)).toBeVisible(); await expect(p).toHaveURL(/#\/$/); await expect(p.getByRole('link', { name: 'Adminbereich' })).toHaveCount(0)
  await page.reload(); const row = page.locator('.entries li', { hasText: 'Familie' }); await expect(row).toContainText('1 von 2 benutzt'); await goto(page, 'admin/benutzer'); await expect(page.locator('.entries li', { hasText: mail })).toContainText('eingeladen über „Familie“')
  await goto(page, 'admin/einladungen'); await row.getByRole('button', { name: 'Beenden' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Beenden' }).click(); await expect(row).toContainText('abgelaufen')
  await goto(page, 'admin/einstellungen'); await page.getByLabel('Neue Konten mit Einladung erlauben').uncheck(); await page.getByRole('button', { name: 'Einstellungen speichern' }).click(); await expect(page.locator('.toasts')).toContainText('gespeichert')
  const q = await other(browser); await q.p.goto('/'); await expect(q.p.getByRole('button', { name: 'Demo ansehen' })).toBeVisible(); await expect(q.p.getByRole('button', { name: 'Konto anlegen' })).toHaveCount(0); await c.close(); await q.c.close()
})

test('Rechte: nur lesen, gesperrt, wieder frei; neues Passwort; Konto löschen; alles im Protokoll', async ({ page, browser }) => {
  await admin(page); const { c, p } = await other(browser), mail = await login(p)
  await sql(page, `with u as (select id from auth.users where email='${mail}'), s as (insert into public.securities (user_id,symbol,name,currency) select id,'SAP.DE','SAP SE','EUR' from u returning id, user_id) insert into public.transactions (id,user_id,security_id,kind,trade_date,quantity,price,currency,fx_rate) select gen_random_uuid(), user_id, id, 'buy', '2026-01-05', 10, 150, 'EUR', 1 from s returning 1 as ok`)
  await goto(page, 'admin/benutzer'); await page.reload(); const row = page.locator('.entries li', { hasText: mail }), d = page.getByRole('dialog'), edit = async () => { await row.getByRole('button', { name: /bearbeiten/ }).click(); await expect(d).toBeVisible() }
  await expect(row).toContainText('1 Buchung,'); await expect(page.locator('main')).not.toContainText('SAP')
  await edit(); await d.getByRole('radio', { name: /Nur lesen/ }).check(); await d.getByRole('checkbox', { name: 'Kursalarme', exact: true }).uncheck(); await d.getByRole('button', { name: 'Speichern' }).click(); await expect(d).toHaveCount(0); await expect(row).toContainText('Nur lesen')
  await p.reload(); await expect(p.getByText('ansehen, aber nicht ändern')).toBeVisible(); await expect(p.getByRole('button', { name: 'Buchung erfassen' })).toBeDisabled(); await expect(p.locator('main')).toContainText(/2\.000,00\s€/)
  await goto(p, 'depots'); await p.getByRole('button', { name: /Neues Depot|Depot anlegen/ }).first().click(); await p.getByRole('dialog').getByLabel('Name').fill('Probe'); await p.getByRole('dialog').locator('.primary').click(); await expect(p.locator('body')).toContainText('nicht ändern.'); await expect(p.locator('body')).toContainText('Nicht gespeichert')
  await edit(); await d.getByRole('radio', { name: /Gesperrt/ }).check(); await d.getByRole('button', { name: 'Speichern' }).click(); await expect(row).toContainText('Gesperrt'); await p.goto('/'); await p.reload(); await expect(p.getByRole('heading', { name: 'Zugang gesperrt' })).toBeVisible(); await expect(p.locator('body')).not.toContainText('SAP'); await p.getByRole('button', { name: 'Abmelden' }).click()
  await edit(); await d.getByRole('radio', { name: /Aktiv/ }).check(); await d.getByRole('button', { name: 'Speichern' }).click(); await expect(row).not.toContainText('Gesperrt')
  await edit(); await d.getByRole('button', { name: 'Neues Passwort setzen' }).click(); await d.getByRole('button', { name: 'Passwort setzen' }).click(); const pass = (await d.locator('.secret-key').textContent())!; expect(pass).toMatch(/^([a-z2-9]{4}-){3}[a-z2-9]{4}$/); await d.getByRole('button', { name: 'Fertig' }).click()
  await login(p, mail, pass); await expect(p.locator('main')).toContainText(/2\.000,00\s€/)
  await goto(p, 'einstellungen'); await p.getByRole('button', { name: 'Passwort ändern' }).click(); await p.getByLabel('Passwort festlegen').fill('mein-neues-passwort'); await p.getByRole('button', { name: 'Passwort speichern' }).click(); await expect(p.locator('.toasts')).toContainText('Passwort geändert'); await p.getByRole('button', { name: 'Abmelden', exact: true }).click(); await expect(p.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible(); await login(p, mail, 'mein-neues-passwort')
  await edit(); await d.getByRole('button', { name: 'Konto löschen' }).click(); await expect(d.getByRole('button', { name: 'Endgültig löschen' })).toBeDisabled(); await d.getByLabel(/LÖSCHEN/).fill('LÖSCHEN'); await d.getByRole('button', { name: 'Endgültig löschen' }).click(); await expect(row).toHaveCount(0)
  expect(await sql(page, `select 1 from auth.users where email = '${mail}'`)).toEqual([])
  await goto(page, 'admin/protokoll'); for (const t of ['Konto gelöscht', 'Neues Passwort gesetzt', 'Zugang: gesperrt', 'Kursalarme: nein']) await expect(page.locator('main')).toContainText(t); await expect(page.locator('main')).not.toContainText(pass); await c.close()
})

test('Kein Umweg über den Kursdienst: Passwort und Löschen verlangen Admin mit frischem Code', async ({ page, browser }) => {
  const { email } = await admin(page), { c, p } = await other(browser), mail = await login(p), id = async (m: string) => (await sql(page, `select id from auth.users where email = '${m}'`) as { id: string }[])[0]!.id
  const ask = async (who: Page, action: string, user: string) => { const token = await who.evaluate(() => JSON.parse(localStorage.getItem('sb-127-auth-token')!).access_token as string); return (await page.request.post('/functions/v1/market', { data: { action, user }, headers: { Authorization: `Bearer ${token}` } })).status() }
  for (const a of ['admin-password', 'admin-delete']) { expect(await ask(p, a, await id(email)), a).toBe(403); expect(await ask(p, a, await id(mail)), a).toBe(403); expect(await ask(page, a, await id(email)), a).toBe(403); expect(await ask(page, a, 'x'), a).toBe(400) }
  expect(await sql(page, `select count(*)::int n from auth.users where email in ('${email}', '${mail}')`)).toEqual([{ n: 2 }]); await c.close()
})

test('Mitteilung und Impressum: Beispieltext wird abgelehnt, echte Angaben erscheinen ohne Anmeldung', async ({ page, browser }) => {
  await admin(page); await goto(page, 'admin/einstellungen'); await page.getByLabel('Text', { exact: true }).fill('Heute Abend Wartung ab 20 Uhr.'); const save = page.getByRole('button', { name: 'Einstellungen speichern' })
  await page.getByLabel('Vor- und Nachname').fill('Max Probe'); await page.getByLabel('Straße und Hausnummer').fill('Straße und Hausnummer'); await expect(page.getByRole('alert')).toContainText('Straße und Hausnummer, Postleitzahl und Ort, E-Mail-Adresse'); await expect(save).toBeDisabled()
  await page.getByLabel('Straße und Hausnummer').fill('Teststraße 5'); await page.getByLabel('PLZ und Ort').fill('70435 Stuttgart'); await page.getByLabel('E-Mail-Adresse').fill('max@example.org'); await save.click(); await expect(page.locator('.bars')).toContainText('Heute Abend Wartung')
  const { c, p } = await other(browser); await p.goto('/#/impressum'); await expect(p.locator('main')).toContainText('Teststraße 5'); await expect(p.locator('main')).not.toContainText('Erika'); await c.close()
})

for (const [look, w] of [['light', 1280], ['alt', 390], ['dark', 320]] as const) test(`Adminbereich: Darstellung ${look} bei ${w} px`, async ({ page }) => {
  await page.addInitScript(x => localStorage.setItem('stockwatch.theme', x), look); await admin(page); await sql(page, `select public.new_invite(3, 30, 'Kollegen')`); await page.setViewportSize({ width: w, height: 900 })
  for (const t of ['', '/einladungen', '/benutzer', '/einstellungen', '/system', '/protokoll']) { await goto(page, 'admin' + t); await expect(page.locator('main section').first()).toBeVisible(); await page.waitForTimeout(250); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), t).toBeLessThanOrEqual(0); await page.screenshot({ path: `/tmp/admin-${look}${t.replace('/', '-')}.png`, fullPage: true }) }
  // Alle Reiter sind ohne Wischen erreichbar, am PC steht der Menüpunkt nicht unter der Design-Leiste
  for (const l of await page.getByRole('navigation', { name: 'Adminbereich' }).getByRole('link').all()) await expect(l).toBeInViewport({ ratio: 1 })
  if (w > 1024) for (const h of [900, 768]) { await page.setViewportSize({ width: w, height: h }); expect(await page.evaluate(() => { const a = document.querySelector('.top nav a[href="#/admin"]')!.getBoundingClientRect(), t = document.querySelector('.tools')!.getBoundingClientRect(); return t.top - a.bottom }), `${h} px hoch`).toBeGreaterThanOrEqual(0) }
  await goto(page, 'admin/benutzer'); await page.getByRole('button', { name: /bearbeiten/ }).first().click(); await expect(page.getByRole('dialog')).toBeVisible(); for (const r of await page.getByRole('dialog').getByRole('radio').all()) expect((await r.boundingBox())!.width).toBeLessThan(26); await page.waitForTimeout(500); await page.screenshot({ path: `/tmp/admin-${look}-dialog.png` })
})

test('Mitteilung an alle: Vorlage einsetzen, Lücken füllen, speichern, bei anderen sichtbar, wieder entfernen', async ({ page, browser }) => {
  await admin(page); await goto(page, 'admin/einstellungen'); const text = page.getByLabel('Text', { exact: true }), save = page.getByRole('button', { name: 'Einstellungen speichern' })
  await expect(page.locator('main')).toContainText('Leer heißt: Niemand sieht eine Mitteilung.'); await page.getByRole('button', { name: 'Wartung' }).click(); await expect(page.locator('main')).toContainText('Bitte noch ausfüllen: [Datum]'); await expect(save).toBeDisabled()
  await page.getByRole('button', { name: 'Testphase' }).click(); await expect(text).toHaveValue(/Willkommen in der Testphase/); await expect(page.locator('.as-seen')).toContainText('Testphase'); if (process.env.BILD) await page.screenshot({ path: '/tmp/audit/admin-mitteilung.png', fullPage: true })
  const { c, p } = await other(browser); await login(p); await expect(p.getByText('Willkommen in der Testphase')).toHaveCount(0)
  await save.click(); await expect(page.locator('.toasts')).toContainText('Einstellungen gespeichert'); await p.reload(); await expect(p.locator('.bars')).toContainText('Willkommen in der Testphase')
  await page.getByRole('button', { name: 'Feld leeren' }).click(); await save.click(); await expect(page.locator('.bars')).not.toContainText('Testphase'); await p.reload(); await expect(nav(p)).toBeVisible(); await expect(p.getByText('Willkommen in der Testphase')).toHaveCount(0); await c.close()
})
