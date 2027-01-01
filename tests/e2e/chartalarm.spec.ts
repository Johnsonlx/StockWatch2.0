import { expect, test, type Locator, type Page } from '@playwright/test'

/** Kursalarme direkt im Chart (5.16): Auswahl, Gleichlauf mit der Eingabe, Status, Speicherung, Zoom. */
let n = 0
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()
async function login(page: Page, email = `ca${Date.now()}${n++}@test.de`, fresh = true) {
  await page.goto('/'); if (fresh) await page.getByRole('button', { name: 'Konto anlegen' }).click()
  await page.getByLabel('E-Mail').fill(email); await page.getByRole('textbox', { name: /^Passwort/ }).fill('ein-langes-passwort'); await page.getByRole('button', { name: fresh ? 'Konto anlegen' : 'Anmelden', exact: true }).click(); await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible(); return email
}
const open = async (page: Page, symbol: string) => { await page.goto('/#/charts/' + symbol); await expect(page.locator('.value-line')).toHaveCount(1); await expect(page.getByRole('heading', { name: 'Kursalarme' })).toBeVisible(); await page.locator('.plot').scrollIntoViewIfNeeded() }
const number = (s: string) => Number(s.replace(/\./g, '').replace(',', '.'))
/** Achsenwert an einer Höhe, unabhängig von der App aus den gezeichneten Achsenbeschriftungen gerechnet */
const scale = (page: Page) => page.locator('.plot').evaluate(p => { const t = [...p.querySelectorAll('svg g')].filter(g => g.querySelector('line.grid') && g.querySelector('text.tick')).map(g => ({ y: Number(g.querySelector('line')!.getAttribute('y1')), v: Number(g.querySelector('text')!.textContent!.replace(/\./g, '').replace(',', '.')) })); return [t[0]!, t.at(-1)!] })
const at = async (page: Page, y: number) => { const [a, b] = await scale(page) as [{ y: number; v: number }, { y: number; v: number }]; return { value: a.v + ((y - a.y) / (b.y - a.y)) * (b.v - a.v), per: Math.abs((b.v - a.v) / (b.y - a.y)) } }
const add = async (page: Page, kind: string, price: string, more?: (f: Locator) => Promise<unknown>) => { await page.getByRole('button', { name: 'Kursalarm anlegen' }).click(); const f = page.getByRole('form', { name: 'Neuer Kursalarm' }); await f.getByLabel('Auslöser').selectOption(kind); await f.getByLabel(/Kursgrenze/).fill(price); await more?.(f); await f.getByRole('button', { name: 'Alarm speichern' }).click(); await expect(f).toHaveCount(0) }
const item = (page: Page, text: string) => page.locator('.stock-alerts .entries > li').filter({ hasText: text })

test.beforeEach(async ({ page }) => {
  await page.request.post('/__mock', { data: { down: false, fxDown: false, mailDown: false, price: {}, clearCache: true } }); await sql(page, 'truncate public.alerts')
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|interactive-widget/.test(m.text())) errors.push(m.text()) }); (page as Page & { errors: string[] }).errors = errors
})
test.afterEach(async ({ page }) => { expect((page as Page & { errors: string[] }).errors).toEqual([]) })

test('Linie folgt der Maus, Schild und Klick zeigen genau den Kurs der Achse, Eingabe und Chart bleiben gleich', async ({ page }) => {
  await login(page); await open(page, 'AAPL'); const plot = page.locator('.plot'), b = (await plot.boundingBox())!
  for (const y of [60, 110, 170, 230, 290]) {
    await page.mouse.move(b.x + 200, b.y + y); const shown = number((await page.locator('.aim text').textContent())!), x = await at(page, y)
    expect(Math.abs(shown - x.value)).toBeLessThanOrEqual(x.per); expect(Math.abs(Number(await page.locator('.aim line').getAttribute('y1')) - y)).toBeLessThanOrEqual(1)
  }
  const shown = (await page.locator('.aim text').textContent())!; await page.mouse.click(b.x + 200, b.y + 290)
  const menu = page.getByRole('dialog', { name: /^Alarm bei/ }); await expect(menu.locator('.level-head b')).toHaveText(`${shown} USD`); await menu.getByRole('button', { name: 'Kaufalarm' }).click()
  const f = page.getByRole('form', { name: 'Neuer Kursalarm' }), price = f.getByLabel(/Kursgrenze/); await expect(f.getByLabel('Auslöser')).toHaveValue('buy'); expect(number(await price.inputValue())).toBe(number(shown))
  const line = page.locator('.price-line.picked'), y = async () => Number(await line.getAttribute('y1'))
  // Eingabe bewegt die Linie, erneuter Klick ändert die Eingabe
  const mid = (await at(page, 120)).value.toFixed(2); await price.fill(mid.replace('.', ',')); await expect.poll(async () => Math.abs((await y()) - 120)).toBeLessThanOrEqual(2)
  await plot.scrollIntoViewIfNeeded(); await plot.click({ position: { x: 300, y: 200 } }); await expect(menu).toHaveCount(0); const now = await at(page, 200); expect(Math.abs(number(await price.inputValue()) - now.value)).toBeLessThanOrEqual(now.per); await expect(line).toHaveCount(1)
  await price.fill('0'); await f.getByRole('button', { name: 'Alarm speichern' }).click(); await expect(f).toContainText('größer als 0'); await expect(line).toHaveCount(0)
  await f.getByRole('button', { name: 'Abbrechen' }).click(); await expect(page.locator('.price-line')).toHaveCount(0); expect(await sql(page, 'select 1 from public.alerts')).toEqual([])
})

