import { expect, test, type Page } from '@playwright/test'

let n = 0
const mock = (page: Page, data: object) => page.request.post('/__mock', { data })
const sql = async (page: Page, q: string) => (await page.request.post('/__sql', { data: { sql: q } })).json()
const done = (page: Page) => expect(page.getByRole('dialog')).toHaveCount(0)
const fact = (page: Page, label: string) => page.locator('.fact', { has: page.getByText(label, { exact: true }) }).locator('dd').first()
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
const iso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
const csv = (page: Page, name: string, text: string) => page.locator('label', { hasText: 'CSV-Datei auswählen' }).locator('input').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })
const noOverflow = async (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: page.url() }).toBeLessThanOrEqual(0)

test.beforeEach(async ({ page }) => {
  await mock(page, { down: false, fxDown: false, mailDown: false, price: {}, clearCache: true }); await sql(page, 'truncate public.alerts'); await sql(page, 'update public.alert_config set last_run = null')
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|interactive-widget|Refused to apply a stylesheet/.test(m.text())) errors.push(m.text()) })
  ;(page as Page & { errors: string[] }).errors = errors
})
test.afterEach(async ({ page }) => { expect((page as Page & { errors: string[] }).errors, 'Fehler in der Browser-Konsole').toEqual([]) })

test('Startseite: Kennzahlen, Tagesbewegungen, Mini-Kurven, Aufteilung nach Aktien und Währungen', async ({ page }) => {
  const email = await login(page)
  await mock(page, { price: { 'SAP.DE': 300, 'BMW.DE': 50 } })
  await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 2, 100], ['BMW.DE', 'EUR', 'buy', '2025-01-06', 4, 100], ['AAPL', 'USD', 'buy', '2025-01-06', 1, 110]])
  await expect(page.locator('.big')).toHaveText('1.000,00 €') // 600 + 200 + 220/1,1
  await expect(fact(page, 'Tagesveränderung')).toContainText('%'); await expect(fact(page, 'Gesamtergebnis')).toHaveText('+300,00 €')
  await expect(fact(page, 'Eingesetztes Kapital')).toBeHidden(); await page.getByText('Weitere Kennzahlen').click(); await expect(fact(page, 'Eingesetztes Kapital')).toBeVisible()
  await page.reload(); await expect(fact(page, 'Eingesetztes Kapital')).toBeVisible()
  const moves = page.locator('section[aria-labelledby=bewegung]')
  await expect(moves.locator('.moves').first()).toContainText('SAP.DE AG'); await expect(moves.locator('.moves').last()).toContainText('BMW.DE AG')
  await expect(page.locator('section[aria-labelledby=groesste] li')).toHaveCount(3); await goto(page, 'portfolio')
  await expect(page.locator('.c-spark .spark.pos, .c-spark .spark.neg')).toHaveCount(3)
  const a = page.locator('section[aria-labelledby=aufteilung]')
  await expect(a.locator('li .share-num').first()).toHaveText('60,0 % 600,00 €'); await expect(a.locator('.risk')).toContainText('SAP.DE AG (60 %)')
  await a.getByRole('button', { name: 'Währungen' }).click()
  await expect(a.locator('.shares li')).toHaveCount(2); await expect(a.locator('.shares li').last()).toContainText('USD'); await expect(a.locator('.shares li').last()).toContainText('20,0 %')
  await a.getByLabel('Grundlage').selectOption('cost'); await expect(a.locator('.shares li').first()).toContainText('600,00 €') // Kaufwert 200 + 400
  await page.screenshot({ path: '/tmp/start.png', fullPage: true })
})

test('Marktvergleich: Auswahl bleibt gespeichert, Zeiträume, fehlende Daten', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 2, 100]])
  await page.getByRole('button', { name: 'Marktvergleich' }).click()
  const s = page.locator('section[aria-labelledby=verlauf]')
  await expect(s.locator('.versus')).toContainText('MSCI World'); await expect(s.locator('.versus')).toContainText('Prozentpunkte')
  await expect(s.locator('.second-line')).toHaveCount(1); await s.getByRole('button', { name: '3M' }).click(); await expect(s.locator('.versus')).toBeVisible()
  await s.getByLabel('Vergleich mit').selectOption({ label: 'DAX' }); await expect(page.getByRole('status')).toContainText('DAX gespeichert')
  await page.reload(); await page.getByRole('button', { name: 'Marktvergleich' }).click(); await expect(s.locator('.versus')).toContainText('DAX')
  await s.getByLabel('Vergleich mit').selectOption({ label: 'S&P 500' }); await expect(s).toContainText('keine Kurse verfügbar') // in der Testquelle nicht vorhanden
  await expect(s.locator('.versus')).toHaveCount(0)
})

