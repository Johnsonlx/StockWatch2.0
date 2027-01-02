import { expect, test, type Page } from '@playwright/test'

let n = 0
const mock = (page: Page, data: object) => page.request.post('/__mock', { data })
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()
const fact = (page: Page, label: string) => page.locator('.fact', { has: page.getByText(label, { exact: true }) }).locator('dd').first()
const iso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
const de = (d: string) => d.split('-').reverse().join('.')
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
async function addDepot(page: Page, name: string, account?: { since: string; start: string }) {
  await open(page, 'depots', 'Depots'); await page.getByRole('button', { name: 'Neues Depot' }).click(); const d = page.getByRole('dialog'); await d.getByLabel('Name').fill(name)
  if (account) { await d.getByLabel('Verrechnungskonto führen').check(); await d.getByLabel('Konto beginnt am').fill(account.since); await d.getByLabel('Guthaben an diesem Tag').fill(account.start) }
  await d.getByRole('button', { name: 'Speichern' }).click(); await done(page); await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
}
const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const pick = (page: Page, name: string) => page.getByLabel('Depot', { exact: true }).selectOption({ label: name })
async function form(page: Page, o: { kind?: string; date: string; qty: string; price?: string; depot?: string }) {
  await page.getByRole('button', { name: 'Buchung erfassen' }).click(); const d = page.getByRole('dialog'); if (o.kind) await d.getByRole('radio', { name: o.kind }).click()
  await d.getByRole('combobox', { name: 'Aktie oder ETF' }).fill('SAP.DE'); await d.getByRole('option').filter({ hasText: 'SAP.DE' }).first().click()
  if (o.depot) await d.getByLabel(o.kind === 'Depotübertrag' ? 'Aus Depot' : 'Depot', { exact: true }).selectOption({ label: o.depot })
  await d.getByLabel('Datum').fill(o.date); await d.getByLabel('Stück', { exact: true }).fill(o.qty); if (o.price) await d.getByLabel('Kurs je Stück').fill(o.price); return d
}