test('Drei Alarme überstehen Seitenwechsel, Neuladen, Abmelden und ein anderes Gerät; andere Aktie und anderes Konto bleiben leer', async ({ page, browser }) => {
  const email = await login(page); await open(page, 'AAPL')
  await add(page, 'below', '205'); await add(page, 'above', '225,5'); await add(page, 'above', '231')
  const three = async (p: Page) => { await expect(p.locator('.price-line.down.active')).toHaveCount(1); await expect(p.locator('.price-line.up.active')).toHaveCount(2); await expect(p.locator('.stock-alerts .entries > li')).toHaveCount(3) }
  await three(page); const where = async (p: Page) => p.locator('.price-line').evaluateAll(l => l.map(x => x.getAttribute('y1')).sort()), before = await where(page)
  await open(page, 'BMW.DE'); await expect(page.locator('.price-line')).toHaveCount(0); await open(page, 'AAPL'); await three(page); await page.reload(); await three(page); expect(await where(page)).toEqual(before)
  const other = await (await browser.newContext({ baseURL: 'http://127.0.0.1:54330', locale: 'de-DE', timezoneId: 'Europe/Berlin' })).newPage(); await login(other, email, false); await open(other, 'AAPL'); await three(other); await other.context().close()
  const alien = await (await browser.newContext({ baseURL: 'http://127.0.0.1:54330', locale: 'de-DE' })).newPage(); await login(alien); await open(alien, 'AAPL'); await expect(alien.locator('.price-line')).toHaveCount(0); await alien.context().close()
  const rows = await sql(page, `select s.symbol, a.kind, a.price::text, u.email from public.alerts a join public.securities s on s.id = a.security_id join auth.users u on u.id = a.user_id order by a.price`); expect(rows).toEqual([['below', '205'], ['above', '225.5'], ['above', '231']].map(([kind, price]) => ({ symbol: 'AAPL', kind, price, email })))
  // Derselbe Alarm wird nicht doppelt angelegt
  await page.getByRole('button', { name: 'Kursalarm anlegen' }).click(); const f = page.getByRole('form', { name: 'Neuer Kursalarm' }); await f.getByLabel(/Kursgrenze/).fill('205,00'); await f.getByRole('button', { name: 'Alarm speichern' }).click(); await expect(f).toContainText('Diesen Alarm gibt es schon'); expect(await sql(page, 'select count(*)::int n from public.alerts')).toEqual([{ n: 3 }])
})