test('Dividenden: Übersicht, Renditen, Schutz vor doppelter Buchung, Freibetrag', async ({ page }) => {
  // Anfang des Jahres so weit zurück, dass alle Buchungen im selben, letzten Jahr liegen
  const since = Math.ceil((Date.now() - Date.UTC(new Date().getUTCFullYear(), 0, 1)) / 86_400_000), back = since <= 96 ? since : 0, on = (days: number) => iso(days + back), y = Number(on(60).slice(0, 4)), email = await login(page)
  await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 10, 80], ['SAP.DE', 'EUR', 'dividend', on(95), null, 40], ['SAP.DE', 'EUR', 'sell', on(60), 5, 100]])
  await goto(page, 'auswertung/dividenden')
  await expect(page.locator('.big')).toHaveText('40,00 €')
  const row = page.locator('section[aria-labelledby=da] tbody tr'); await expect(row).toContainText('5,00 %'); await expect(row).toContainText('2,00 %') // 4 € je Stück auf 80 € bzw. 200 €
  await page.getByRole('button', { name: 'Dividende erfassen' }).click()
  const d = page.getByRole('dialog'); await d.getByRole('combobox').first().fill('SAP'); await d.getByRole('option').first().click()
  await d.getByLabel('Zahlungsdatum').fill(on(93)); await d.getByLabel('Bruttobetrag gesamt').fill('40'); await d.getByLabel('Steuern in EUR').fill('10')
  await expect(d).toContainText('ist schon eine Dividende von 40,00 € für diese Aktie gebucht')
  await d.getByRole('button', { name: 'Dividende buchen' }).click(); await expect(d).toContainText('Bitte bestätigen')
  await d.getByLabel('Das ist eine weitere Zahlung').check(); await expect(d).toContainText('4,00 € brutto je Stück'); await d.getByRole('button', { name: 'Dividende buchen' }).click(); await done(page)
  await expect(page.locator('.big')).toHaveText('80,00 €'); await expect(fact(page, 'Netto')).toHaveText('70,00 €')
  await page.getByLabel('Zeitraum').selectOption(String(y)); await expect(page.getByRole('heading', { name: `Monate ${y}` })).toBeVisible()
  await page.getByRole('link', { name: 'Freibetrag' }).click(); await page.getByLabel('Jahr', { exact: true }).selectOption(String(y))
  await expect(fact(page, 'Erfasste Erträge')).toHaveText('180,00 €'); await expect(page.locator('.big')).toHaveText('820,00 €') // Verkauf 5 × 20 + 80
  await page.getByLabel('Freibetrag', { exact: true }).fill('2000'); await page.getByLabel('Weitere Kapitalerträge').fill('120,50'); await page.getByLabel('Laut Bank ausgeschöpft').fill('250')
  await page.getByRole('button', { name: 'Angaben speichern' }).click(); await expect(page.locator('.big')).toHaveText('1.750,00 €')
  await page.reload(); await page.getByLabel('Jahr', { exact: true }).selectOption(String(y)); await expect(page.locator('.big')).toHaveText('1.750,00 €'); await expect(page.locator('.lead')).toContainText('nach StockWatch noch frei: 1.699,50 €')
})

