/** Paket E: Betrieb ohne Internet, neue Version, Push, Abmelden, Fehlerprotokoll, großes Depot */
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

let n = 0
const mock = (page: Page, data: object) => page.request.post('/__mock', { data })
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()
const goto = async (page: Page, hash: string) => { await page.evaluate(h => { location.hash = '#/' + h }, hash) }
async function login(page: Page) {
  const email = `e${Date.now()}${n++}@test.de`
  await page.goto('/'); await page.getByRole('button', { name: 'Konto anlegen' }).click()
  await page.getByLabel('E-Mail').fill(email); await page.getByRole('textbox', { name: /^Passwort/ }).fill('ein-langes-passwort')
  await page.getByRole('button', { name: 'Konto anlegen' }).click(); await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible()
  return email
}
const seed = (page: Page, email: string) => sql(page, `with u as (select id from auth.users where email='${email}'), s as (insert into public.securities (user_id,symbol,name,currency) select id,'SAP.DE','SAP SE','EUR' from u returning id, user_id) insert into public.transactions (id,user_id,security_id,kind,trade_date,quantity,price,currency,fx_rate) select gen_random_uuid(), user_id, id, 'buy', '2026-01-05', 10, 150, 'EUR', 1 from s returning 1 as ok`)
const ready = (page: Page) => page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise(ok => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true })) })
const stored = (page: Page) => page.evaluate(() => new Promise<number>(ok => { const r = indexedDB.open('stockwatch-offline', 1); r.onupgradeneeded = () => r.result.createObjectStore('stand', { keyPath: 'key' }); r.onsuccess = () => { const c = r.result.transaction('stand').objectStore('stand').count(); c.onsuccess = () => { r.result.close(); ok(c.result) } } }))
const offline = async (c: BrowserContext, off: boolean) => { await c.setOffline(off) }

test.beforeEach(async ({ page }) => { await mock(page, { cut: false, down: false, fxDown: false, mailDown: false, pushStatus: 201, release: '', price: {}, clearCache: true }); await sql(page, 'truncate public.alerts'); await sql(page, 'update public.alert_config set last_run = null') })