test('Status: pausieren, fortsetzen, ausschalten, auslösen; jede Änderung zeigt der Chart sofort, pausiert meldet nichts', async ({ page }) => {
  const email = await login(page); await page.goto('/#/watchlist/alarme'); await page.getByLabel('E-Mail-Adresse für Kursalarme').fill(email); await page.getByRole('button', { name: 'Adresse speichern' }).click(); await expect(page.getByRole('button', { name: 'Testmail senden' })).toBeVisible()
  await open(page, 'AAPL'); await add(page, 'below', '210', f => f.getByLabel('Benachrichtigung').selectOption('mail')); const li = item(page, '210,00'), line = page.locator('.price-line')
  const key = (await sql(page, 'select key from public.alert_config'))[0].key, run = () => page.request.post('/functions/v1/market', { data: { action: 'check-alerts' }, headers: { 'x-alarm-key': key } }), mails = async () => ((await (await page.request.get('/__mails')).json()) as { to: string[] }[]).filter(m => m.to[0] === email).length
  await li.getByRole('button', { name: 'Pausieren' }).click(); await expect(li).toContainText('Pausiert'); await expect(line).toHaveClass(/paused/); await expect(page.locator('.price-tag')).toContainText('pausiert')
  await page.request.post('/__mock', { data: { price: { AAPL: 209 }, clearCache: true } }); await run(); expect(await mails()).toBe(0)
  await li.getByRole('button', { name: 'Ausschalten' }).click(); await expect(line).toHaveClass(/off/); await expect(li).toContainText('Ausgeschaltet'); await run(); expect(await mails()).toBe(0)
  await li.getByRole('button', { name: 'Einschalten' }).click(); await expect(line).toHaveClass(/active/); await run(); expect(await mails()).toBe(1); await run(); expect(await mails()).toBe(1)
  await page.reload(); await expect(line).toHaveClass(/triggered/); await expect(li).toContainText('Ausgelöst am'); await expect(li).toContainText('209,00'); await expect(li).toContainText('E-Mail gesendet')
  // Nur den Nachrichtenweg eines ausgelösten Alarms ändern: bleibt ausgelöst, keine zweite Nachricht
  await li.getByRole('button', { name: 'Bearbeiten' }).click(); const f = page.getByRole('form', { name: 'Kursalarm bearbeiten' }); await f.getByLabel('Benachrichtigung').selectOption('both'); await f.getByRole('button', { name: 'Alarm speichern' }).click(); await expect(f).toHaveCount(0); await expect(li).toContainText('Push und E-Mail'); await expect(line).toHaveClass(/triggered/); await run(); expect(await mails()).toBe(1)
  await li.getByRole('button', { name: 'Erneut aktivieren' }).click(); await expect(line).toHaveClass(/active/); await expect(li).toContainText('Wird scharf'); await run(); expect(await mails()).toBe(1)
  await li.getByRole('button', { name: 'Löschen' }).click(); await page.getByRole('button', { name: 'Alarm löschen' }).click(); await expect(line).toHaveCount(0); await expect(li).toHaveCount(0)
  // Steigend löst nur nach oben aus
  await add(page, 'above', '215'); await run(); expect(await mails()).toBe(1); await page.request.post('/__mock', { data: { price: { AAPL: 216 }, clearCache: true } }); await run(); expect(await mails()).toBe(2)
})

test('Vorhandene Linie: Überfahren nennt Einzelheiten, Klick öffnet sie, Übersicht hebt hervor und holt Entferntes ins Bild', async ({ page }) => {
  await login(page); await open(page, 'AAPL'); await add(page, 'below', '205'); await add(page, 'above', '400'); const plot = page.locator('.plot'), near = page.locator('.price-line.down'), far = item(page, '400,00')
  await expect(page.locator('.price-line.up')).toHaveCount(0); await expect(page.locator('section[aria-labelledby=kurs]')).toContainText('Außerhalb des Bildes: ▲ 400,00')
  await plot.scrollIntoViewIfNeeded(); const y = Number(await near.getAttribute('y1')); await plot.hover({ position: { x: 300, y: y + 3 } }); for (const t of ['205,00', 'fällt auf oder unter', 'Aktiv', 'Nachricht: E-Mail']) await expect(page.locator('.tip')).toContainText(t)
  await plot.click({ position: { x: 300, y: y + 3 } }); const menu = page.getByRole('dialog', { name: /205,00/ }); await expect(menu).toContainText('Aktiv'); await expect(near).toHaveClass(/ on/); await page.keyboard.press('Escape'); await expect(menu).toHaveCount(0)
  await far.getByRole('button', { name: /steigt auf oder über/ }).click(); await expect(page.locator('.price-line.up')).toHaveClass(/ on/); await expect(far.getByRole('button', { name: /steigt auf/ })).toHaveAttribute('aria-pressed', 'true')
  await plot.click({ position: { x: 300, y: Number(await near.getAttribute('y1')) } }); await menu.getByRole('button', { name: 'Bearbeiten' }).click(); const f = page.getByRole('form', { name: 'Kursalarm bearbeiten' }); await f.getByLabel(/Kursgrenze/).fill('207'); await expect(page.locator('.price-line.picked')).toHaveCount(1); await expect(near).toHaveCount(0); await f.getByRole('button', { name: 'Alarm speichern' }).click(); await expect(near).toHaveCount(1); await expect(item(page, '207,00')).toHaveCount(1); await expect(item(page, '205,00')).toHaveCount(0)
})