const SCALABLE = 'date;time;status;reference;description;assetType;type;isin;shares;price;amount;fee;tax;currency\n2026-02-03;10:11:12;Executed;R1;SAP;Security;Buy;DE0007164600;5;100,50;-502,50;0,99;0,00;EUR\n2026-03-04;10:11:12;Executed;R2;SAP;Security;Sell;DE0007164600;2;120,00;240,00;0,99;5,00;EUR\n2026-05-13;01:00:00;Executed;R3;SAP;Cash;Distribution;DE0007164600;;;11,75;0,00;3,10;EUR\n2026-05-14;01:00:00;Executed;R4;Einzahlung;Cash;Deposit;;;;100,00;0,00;0,00;EUR\n2026-05-15;01:00:00;Executed;R5;SAP;Security;Buy;DE0007164600;;abc;;0,00;0,00;EUR\n'
test('CSV-Import: Zuordnen, Korrigieren, Abwählen, Bestätigen; Wiederholung verdoppelt nichts', async ({ page }) => {
  const email = await login(page)
  await goto(page, 'import'); await csv(page, 'scalable.csv', SCALABLE)
  await expect(page.getByText('erkannt: Scalable Capital')).toBeVisible()
  const groups = page.locator('section[aria-labelledby=papiere]'); await expect(groups).toContainText('Über den Namen gefunden') // Testquelle kennt keine ISIN, der Treffer ist nur ein Vorschlag
  await groups.getByRole('button', { name: 'Aktie zuordnen' }).click()
  await page.getByRole('dialog').getByRole('combobox').fill('SAP'); await page.getByRole('dialog').getByRole('option').first().click(); await done(page)
  const rows = page.locator('.rows li'); await expect(rows).toHaveCount(5)
  await expect(rows.nth(3)).toContainText('Keine Wertpapierbuchung'); await expect(rows.nth(4)).toContainText('keine gültige Zahl')
  await rows.nth(4).getByRole('button', { name: 'Korrigieren' }).click()
  const d = page.getByRole('dialog'); await d.getByLabel('Stück', { exact: true }).fill('1'); await d.getByLabel('Kurs je Stück').fill('110'); await d.getByRole('button', { name: 'Übernehmen', exact: true }).click(); await done(page)
  await rows.nth(0).getByRole('checkbox').uncheck() // Kauf fehlt: Verkauf wäre ungedeckt
  await expect(page.getByRole('alert')).toContainText('im Depot wären 0'); await expect(page.getByRole('button', { name: /Buchungen importieren/ })).toBeDisabled()
  await rows.nth(0).getByRole('checkbox').check(); await page.screenshot({ path: '/tmp/import.png', fullPage: true })
  expect(await sql(page, `select count(*)::int n from public.transactions t join auth.users u on u.id=t.user_id where email='${email}'`)).toEqual([{ n: 0 }]) // vor der Bestätigung nichts gespeichert
  await page.getByRole('button', { name: '4 Buchungen importieren' }).click(); await expect(page.getByRole('dialog')).toContainText('2 × Kauf, 1 × Verkauf, 1 × Dividende')
  await page.getByRole('button', { name: 'Jetzt importieren' }).click(); await expect(page.locator('.result')).toContainText('1 keine Wertpapierbuchung')
  await page.getByRole('link', { name: 'Importierte Buchungen ansehen' }).click(); await expect(page.locator('.entries li')).toHaveCount(4); await expect(page.locator('.entries')).toContainText('Import scalable.csv, Zeile 2')
  await goto(page, ''); await expect(fact(page, 'Realisiert')).toHaveText('+37,61 €') // 239,01 − 2 × 100,698
  // Dieselbe Datei noch einmal: alles bekannt, Zuordnung gemerkt
  await goto(page, 'import'); await csv(page, 'scalable.csv', SCALABLE)
  await expect(page.locator('.rows li.imported')).toHaveCount(4); await expect(page.getByRole('button', { name: '0 Buchungen importieren' })).toBeDisabled()
})
test('CSV-Import: unbekanntes Format von Hand zuordnen, vorhandene Buchung wird als doppelt erkannt', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2026-02-03', 5, 100.5]])
  await goto(page, 'import'); await csv(page, 'bank.csv', 'Wann|Was|Papier|Wieviel|Zu\n04.02.2026|Kauf|SAP.DE|5|100,50\n05.02.2026|Kauf|SAP.DE|3|101,00\n')
  await page.getByLabel('Datum', { exact: true }).selectOption('0'); await page.getByLabel('Art der Buchung').selectOption('1'); await page.getByLabel('Börsensymbol').selectOption('2'); await page.getByLabel('Stück', { exact: true }).selectOption('3'); await page.getByLabel('Kurs je Stück').selectOption('4')
  await expect(page.locator('.rows li.duplicate')).toContainText('vorhandene Buchung vom 03.02.2026'); await expect(page.locator('.rows li.duplicate').getByRole('checkbox')).not.toBeChecked()
  await page.getByRole('button', { name: '1 Buchung importieren' }).click(); await page.getByRole('button', { name: 'Jetzt importieren' }).click()
  await expect(page.locator('.result')).toContainText('1 als vorhanden oder doppelt ausgelassen')
})