test.describe('mit Service Worker', () => {
  test.use({ serviceWorkers: 'allow' })
  test('ohne Internet: letzter Stand mit Datum, keine Buchung, danach wieder aktuell', async ({ page, context }) => {
    const email = await login(page); await seed(page, email); await page.reload(); await ready(page)
    await expect(page.locator('main')).toContainText(/2\.000,00\s€/); await goto(page, 'portfolio'); await expect(page.locator('main')).toContainText('SAP SE'); await expect.poll(() => stored(page)).toBeGreaterThan(2)
    await offline(context, true); await page.goto('/'); await expect(page.getByText('Ohne Internet.')).toBeVisible(); await expect(page.locator('.demo-bar')).toContainText(new RegExp(`Letzter Stand vom .*${new Date().getFullYear()}`)); await expect(page.locator('main')).not.toContainText('Kursquelle nicht erreichbar')
    await expect(page.locator('main')).toContainText(/2\.000,00\s€/); await expect(page.getByRole('button', { name: 'Buchung erfassen' })).toBeDisabled()
    // alle Bereiche öffnen, auch die nachgeladenen
    for (const [h, t] of [['auswertung', 'Realisierte Gewinne'], ['import', 'Import'], ['einstellungen', 'Einstellungen'], ['portfolio', 'Portfolio'], ['buchungen', 'Buchungen']] as const) { await goto(page, h); await expect(page.locator('h1').first(), t).toBeVisible(); await expect(page.locator('main')).not.toContainText('schiefgegangen') }
    // Schreibversuch über eine vorhandene Schaltfläche
    await goto(page, 'watchlist/alarme'); await expect(page.getByRole('button', { name: 'Adresse speichern' })).toBeVisible(); await page.getByLabel('E-Mail-Adresse für Kursalarme').fill('a@b.de'); await page.getByRole('button', { name: 'Adresse speichern' }).click(); await expect(page.locator('.toasts')).toContainText('Es wurde nichts gespeichert')
    await sql(page, `update public.transactions set quantity = 20 where user_id = (select id from auth.users where email='${email}') returning 1 as ok`)
    await offline(context, false); await expect(page.getByText('Ohne Internet.')).toHaveCount(0); await goto(page, ''); await expect(page.locator('main')).toContainText(/4\.000,00\s€/); await expect(page.getByRole('button', { name: 'Buchung erfassen' })).toBeEnabled()
  })
  test('ohne Internet mit abgelaufener Anmeldung bleibt der letzte Stand sichtbar', async ({ page, context }) => {
    const email = await login(page); await seed(page, email); await page.reload(); await ready(page); await expect(page.locator('main')).toContainText(/2\.000,00\s€/); await expect.poll(() => stored(page)).toBeGreaterThan(2)
    await page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.endsWith('-auth-token'))!, s = JSON.parse(localStorage.getItem(k)!); s.expires_at = 1000; localStorage.setItem(k, JSON.stringify(s)); localStorage.setItem('sb-000-auth-token', JSON.stringify({ ...s, user: { ...s.user, id: '00000000-0000-4000-8000-000000000000' } })) }) // zweite Zeile: Anmeldung einer anderen Seite unter derselben Adresse
    await offline(context, true); await page.goto('/'); await expect(page.locator('main')).toContainText(/2\.000,00\s€/); await expect(page.getByText('Ohne Internet.')).toBeVisible()
  })
  test('Server nicht erreichbar, obwohl das Gerät Netz hat: ebenfalls letzter Stand', async ({ page }) => {
    test.slow()
    const email = await login(page); await seed(page, email); await page.reload(); await ready(page); await expect(page.locator('main')).toContainText(/2\.000,00\s€/); await expect.poll(() => stored(page)).toBeGreaterThan(2)
    await mock(page, { cut: true }); await page.reload()
    await expect(page.getByText('Ohne Internet.')).toBeVisible({ timeout: 20_000 }); await expect(page.locator('main')).toContainText(/2\.000,00\s€/)
    // wieder da: ohne Zutun aktuell
    await mock(page, { cut: false }); await expect(page.getByText('Ohne Internet.')).toHaveCount(0, { timeout: 40_000 })
  })
  test('Abmelden löscht die gespeicherten Depotdaten auf dem Gerät', async ({ page, context }) => {
    const email = await login(page); await seed(page, email); await page.reload(); await ready(page); await expect(page.locator('main')).toContainText(/2\.000,00\s€/); await expect.poll(() => stored(page)).toBeGreaterThan(2)
    await goto(page, 'einstellungen'); await page.getByRole('button', { name: 'Abmelden', exact: true }).click(); await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible()
    await page.waitForTimeout(800); expect(await stored(page)).toBe(0); await offline(context, true); await page.goto('/'); await expect(page.getByLabel('E-Mail')).toBeVisible(); await expect(page.locator('body')).not.toContainText('SAP')
  })
  test('neue Version: Hinweis erscheint, Neuladen wechselt', async ({ page }) => {
    await login(page); await ready(page); await expect(page.getByText('Eine neue Version')).toHaveCount(0)
    await mock(page, { release: '-neu' }); await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r!.update()))
    await expect(page.getByText('Eine neue Version von StockWatch ist da.')).toBeVisible(); await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Neu laden' }).click()])
    await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible(); await expect(page.getByText('Eine neue Version')).toHaveCount(0)
    expect(await page.evaluate(() => caches.keys())).toEqual([expect.stringMatching(/-neu$/)])
  })
  test('Mitteilung wird angezeigt', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Nur Chromium kann eine Push-Nachricht im Test zustellen')
    await context.grantPermissions(['notifications']); await login(page); await ready(page)
    const cdp = await context.newCDPSession(page), id = new Promise<string>(ok => cdp.on('ServiceWorker.workerRegistrationUpdated', e => { const r = e.registrations.find(x => !x.isDeleted); if (r) ok(r.registrationId) })); await cdp.send('ServiceWorker.enable')
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://127.0.0.1:54330', registrationId: await id, data: JSON.stringify({ title: 'SAP SE: Kauflimit erreicht', body: 'Kurs 140,00 €', tag: 'alarm-1' }) })
    await expect.poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(x => [x.title, x.body, x.tag]))).toEqual([['SAP SE: Kauflimit erreicht', 'Kurs 140,00 €', 'alarm-1']])
  })
})