test('Kaufalarm ändert das Kauflimit nur mit Ansage und ersetzt den vorhandenen statt einen zweiten anzulegen', async ({ page }) => {
  await login(page); await open(page, 'BMW.DE'); await add(page, 'buy', '75'); await expect(page.locator('.price-line')).toHaveCount(1)
  await page.getByRole('button', { name: 'Kursalarm anlegen' }).click(); const f = page.locator('.alert-form'); await f.getByLabel('Auslöser').selectOption('buy'); await expect(f).toContainText('Kursalarm bearbeiten'); await f.getByLabel(/Kursgrenze/).fill('70'); await expect(f).toContainText('ändert sich von 75,00 € auf 70,00 €'); await f.getByRole('button', { name: 'Alarm speichern' }).click(); await expect(f).toHaveCount(0)
  expect(await sql(page, 'select s.buy_target::text t, a.kind from public.alerts a join public.securities s on s.id = a.security_id')).toEqual([{ t: '70', kind: 'buy' }])
})

test('Zoom und Navigation: Ausschnitt, Rand, Strg und Mausrad, Klick im Ausschnitt stimmt weiter', async ({ page }) => {
  await login(page); await open(page, 'AAPL'); const tools = page.getByRole('group', { name: 'Ausschnitt' }), b = (n: string) => tools.getByRole('button', { name: n }), sum = page.locator('.summary'), whole = await sum.textContent()
  await expect(b('Verkleinern')).toBeDisabled(); await b('Vergrößern').click(); await expect(sum).toContainText('bis'); await b('Früher').click(); await expect(page.locator('.now')).toHaveCount(0); await b('Später').click(); await b('Später').click(); await expect(b('Später')).toBeDisabled(); await expect(page.locator('.now')).toHaveCount(1)
  const plot = page.locator('.plot'), box = (await plot.boundingBox())!; await page.mouse.move(box.x + 300, box.y + 150); const shown = number((await page.locator('.aim text').textContent())!), x = await at(page, 150); expect(Math.abs(shown - x.value)).toBeLessThanOrEqual(x.per)
  const was = await sum.textContent(); await page.keyboard.down('Control'); await page.mouse.wheel(0, -100); await page.keyboard.up('Control'); await expect(sum).not.toHaveText(was!)
  await b('Ganzer Zeitraum').click(); await expect(sum).toHaveText(whole!); await b('Vergrößern').click(); await page.getByRole('group', { name: 'Zeitraum' }).getByRole('button', { name: /3M$/ }).click(); await expect(sum).toContainText('Zeitraum 3M')
})

test('Datenbank noch vor 5.16: Alarme bleiben nutzbar, Pausieren und Nachrichtenweg fehlen ohne Fehler', async ({ page }) => {
  await page.route(/rest\/v1\/alerts\?.*paused/, r => r.fulfill({ status: 400, json: { code: '42703', message: 'column alerts.paused does not exist' } }))
  const sent: string[] = []; page.on('request', r => { if (/rest\/v1\/alerts/.test(r.url()) && r.method() !== 'GET') sent.push(r.postData() ?? '') })
  await login(page); await open(page, 'AAPL'); await add(page, 'below', '205'); const li = item(page, '205,00'); await expect(li).toContainText('Aktiv'); await expect(li.getByRole('button', { name: 'Pausieren' })).toHaveCount(0)
  await li.getByRole('button', { name: 'Ausschalten' }).click(); await expect(li).toContainText('Ausgeschaltet'); await li.getByRole('button', { name: 'Einschalten' }).click(); await expect(li).toContainText('Aktiv'); expect(sent.join()).not.toMatch(/paused|channel/)
})

test('Ausfall: ohne Kurshistorie geht die Eingabe von Hand, ein fehlgeschlagenes Speichern behält die Eingabe', async ({ page }) => {
  await login(page); await page.route(/functions\/v1\/market/, r => (/history|intraday/.test(r.request().postData() ?? '') ? r.fulfill({ status: 502, json: { error: 'Kursquelle nicht erreichbar.' } }) : r.continue())); await page.goto('/#/charts/AAPL')
  await expect(page.locator('main')).toContainText('keine Kurse verfügbar', { timeout: 20_000 }); await page.route(/rest\/v1\/alerts/, r => (r.request().method() === 'POST' ? r.abort() : r.continue()))
  await page.getByRole('button', { name: 'Kursalarm anlegen' }).click(); const f = page.getByRole('form', { name: 'Neuer Kursalarm' }); await f.getByLabel(/Kursgrenze/).fill('205'); await f.getByRole('button', { name: 'Alarm speichern' }).click(); await expect(page.locator('.toast.error')).toBeVisible(); await expect(f.getByLabel(/Kursgrenze/)).toHaveValue('205')
  await page.unroute(/rest\/v1\/alerts/); await page.reload(); await add(page, 'below', '205'); await expect(item(page, '205,00')).toHaveCount(1)
})