test('Kursalarm: ohne geöffnete App ausgelöst, eine Mail, erneutes Aktivieren, Mailausfall', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 2, 100]])
  await goto(page, 'watchlist/alarme'); await expect(page.locator('main')).toContainText('noch nicht eingerichtet')
  await page.getByLabel('E-Mail-Adresse für Kursalarme').fill('kein'); await page.getByRole('button', { name: 'Adresse speichern' }).click(); await expect(page.getByRole('status')).toContainText('gültige E-Mail')
  await page.getByLabel('E-Mail-Adresse für Kursalarme').fill(email); await page.getByRole('button', { name: 'Adresse speichern' }).click()
  await page.getByRole('button', { name: 'Testmail senden' }).click(); await expect(page.getByRole('status')).toContainText('Testmail gesendet')
  await page.getByRole('button', { name: 'Alarm anlegen' }).click(); await page.getByRole('dialog').locator('.choose button').first().click(); const d = page.getByRole('form', { name: 'Neuer Kursalarm' })
  await d.getByLabel('Auslöser').selectOption('buy'); await d.getByLabel(/Kursgrenze/).fill('150'); await d.getByRole('button', { name: 'Alarm speichern' }).click(); await expect(page.locator('.alert-form')).toHaveCount(0); await page.getByRole('link', { name: 'Alle Alarme und Protokoll' }).click()
  await expect(page.locator('.entries li')).toContainText('auf das Kauflimit: 150,00 €')
  const key = (await sql(page, 'select key from public.alert_config'))[0].key as string
  const run = async (k = key) => page.request.post('/functions/v1/market', { data: { action: 'check-alerts' }, headers: { 'x-alarm-key': k } })
  const mine = async () => (await (await page.request.get('/__mails')).json() as { to: string[]; subject: string }[]).filter(m => m.to[0] === email && !m.subject.includes('Test'))
  const set = async (price: number) => { await mock(page, { price: { 'SAP.DE': price }, clearCache: true }) }
  expect((await run('falsch')).status()).toBe(401)
  await run(); expect(await mine()).toHaveLength(0)
  await set(149); await run(); await run(); await run(); expect(await mine()).toHaveLength(1)
  await page.reload(); await expect(page.locator('.entries li')).toContainText('bei 149,00 €'); await expect(page.locator('.entries li')).toContainText('E-Mail gesendet'); await expect(page.locator('main')).toContainText('Zuletzt automatisch geprüft')
  await page.getByRole('button', { name: 'Erneut aktivieren' }).click(); await expect(page.locator('.entries li')).toContainText('Wird scharf')
  await run(); expect(await mine()).toHaveLength(1) // Kurs liegt noch unter der Grenze
  await set(160); await run(); await set(140); await mock(page, { mailDown: true }); await run(); expect(await mine()).toHaveLength(1)
  await page.reload(); await expect(page.locator('.entries li')).toContainText('E-Mail nicht gesendet')
  await mock(page, { mailDown: false }); await run(); expect(await mine()).toHaveLength(2)
  // veraltete Kurse lösen nicht aus
  await page.getByRole('button', { name: 'Erneut aktivieren' }).click(); await sql(page, 'update public.alerts set waiting = false'); await mock(page, { down: true, staleCache: true }); await run(); expect(await mine()).toHaveLength(2)
  await mock(page, { down: false }); await page.getByRole('button', { name: 'Ausschalten' }).click(); await expect(page.getByRole('heading', { name: 'Ausgeschaltet' })).toBeVisible(); await run(); expect(await mine()).toHaveLength(2)
})