/** Das Gerät: Der Push-Dienst des Browsers ist nachgebildet, Schlüssel und Verschlüsselung sind echt. */
async function device(page: Page) {
  const ec = createECDH('prime256v1'), pub = ec.generateKeys(), auth = randomBytes(16), path = `/push/${Date.now()}${n++}`
  await page.addInitScript(({ endpoint, p256dh, auth }) => {
    let on = false; const key = 'test-push'
    const make = () => ({ endpoint, options: { applicationServerKey: null }, toJSON: () => ({ endpoint, keys: { p256dh, auth } }), unsubscribe: async () => { on = false; localStorage.removeItem(key); return true } })
    const pushManager = { getSubscription: async () => (on || localStorage.getItem(key) ? make() : null), subscribe: async () => { on = true; localStorage.setItem(key, '1'); return make() } }, reg = { pushManager, update: async () => {}, addEventListener() {} }
    Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration: async () => reg, register: async () => reg, ready: Promise.resolve(reg), controller: null, addEventListener() {} } })
    Object.defineProperty(window, 'PushManager', { value: class {} }); Object.defineProperty(window, 'Notification', { value: { requestPermission: async () => 'granted' } })
  }, { endpoint: `http://127.0.0.1:54332${path}`, p256dh: pub.toString('base64url'), auth: auth.toString('base64url') })
  const open = (b: Buffer) => { const salt = b.subarray(0, 16), theirs = b.subarray(21, 86), text = b.subarray(86), x = (s: Buffer, k: Buffer, i: Buffer | string, l: number) => Buffer.from(hkdfSync('sha256', k, s, i, l)), secret = x(auth, ec.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), pub, theirs]), 32), d = createDecipheriv('aes-128-gcm', x(salt, secret, 'Content-Encoding: aes128gcm\0', 16), x(salt, secret, 'Content-Encoding: nonce\0', 12)); d.setAuthTag(text.subarray(-16)); return JSON.parse(Buffer.concat([d.update(text.subarray(0, -16)), d.final()]).subarray(0, -1).toString()) }
  return async () => ((await (await page.request.get('/__pushes')).json()) as { path: string; headers: Record<string, string>; body: string }[]).filter(p => p.path === path).map(p => ({ ...p, note: open(Buffer.from(p.body, 'base64')) }))
}
test('Push: einschalten, Test, Alarm nur per Push, Ersatz per E-Mail, ausschalten', async ({ page }) => {
  const got = await device(page), email = await login(page); await seed(page, email)
  const uid = `(select id from auth.users where email='${email}')`
  await sql(page, `update public.securities set buy_target = 150 where user_id = ${uid} returning 1 as ok`); await sql(page, `insert into public.alerts (user_id, security_id, kind) select user_id, id, 'buy' from public.securities where user_id = ${uid} returning 1 as ok`); await sql(page, `insert into public.user_settings (user_id, alert_email) values (${uid}, '${email}') on conflict (user_id) do update set alert_email = excluded.alert_email returning 1 as ok`)
  await page.reload(); await goto(page, 'watchlist/alarme'); const box = page.locator('section[aria-labelledby=push]')
  await expect(box.getByRole('button', { name: 'Push', exact: true })).toBeDisabled(); await box.getByRole('button', { name: 'Hier einschalten' }).click(); await expect(page.locator('.toasts')).toContainText('eingeschaltet'); await expect(box).toContainText('dieses Gerät')
  await box.getByRole('button', { name: 'Testnachricht senden' }).click(); await expect(page.locator('.toasts')).toContainText('Testnachricht gesendet'); expect((await got()).map(p => p.note.title)).toEqual(['StockWatch: Testnachricht'])
  await box.getByRole('button', { name: 'Push', exact: true }).click(); await expect(box.getByRole('button', { name: 'Push', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const key = (await sql(page, 'select key from public.alert_config') as { key: string }[])[0]!.key, run = async () => (await page.request.post('/functions/v1/market', { data: { action: 'check-alerts' }, headers: { 'x-alarm-key': key } })).json(), mails = async () => ((await (await page.request.get('/__mails')).json()) as { to: string[] }[]).filter(m => m.to[0] === email).length
  await mock(page, { price: { 'SAP.DE': 140 }, clearCache: true }); expect(await run()).toMatchObject({ fired: 1, pushed: 1, sent: 0, failed: 0 }); await run()
  const all = await got(); expect(all).toHaveLength(2); expect(all[1]!.note.title).toContain('SAP SE'); expect(all[1]!.note.body).toMatch(/140,00\s€.*150,00\s€/); expect(all[1]!.headers.authorization).toMatch(/^vapid t=.+, k=.+/); expect(all[1]!.headers['content-encoding']).toBe('aes128gcm'); expect(await mails()).toBe(0)
  await page.reload(); await expect(page.locator('main')).toContainText('Push gesendet.')
  // Dienst nimmt nicht an: E-Mail als Ersatz. Gerät abgemeldet (410): Es verschwindet.
  const again = () => sql(page, `update public.alerts set triggered_at = null, mail_state = null, mail_tries = 0, waiting = false where user_id = ${uid} returning 1 as ok`)
  await again(); await mock(page, { pushStatus: 500 }); expect(await run()).toMatchObject({ fired: 1, pushed: 0, sent: 1 }); expect(await mails()).toBe(1)
  await page.reload(); await expect(box).toContainText('dieses Gerät'); await box.getByRole('button', { name: 'Beides' }).click(); await expect(box.getByRole('button', { name: 'Beides' })).toHaveAttribute('aria-pressed', 'true')
  await again(); await mock(page, { pushStatus: 201 }); expect(await run()).toMatchObject({ pushed: 1, sent: 1 })
  await box.getByRole('button', { name: 'Hier ausschalten' }).click(); await expect(box).toContainText('Schalte zuerst'); await box.getByRole('button', { name: 'Hier einschalten' }).click(); await expect(box).toContainText('dieses Gerät')
  await again(); await mock(page, { pushStatus: 410 }); await run(); expect(await sql(page, `select 1 from public.push_subscriptions where user_id = ${uid}`)).toEqual([])
  // Abmelden entfernt auch das Gerät
  await mock(page, { pushStatus: 201 }); await page.evaluate(() => localStorage.removeItem('test-push')); await page.reload(); await box.getByRole('button', { name: 'Hier einschalten' }).click(); await expect(box).toContainText('dieses Gerät')
  await goto(page, 'einstellungen'); await page.getByRole('button', { name: 'Abmelden', exact: true }).click(); await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible(); expect(await sql(page, `select 1 from public.push_subscriptions where user_id = ${uid}`)).toEqual([])
})
test('Kursdienst oder Datenbank noch vor 5.8: Hinweis statt Fehler, E-Mail-Alarme bleiben', async ({ page }) => {
  await device(page); await login(page)
  await page.route('**/functions/v1/market', async r => (r.request().postDataJSON()?.action === 'push-key' ? r.fulfill({ status: 400, json: { error: 'Unbekannte Aktion' } }) : r.continue()))
  await goto(page, 'watchlist/alarme'); const box = page.locator('section[aria-labelledby=push]'); await expect(box).toContainText('sobald der Betreiber den Kursdienst'); await expect(box.getByRole('button', { name: 'Hier einschalten' })).toHaveCount(0)
  await page.route('**/rest/v1/{push_subscriptions,client_errors}*', r => r.fulfill({ status: 404, json: { code: 'PGRST205', message: 'not found' } }))
  await page.reload(); await expect(box).toContainText('einmal die Datenbank erweitern'); await goto(page, 'einstellungen'); await page.getByText('Einträge anzeigen').click(); await expect(page.locator('section[aria-labelledby=fehler]')).toContainText('einmal die Datenbank erweitern')
})
test('iPhone im Browser: Anleitung für den Startbildschirm ist aufgeklappt', async ({ browser, browserName }) => {
  const c = await browser.newContext({ serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1', viewport: { width: 390, height: 844 }, ...(browserName === 'firefox' ? {} : { isMobile: true, hasTouch: true }) }), page = await c.newPage()
  await login(page); await goto(page, 'watchlist/alarme'); const box = page.locator('section[aria-labelledby=push]')
  await expect(box).toContainText('nur in der App vom Startbildschirm'); await expect(box.getByText('„Zum Home-Bildschirm“')).toBeVisible(); await expect(box.getByRole('button', { name: 'Hier einschalten' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await c.close()
})
test('Fehlerprotokoll: ohne Beträge und Aktiennamen, einsehbar und löschbar', async ({ page }) => {
  const email = await login(page); await seed(page, email); await page.reload(); await goto(page, 'portfolio'); await expect(page.locator('main')).toContainText('SAP SE')
  await page.evaluate(() => { for (let i = 0; i < 3; i++) setTimeout(() => { throw new TypeError('Rechnung für SAP SE (SAP.DE) mit 1.500,00 € fehlgeschlagen') }, 0); void Promise.reject(new Error('Failed to fetch')) })
  const rows = () => sql(page, `select version, page, message, place, browser from public.client_errors where user_id = (select id from auth.users where email='${email}')`); await expect.poll(rows).toHaveLength(1)
  expect((await rows())[0]).toMatchObject({ page: 'portfolio', message: 'TypeError: Rechnung für [Name] ([Name]) mit # € fehlgeschlagen' })
  await goto(page, 'einstellungen'); await page.getByText('Einträge anzeigen').click(); const log = page.locator('section[aria-labelledby=fehler]'); await expect(log).toContainText('TypeError: Rechnung für [Name]'); await log.getByRole('button', { name: 'Protokoll leeren' }).click(); await expect(log).toContainText('Keine Fehler'); expect(await rows()).toEqual([])
})
test('Auswertung, Import und Einstellungen laden erst beim Öffnen', async ({ page }) => {
  const files: string[] = []; page.on('request', r => { const m = /assets\/(\w+)-.*\.js/.exec(r.url()); if (m) files.push(m[1]!) })
  await login(page); expect(files).toEqual(['index']); await goto(page, 'import'); await expect(page.locator('h1')).toBeVisible(); await goto(page, 'auswertung'); await expect(page.locator('h1')).toBeVisible(); await goto(page, 'einstellungen'); await expect(page.getByRole('heading', { level: 1, name: 'Einstellungen' })).toBeVisible()
  expect(files).toEqual(['index', 'Import', 'Analysis', 'Settings'])
})
test('großes Depot: 5.000 Buchungen, 200 Aktien', async ({ page }) => {
  test.setTimeout(180_000); const email = await login(page)
  await sql(page, `with u as (select id from auth.users where email='${email}'), s as (insert into public.securities (user_id,symbol,name,currency) select id,'PERF'||g,'Leistung '||g,'EUR' from u, generate_series(1,200) g returning id, user_id) insert into public.transactions (id,user_id,security_id,kind,trade_date,quantity,price,currency,fx_rate,fee) select gen_random_uuid(), user_id, id, case when k % 5 = 0 then 'sell' else 'buy' end, date '2020-08-01' + k * 90, case when k % 5 = 0 then 1 else 3 end, 80 + k, 'EUR', 1, 1 from s, generate_series(1,25) k returning 1 as ok`)
  const time = async (f: () => Promise<unknown>) => { const t = Date.now(); await f(); return Date.now() - t }, out: Record<string, number> = {}
  out.Dashboard = await time(async () => { await page.reload(); await expect(page.locator('main')).toContainText(/1\.100\.000,00\s€/, { timeout: 60_000 }) })
  for (const [h, t] of [['portfolio', /Leistung 1\b/], ['buchungen', /Leistung 200/], ['auswertung', /Leistung/], ['auswertung/bericht', /Jahresbericht/], ['charts', /Chart/], ['', /1\.100\.000,00\s€/]] as const) out[h || 'zurück'] = await time(async () => { await goto(page, h); await expect(page.locator('main')).toContainText(t, { timeout: 60_000 }) })
  console.log('Großes Depot, Millisekunden:', JSON.stringify(out)); expect(out.Dashboard).toBeLessThan(20_000); for (const [k, v] of Object.entries(out)) if (k !== 'Dashboard') expect(v, k).toBeLessThan(5000)
})
test('Formular vor dem Laden der Depots geöffnet: Die Buchung landet trotzdem im richtigen Depot', async ({ page }) => {
  await login(page); let open = () => {}; const gate = new Promise<void>(ok => { open = ok })
  await page.route('**/rest/v1/depots*', async r => { await gate; await r.continue() }); await page.reload(); await page.getByRole('button', { name: 'Buchung erfassen' }).click(); const d = page.getByRole('dialog')
  await expect(d.getByRole('button', { name: 'Kauf buchen' })).toBeDisabled(); open(); await expect(d.getByRole('button', { name: 'Kauf buchen' })).toBeEnabled()
})