// Hauptdepot 10 zu 100, Zweitdepot 10 zu 150, heute 200. Verkauf 5 zu 180 im Zweitdepot: 900 - 750 = 150 (über alle Depots gerechnet wären es 400).
// Übertrag 4 aus dem Hauptdepot: Kaufwert 400 geht mit.
test('Zwei Depots: FIFO je Depot, Auswahl, Übertrag ohne Gewinn, Löschschutz', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 10, 100]]); await expect(page.locator('.big')).toHaveText('2.000,00 €'); await expect(page.getByLabel('Depot', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Buchung erfassen' }).click(); await expect(page.getByRole('dialog').getByRole('radio')).toHaveCount(4); await page.keyboard.press('Escape') // mit einem Depot ändert sich nichts
  await addDepot(page, 'Zweitdepot'); let d = await form(page, { date: '2025-02-03', qty: '10', price: '150', depot: 'Zweitdepot' }); await d.getByRole('button', { name: 'Kauf buchen' }).click(); await done(page)
  d = await form(page, { kind: 'Verkauf', date: '2025-03-03', qty: '11', price: '180', depot: 'Zweitdepot' }); await expect(d).toContainText('Verfügbar: 10'); await d.getByRole('button', { name: 'Verkauf buchen' }).click(); await expect(d).toContainText('höchstens 10 Stück verkaufen')
  await d.getByLabel('Stück', { exact: true }).fill('5'); await expect(d.locator('.preview')).toContainText('+150,00 €'); await d.getByRole('button', { name: 'Verkauf buchen' }).click(); await done(page)
  d = await form(page, { kind: 'Depotübertrag', date: '2025-04-07', qty: '4', depot: 'Hauptdepot' }); await expect(d.getByLabel('In Depot')).toHaveValue(/.+/); await expect(d.locator('.preview')).toContainText('Kaufwert, der mitgeht: 400,00 €'); await expect(d.locator('.preview')).toContainText('4 Stück vom 06.01.2025'); await noOverflow(page); await d.getByRole('button', { name: 'Depotübertrag buchen' }).click(); await done(page)

  await goto(page, ''); await expect(page.locator('.big')).toHaveText('3.000,00 €'); await expect(fact(page, 'Realisiert')).toHaveText('+150,00 €')
  await pick(page, 'Zweitdepot'); await expect(page.locator('.big')).toHaveText('1.800,00 €'); await expect(fact(page, 'Eingesetztes Kapital')).toHaveText('1.150,00 €')
  await pick(page, 'Hauptdepot'); await expect(page.locator('.big')).toHaveText('1.200,00 €'); await expect(fact(page, 'Realisiert')).toHaveText('0,00 €')
  await page.reload(); await expect(page.locator('.big')).toHaveText('1.200,00 €'); await goto(page, 'auswertung'); await expect(page.getByLabel('Depot', { exact: true })).toBeVisible(); await expect(page.locator('main')).toContainText('Noch keine abgeschlossenen Trades')
  await pick(page, 'Zweitdepot'); await expect(page.locator('main')).toContainText('+150,00 €'); await goto(page, 'portfolio'); await expect(page.locator('.positions tbody tr')).toHaveCount(1); await expect(page.locator('.positions .c-qty')).toContainText('9')
  await goto(page, 'buchungen'); await expect(page.locator('.entries').first().locator('li')).toHaveCount(3); await expect(page.locator('main')).toContainText('Hauptdepot → Zweitdepot'); await pick(page, 'Alle Depots'); await expect(page.locator('.entries').first().locator('li')).toHaveCount(4)
  // Kauf im Hauptdepot lässt sich nicht löschen, weil Stücke übertragen sind; der Übertrag schon
  const li = page.locator('.entries').first().locator('li'); await li.filter({ hasText: '06.01.2025' }).getByRole('button', { name: 'Löschen' }).click(); await expect(page.getByRole('dialog')).toContainText('lässt sich nicht löschen'); await page.getByRole('button', { name: 'Abbrechen' }).click()
  await page.getByRole('link', { name: 'SAP.DE AG' }).first().click(); const t = page.getByRole('region', { name: 'Bestand je Depot' }); await expect(t.locator('tbody tr')).toHaveText(['Hauptdepot6600,00 €1.200,00 €+600,00 €', 'Zweitdepot91.150,00 €1.800,00 €+650,00 €'])
  await open(page, 'depots', 'Depots'); await card(page, 'Zweitdepot').getByRole('button', { name: 'Archivieren' }).click(); await expect(card(page, 'Zweitdepot')).toContainText('archiviert'); await expect(card(page, 'Hauptdepot').getByRole('button', { name: 'Archivieren' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Buchung erfassen' }).click(); await expect(page.getByRole('dialog').getByRole('radio')).toHaveCount(4); await page.keyboard.press('Escape'); await goto(page, ''); await expect(page.locator('.big')).toHaveText('3.000,00 €')
  await page.getByRole('button', { name: 'Mehr' }).click(); await page.getByRole('dialog').getByRole('link', { name: 'Depots', exact: true }).click(); await page.getByRole('button', { name: 'Neues Depot' }).click(); await page.getByLabel('Name').fill(' hauptdepot '); await page.getByRole('button', { name: 'Speichern' }).click(); await expect(page.getByRole('dialog')).toContainText('gibt es schon')
})

// 2.000 Guthaben, Kauf 5 zu 180 + 1 Gebühr = 901 -> 1.099. Wert 5*200 = 1.000 -> zusammen 2.099.
test('Verrechnungskonto: Käufe wirken, Guthaben zählt zum Wert, Minus wird gezeigt, Ausschalten stellt den alten Stand her', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', iso(200), 10, 100]]); await expect(page.locator('.big')).toHaveText('2.000,00 €')
  await addDepot(page, 'Mit Konto', { since: iso(100), start: '2000' }); await expect(card(page, 'Mit Konto')).toContainText('2.000,00 €')
  let d = await form(page, { date: iso(50), qty: '5', price: '180', depot: 'Mit Konto' }); await d.getByLabel('Gebühren in EUR').fill('1'); await expect(d.locator('.preview')).toContainText('Verrechnungskonto danach: 1.099,00 €'); await d.getByRole('button', { name: 'Kauf buchen' }).click(); await done(page)
  await goto(page, ''); await pick(page, 'Mit Konto'); await expect(page.locator('.big')).toHaveText('2.099,00 €'); await expect(page.locator('.lead-main')).toContainText('davon Guthaben 1.099,00 €'); await expect(page.locator('.headline')).toContainText('+99,00 €'); await expect(page.locator('.summary')).toContainText('+4,95 %') // 2.099 / 2.000
  await pick(page, 'Alle Depots'); await expect(page.locator('.big')).toHaveText('4.099,00 €')
  await open(page, 'depots', 'Depots'); await card(page, 'Mit Konto').getByText('Kontobewegungen').click(); await expect(card(page, 'Mit Konto').locator('li')).toHaveCount(2)
  await page.getByRole('button', { name: 'Bewegung erfassen' }).click(); d = page.getByRole('dialog'); await d.getByRole('radio', { name: 'Zinsen' }).click(); await d.getByLabel('Zinsen vor Steuern').fill('10'); await d.getByLabel('Einbehaltene Steuer').fill('2,50'); await d.getByRole('button', { name: 'Speichern' }).click(); await done(page); await expect(card(page, 'Mit Konto').locator('li').first()).toContainText('+7,50 €'); await expect(card(page, 'Mit Konto').locator('li').first()).toContainText('Stand 1.106,50 €')
  await goto(page, 'auswertung/freibetrag'); await expect(page.locator('main')).toContainText('Zinsen auf Verrechnungskonten, brutto10,00 €')
  // Auszahlung über den Stand hinaus: erlaubt, aber sichtbar
  await open(page, 'depots', 'Depots'); await card(page, 'Mit Konto').getByText('Kontobewegungen').click(); await page.getByRole('button', { name: 'Bewegung erfassen' }).click(); await d.getByRole('radio', { name: 'Auszahlung' }).click(); await d.getByLabel('Betrag in EUR').fill('1200'); await d.getByRole('button', { name: 'Speichern' }).click(); await done(page); await expect(card(page, 'Mit Konto')).toContainText('Das Konto ist im Minus'); await expect(card(page, 'Mit Konto')).toContainText('−93,50 €')
  await card(page, 'Mit Konto').locator('li').filter({ hasText: 'Auszahlung' }).getByRole('button', { name: 'Löschen' }).click(); await page.getByRole('button', { name: 'Bewegung löschen' }).click(); await done(page); await expect(card(page, 'Mit Konto')).not.toContainText('im Minus')
  await card(page, 'Mit Konto').getByRole('button', { name: 'Ändern' }).first().click(); await page.getByLabel('Verrechnungskonto führen').uncheck(); await page.getByRole('button', { name: 'Speichern' }).click(); await done(page); await goto(page, ''); await expect(page.locator('.big')).toHaveText('3.000,00 €'); await expect(page.getByText('davon Guthaben')).toHaveCount(0)
})

test('Sparplan: Vorschläge, Buchen, Anpassen, Auslassen, zweites Gerät bucht nicht doppelt, vorhandener Kauf wird erkannt', async ({ page, browser }) => {
  const email = await login(page); await open(page, 'sparplaene', 'Sparpläne'); await page.getByRole('button', { name: 'Neuer Sparplan' }).click(); const d = page.getByRole('dialog')
  await d.getByRole('combobox', { name: 'Aktie oder ETF' }).fill('EUNL'); await d.getByRole('option').filter({ hasText: 'EUNL' }).first().click(); await d.getByLabel('Sparrate in EUR').fill('100'); await d.getByLabel('Gebühr je Ausführung').fill('1,50'); await d.getByLabel('Rhythmus').selectOption('two_weeks'); await d.getByLabel('Erster Termin').fill(iso(60)); await expect(d).toContainText('warten 5 Vorschläge'); await d.getByRole('button', { name: 'Speichern' }).click(); await done(page)
  const rows = page.getByRole('region', { name: 'Offene Vorschläge' }).locator('li'); await expect(rows).toHaveCount(5); await expect(rows.first()).toContainText('Stück ×'); await expect(rows.first()).toContainText('100,00 €'); await expect(page.locator('main')).toContainText('0 Ausführungen gebucht')
  const sql1 = async () => (await sql(page, `select t.quantity::float q, t.price::float p, t.fee::float f from public.transactions t join auth.users u on u.id=t.user_id where u.email='${email}' order by t.trade_date`)) as { q: number; p: number; f: number }[]
  expect(await sql1()).toEqual([]) // nichts ohne Bestätigung
  await rows.first().getByRole('button', { name: 'Buchen', exact: true }).click(); await expect(rows).toHaveCount(4); const [t] = await sql1(); expect(t!.q * t!.p + t!.f).toBeCloseTo(100, 2)
  // zweites Gerät mit altem Stand
  const other = await (await browser.newContext({ baseURL: 'http://127.0.0.1:54330', locale: 'de-DE' })).newPage(); await other.goto('/'); await other.getByLabel('E-Mail').fill(email); await other.getByLabel('Passwort', { exact: true }).fill('ein-langes-passwort'); await other.getByRole('button', { name: 'Anmelden' }).click(); await expect(other.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible(); await goto(other, 'sparplaene'); const far = other.getByRole('region', { name: 'Offene Vorschläge' }).locator('li'); await expect(far).toHaveCount(4); await expect(far.first()).toContainText('Stück ×')
  await rows.first().getByRole('button', { name: 'Anpassen und buchen' }).click(); await expect(d.getByLabel('Gebühren in EUR')).toHaveValue('1,5'); await d.getByLabel('Kurs je Stück').fill('99'); await d.getByRole('button', { name: 'Kauf buchen' }).click(); await done(page); await expect(rows).toHaveCount(3)
  await far.first().getByRole('button', { name: 'Buchen', exact: true }).click(); await expect(other.getByRole('status')).toContainText('schon erledigt'); expect(await sql1()).toHaveLength(2); await expect(far).toHaveCount(3); await other.context().close()
  await rows.first().getByRole('button', { name: 'Auslassen' }).click(); await expect(rows).toHaveCount(2); await page.getByRole('button', { name: '1 ausgelassen' }).click(); await page.getByRole('button', { name: 'Wieder anbieten' }).click(); await expect(rows).toHaveCount(3)
  await goto(page, ''); await expect(page.locator('main')).toContainText('3 Sparplan-Ausführungen warten')
  // von Hand oder per CSV schon erfasster Kauf
  await sql(page, `insert into public.transactions (id,user_id,security_id,kind,trade_date,quantity,price,currency,fx_rate) select gen_random_uuid(),s.user_id,s.id,'buy','${iso(31)}',1,99,'EUR',1 from public.securities s join auth.users u on u.id=s.user_id where u.email='${email}'`); await page.reload(); await goto(page, 'sparplaene')
  await expect(rows.first()).toContainText(`Am ${de(iso(31))} ist schon ein passender Kauf gebucht`); await rows.first().getByRole('button', { name: 'Diesen Kauf zuordnen' }).click(); await expect(rows).toHaveCount(2); expect(await sql1()).toHaveLength(3)
  await page.getByRole('button', { name: 'Anhalten' }).click(); await expect(page.getByRole('region', { name: 'Offene Vorschläge' })).toHaveCount(0); await page.getByRole('button', { name: 'Fortsetzen' }).click(); await expect(page.locator('main')).toContainText('Nächster Termin'); await noOverflow(page)
  // gelöschte Buchung öffnet den Termin nicht unbemerkt neu, wenn der Plan später beginnt; der Plan bleibt
  await page.getByRole('button', { name: 'Löschen' }).click(); await page.getByRole('button', { name: 'Sparplan löschen' }).click(); await done(page); await expect(page.locator('main')).toContainText('Noch kein Sparplan'); expect(await sql1()).toHaveLength(3)
})

test('CSV-Import in ein gewähltes Depot, Sicherung mit Depots, Konto und Sparplan kommt vollständig zurück', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 10, 100]]); await addDepot(page, 'Broker B', { since: '2025-01-01', start: '500' })
  await goto(page, 'import'); await page.locator('label', { hasText: 'CSV-Datei auswählen' }).locator('input').setInputFiles({ name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from('Datum;Typ;Symbol;Name;Stück;Kurs;Währung\n06.01.2025;Kauf;SAP.DE;SAP SE;10;100,00;EUR\n') })
  await page.getByLabel('In welches Depot?').selectOption({ label: 'Broker B' }); await expect(page.locator('.rows li')).toContainText('Bereit') // gleicher Kauf im anderen Depot gilt nicht als doppelt
  await page.getByRole('button', { name: '1 Buchung importieren' }).click(); await expect(page.getByRole('dialog')).toContainText('in Broker B'); await page.getByRole('button', { name: 'Jetzt importieren' }).click(); await expect(page.getByText('Import abgeschlossen')).toBeVisible()
  await open(page, 'depots', 'Depots'); await expect(card(page, 'Broker B')).toContainText('−500,00 €')
  await goto(page, 'einstellungen'); const dl = page.waitForEvent('download'); await page.getByRole('button', { name: 'Sicherung herunterladen' }).click(); const file = await (await dl).path()
  await page.getByRole('button', { name: 'Alle Daten löschen' }).click(); await page.getByLabel(/LÖSCHEN eingeben/).fill('LÖSCHEN'); await page.getByRole('button', { name: 'Endgültig löschen' }).click(); await done(page); await open(page, 'depots', 'Depots'); await expect(page.locator('main section')).toHaveCount(1)
  await goto(page, 'einstellungen'); await page.locator('label', { hasText: 'Sicherung wiederherstellen' }).locator('input').setInputFiles(file); await expect(page.getByRole('dialog')).toContainText('2 Buchungen, 1 Aktie, 1 Depot, 1 Kontobewegung'); await page.getByRole('button', { name: 'Fehlendes ergänzen' }).click(); await done(page)
  await open(page, 'depots', 'Depots'); await expect(card(page, 'Broker B')).toContainText('−500,00 €'); await expect(card(page, 'Broker B')).toContainText('2.000,00 €'); await expect(card(page, 'Hauptdepot')).toContainText('2.000,00 €')
})

test('Datenbank noch nicht erweitert: alles läuft wie in 5.4, neue Bereiche sagen, was fehlt', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 10, 100]]); await sql(page, 'alter table public.depots rename to depots_weg')
  try {
    await page.reload(); await expect(page.locator('.big')).toHaveText('2.000,00 €'); await goto(page, 'depots'); await expect(page.locator('main')).toContainText('einmal die Datenbank erweitern'); await goto(page, 'sparplaene'); await expect(page.locator('main')).toContainText('einmal die Datenbank erweitern')
  } finally { await sql(page, 'alter table public.depots_weg rename to depots') }
})