test('Privatmodus: keine Beträge in keiner Ansicht, Prozente bleiben, Daten unverändert', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Demo ansehen' }).click()
  await expect(page.locator('.big')).toContainText('€'); const before = await page.locator('.big').textContent()
  await page.getByRole('button', { name: 'Beträge ausblenden' }).click()
  await expect(page.locator('.big')).toHaveText('•••••• €'); await page.getByText('Weitere Kennzahlen').click()
  const id = await page.locator('section[aria-labelledby=groesste] li a').first().getAttribute('href')
  // Geldbeträge in Euro dürfen nur noch als Börsenkurs vorkommen
  for (const h of ['', 'portfolio', id!.slice(2), 'auswertung', 'auswertung/dividenden', 'auswertung/freibetrag', 'auswertung/bericht', 'buchungen']) {
    await goto(page, h); await page.waitForTimeout(400)
    for (const s of await page.locator('details').all()) await s.evaluate(e => { (e as HTMLDetailsElement).open = true })
    const leaks = await page.evaluate(() => {
      const out: string[] = [], skip = '.c-price, .moves small.quiet, .lead-main .big, section[aria-labelledby=kurs], section[aria-labelledby=ziele], section[aria-labelledby=angaben]'
      const w = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT)
      for (let x = w.nextNode(); x; x = w.nextNode()) if (/\d[\d.]*,\d\d\s€|\d Stück/.test(x.textContent!) && !(location.hash.includes('aktie') ? x.parentElement!.closest(skip) : x.parentElement!.closest(skip.replace('.lead-main .big, ', '')))) out.push(x.parentElement!.textContent!)
      return out
    })
    // Kurs je Stück in Buchungslisten ist ein Börsenkurs, gesetzlicher Freibetrag ist allgemein bekannt
    expect(leaks.filter(l => !/••• ×|^Kauf: |^Verkauf: |je Person|für eine Person|je Aktie/.test(l) && !/^\d+,\d+\s€$/.test(l)), h).toEqual([])
    if (h !== 'buchungen') await expect(page.locator('main')).toContainText('%')
  }
  await goto(page, id!.slice(2)); await page.getByRole('button', { name: 'Verkaufen' }).click(); await page.getByRole('button', { name: 'Alle verkaufen' }).click()
  expect(await page.getByLabel('Stück', { exact: true }).evaluate(e => getComputedStyle(e).getPropertyValue('-webkit-text-security'))).toBe('disc')
  await page.getByLabel('Kurs je Stück').fill('130'); await expect(page.locator('.preview')).toContainText('••••••'); await page.getByRole('button', { name: 'Abbrechen' }).click()
  await goto(page, ''); await page.reload(); await page.getByRole('button', { name: 'Demo ansehen' }).click(); await expect(page.locator('.big')).toHaveText('•••••• €')
  await page.getByRole('button', { name: 'Beträge ausblenden' }).click(); await expect(page.locator('.big')).toHaveText(before!)
})

test('Datenbank noch nicht erweitert: alles Bisherige läuft, neue Bereiche erklären den nächsten Schritt', async ({ page }) => {
  for (const t of ['user_settings*', 'tax_years*', 'alerts*', 'transaction_log*']) await page.route(`**/rest/v1/${t}`, r => r.fulfill({ status: 404, json: { code: 'PGRST205', message: `Could not find the table 'public.${t}' in the schema cache` } }))
  await page.route('**/rpc/depot_version', r => r.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } }))
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 2, 100]])
  await expect(page.locator('.big')).toHaveText('400,00 €'); await page.getByRole('button', { name: 'Marktvergleich' }).click(); await expect(page.locator('.versus')).toBeVisible()
  await goto(page, 'watchlist/alarme'); await expect(page.locator('main')).toContainText('einmal die Datenbank erweitern')
  await goto(page, 'auswertung/freibetrag'); await expect(page.locator('.big')).toHaveText('1.000,00 €'); await expect(page.locator('main')).toContainText('einmal die Datenbank erweitern')
  await goto(page, 'import'); await csv(page, 'a.csv', 'Datum;Art;Symbol;Stück;Kurs\n03.02.2026;Kauf;SAP.DE;5;100,50\n'); await page.getByRole('button', { name: '1 Buchung importieren' }).click(); await page.getByRole('button', { name: 'Jetzt importieren' }).click(); await expect(page.locator('.result')).toBeVisible()
})

test('Neue Seiten auf 320 und 390 px ohne Überlauf', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Demo ansehen' }).click()
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const h of ['', 'portfolio', 'charts', 'auswertung', 'auswertung/dividenden', 'auswertung/freibetrag', 'auswertung/bericht', 'watchlist/alarme', 'import']) { await goto(page, h); await page.waitForTimeout(300); await noOverflow(page); if (width === 390) await page.screenshot({ path: `/tmp/m-${h.replace('/', '-') || 'start'}.png`, fullPage: true }) }
    await goto(page, 'import'); await csv(page, 'scalable.csv', SCALABLE.replaceAll('DE0007164600', 'NLE.DEMO').replaceAll('\nSAP', '')); await page.waitForTimeout(500); await noOverflow(page); if (width === 390) await page.screenshot({ path: '/tmp/m-import2.png', fullPage: true })
    await goto(page, '')
    await page.getByRole('button', { name: 'Marktvergleich' }).click(); await expect(page.locator('.versus')).toBeVisible(); await noOverflow(page); await page.reload(); await page.getByRole('button', { name: 'Demo ansehen' }).click()
  }
})

test('Änderungsverlauf: geänderte und gelöschte Buchungen bleiben sichtbar und lassen sich zurückholen', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 2, 100.123456789], ['SAP.DE', 'EUR', 'sell', '2025-02-03', 1, 120], ['BMW.DE', 'EUR', 'buy', '2025-01-06', 3, 50]])
  await goto(page, 'buchungen'); const li = (t: string) => page.locator('.entries').first().locator('li', { hasText: t })
  await li('SAP.DE').filter({ hasText: 'Verkauf' }).getByRole('button', { name: 'Ändern' }).click(); await page.getByLabel('Kurs je Stück').fill('125'); await page.getByRole('button', { name: 'Änderung speichern' }).click(); await done(page)
  await li('SAP.DE').filter({ hasText: 'Verkauf' }).getByRole('button', { name: 'Löschen' }).click(); await page.getByRole('button', { name: 'Buchung löschen' }).click(); await done(page)
  await page.getByText('Geänderte und gelöschte Buchungen').click(); const log = page.locator('.log li')
  await expect(log).toHaveCount(2); await expect(log.first()).toContainText('Gelöscht'); await expect(log.last()).toContainText('120,00 €'); await expect(log.last()).toContainText('125,00 €')
  await log.first().getByRole('button', { name: 'Wiederherstellen' }).click(); await expect(page.getByRole('status')).toContainText('wiederhergestellt'); await expect(li('125,00 €')).toHaveCount(1); await expect(log.first()).toContainText('Wieder vorhanden')
  // ganze Aktie löschen: ihre Buchungen stehen einzeln im Verlauf, Wiederherstellen legt die Aktie neu an, ohne Rundung
  await sql(page, `delete from public.securities s using auth.users u where u.id=s.user_id and u.email='${email}' and s.symbol='SAP.DE'`); await page.reload(); await page.getByText('Geänderte und gelöschte Buchungen').click()
  await expect(log).toHaveCount(4); await log.filter({ hasText: /Kauf vom/ }).getByRole('button', { name: 'Wiederherstellen' }).click(); await expect(page.getByRole('status')).toContainText('wiederhergestellt')
  expect(await sql(page, `select t.price::text p from public.transactions t join auth.users u on u.id=t.user_id join public.securities s on s.id=t.security_id where u.email='${email}' and s.symbol='SAP.DE'`)).toEqual([{ p: '100.123456789' }])
})
test('Abgleich lädt Buchungen nur bei Änderungen neu', async ({ page }) => {
  test.setTimeout(110_000)
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 2, 100]]); await expect(page.locator('.big')).toHaveText('400,00 €')
  let versions = 0, loads = 0; page.on('request', r => { if (r.url().includes('/rpc/depot_version')) versions++; if (r.url().includes('/rest/v1/transactions?')) loads++ })
  await expect.poll(() => versions, { timeout: 40_000 }).toBeGreaterThan(0); await page.waitForTimeout(500); expect(loads).toBe(0)
  await sql(page, `update public.transactions t set quantity=3 from auth.users u where u.id=t.user_id and u.email='${email}'`)
  await expect(page.locator('.big')).toHaveText('600,00 €', { timeout: 40_000 }); expect(loads).toBe(1)
})

test('Fehlender Aktiensplit ist auf der Startseite sichtbar, lässt sich dort buchen oder bestätigen', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['NVDA', 'USD', 'buy', '2024-05-06', 2, 900], ['SAP.DE', 'EUR', 'buy', '2025-01-06', 1, 100]])
  const row = page.locator('.positions tbody tr', { hasText: 'NVDA' }), note = page.locator('.splits')
  await expect(page.locator('.headline')).toContainText('ein Aktiensplit fehlt'); await expect(note).toContainText('NVDA AG'); await goto(page, 'portfolio')
  await expect(row).toContainText('Split 1 zu 10 fehlt'); await expect(row).toContainText('vorläufig'); await expect(row).toHaveClass('attention'); await expect(row.locator('.c-gain .neg')).toHaveCount(0)
  await expect(page.locator('.positions tbody tr', { hasText: 'SAP.DE' })).not.toHaveClass('attention')
  await expect(note).toContainText('NVDA AG: Aktiensplit 1 zu 10 am 10.06.2024'); await page.screenshot({ path: '/tmp/split.png' })
  for (const width of [320, 390]) { await page.setViewportSize({ width, height: 844 }); await noOverflow(page) } await page.screenshot({ path: '/tmp/split-m.png', fullPage: true })
  // bestätigen blendet dauerhaft aus
  await note.getByRole('button', { name: 'Ist schon eingerechnet' }).click(); await expect(note).toHaveCount(0); await page.reload(); await expect(page.locator('.spark.pos, .spark.neg').first()).toBeVisible(); await page.waitForTimeout(500); await expect(note).toHaveCount(0)
  await sql(page, `delete from public.user_settings s using auth.users u where u.id=s.user_id and u.email='${email}'`); await page.reload()
  await note.getByRole('button', { name: 'Split buchen' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Aktiensplit buchen' }).click(); await done(page)
  await expect(note).toHaveCount(0); await expect(row).toContainText('20 Stück'); await expect(row.locator('.c-gain .pos').first()).toBeVisible(); await expect(row).not.toContainText('fehlt') // 20 × 120 statt 2 × 120 USD
})

test('CSV-Import: Umzug, Gratisaktien, Storno, verschwundene Aktie ohne Kurs', async ({ page }) => {
  const email = await login(page), l = (date: string, type: string, ref: string, name: string, isin: string, q: string, p: string, a: string, asset = 'Security') => `${date};10:00:00;Executed;"${ref}";"${name}";${asset};${type};${isin};${q};${p};${a};0,00;0,00;EUR`
  const S = 'DE0007164600', X = 'US9999999994', text = ['date;time;status;reference;description;assetType;type;isin;shares;price;amount;fee;tax;currency',
    l('2026-06-06', 'Security transfer', 'u2', 'SAP SE', S, '30', '100,00', '3.000,00'), l('2026-06-05', 'Security transfer', 'u1', 'SAP SE', S, '-30', '100,00', '-3.000,00'),
    l('2026-05-20', 'Distribution', 'CANCEL-d1', 'SAP SE', S, '', '', '-8,00', 'Cash'), l('2026-05-13', 'Distribution', 'd1', 'SAP SE', S, '', '', '8,00', 'Cash'),
    l('2026-04-10', 'Corporate action', 'k1', 'SAP SE', S, '20', '0,00', '0,00'), l('2026-03-10', 'Sell', 'v1', 'Verschwunden Corp', X, '4', '60,00', '240,00'), l('2026-02-10', 'Buy', 'x1', 'Verschwunden Corp', X, '4', '50,00', '-200,00'), l('2026-02-03', 'Buy', 'b1', 'SAP SE', S, '10', '300,00', '-3.000,00')].join('\n') + '\n'
  await goto(page, 'import'); await csv(page, 'umzug.csv', text)
  const groups = page.locator('section[aria-labelledby=papiere] li'), sap = groups.filter({ hasText: 'SAP' }), gone = groups.filter({ hasText: 'Verschwunden' })
  await sap.getByRole('button', { name: 'Vorschlag übernehmen' }).click(); await gone.getByRole('button', { name: 'Ohne Kurs übernehmen' }).click(); await expect(gone).toContainText('Ohne Kurs.')
  const rows = page.locator('.rows li'); await expect(rows.nth(0)).toContainText('Umzug'); await expect(rows.nth(3)).toContainText('storniert'); await expect(rows.nth(4)).toContainText('also 1 zu 3'); await noOverflow(page); await page.screenshot({ path: '/tmp/import59.png', fullPage: true })
  await page.getByRole('button', { name: '4 Buchungen importieren' }).click(); await page.getByRole('button', { name: 'Jetzt importieren' }).click(); await expect(page.locator('.result')).toBeVisible()
  expect(await sql(page, `select t.kind, t.ratio::float r from public.transactions t join auth.users u on u.id=t.user_id where email='${email}' order by trade_date`)).toEqual([{ kind: 'buy', r: null }, { kind: 'buy', r: null }, { kind: 'sell', r: null }, { kind: 'split', r: 3 }])
  await goto(page, ''); await expect(page.locator('main')).toContainText(/6\.000,00\s€/) // 30 × 200
  await expect(fact(page, 'Realisiert')).toHaveText('+40,00 €'); await expect(page.locator('main')).not.toContainText('Ohne Kurs und deshalb')
})

test('Verlauf bleibt vollständig, wenn ein kleiner Fondsanteil keine Kurshistorie hat', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 10, 150], ['FONDS.SG', 'EUR', 'buy', '2025-01-08', 1, 7], ['SAP.DE', 'EUR', 'buy', '2025-09-10', 10, 160]])
  await expect(fact(page, 'Eingesetztes Kapital')).toBeAttached(); const v = page.locator('section[aria-labelledby=verlauf]'); await expect(v).toContainText('Für FONDS.SG', { timeout: 15_000 }); await expect(v).not.toContainText('Lücken'); await v.getByRole('button', { name: 'Depotwert', exact: true }).click()
  await v.getByText('Als Tabelle').click(); await expect.poll(() => v.locator('tbody tr').count()).toBeGreaterThan(20)
})

test('Verlauf: Gewinn ist voreingestellt, endet beim Gesamtergebnis, die Ansicht wird gemerkt', async ({ page }) => {
  const email = await login(page); await seed(page, email, [['SAP.DE', 'EUR', 'buy', '2025-01-06', 10, 150], ['SAP.DE', 'EUR', 'buy', '2025-09-10', 10, 160], ['SAP.DE', 'EUR', 'sell', '2026-03-10', 5, 170]])
  const v = page.locator('section[aria-labelledby=verlauf]'), view = (n: string) => v.getByRole('button', { name: n, exact: true })
  await expect(view('Gewinn')).toHaveAttribute('aria-pressed', 'true'); await expect(v.locator('.value-line')).toHaveCount(1); await expect(v.locator('.legend')).toHaveText('Gewinn'); await expect(v).toContainText('Käufe und Einzahlungen verändern die Kurve nicht')
  const total = (await fact(page, 'Gesamtergebnis').textContent())!.trim(); expect(total).toMatch(/^\+7\d\d,\d\d\s€$|^\+\d/); await v.getByText('Als Tabelle').click(); await expect(v.locator('tbody tr').first()).toContainText(total)
  await v.getByRole('button', { name: '3M' }).click(); await expect(v).toContainText('im gewählten Zeitraum verdient'.split(' verdient')[0]!); await expect(v.locator('tbody tr').first()).toContainText((await v.locator('.summary b').first().textContent())!.trim())
  await view('Depotwert').click(); await expect(v.locator('.legend')).toContainText('Eingesetztes Kapital'); await page.reload(); await expect(view('Depotwert')).toHaveAttribute('aria-pressed', 'true')
})
