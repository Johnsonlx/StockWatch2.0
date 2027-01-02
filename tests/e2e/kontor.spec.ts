import { expect, test, type Page } from '@playwright/test'

/** Neue Teile des Designs „Kontor“ (6.0): Satz, Hauptfeld, Lineal, Monatstabelle, Dividendenkalender, Navigation. */
const demo = async (page: Page) => { await page.goto('/'); await page.getByRole('button', { name: 'Demo ansehen' }).click(); await expect(page.locator('.big')).toContainText('€') }
const goto = (page: Page, h: string) => page.evaluate(x => { location.hash = '#/' + x }, h)
const euro = (s: string) => Number(s.replace(/[^\d,−-]/g, '').replace(',', '.').replace('−', '-'))

test('Der Satz nennt dasselbe Ergebnis wie die Kennzahl; mit ausgeblendeten Beträgen steht kein Euro darin', async ({ page }) => {
  await demo(page); const say = page.locator('h1.say'); await expect(say).toHaveText(/^[\d.]+ Euro im (Plus|Minus), .+ am meisten$/)
  const total = euro((await page.locator('.headline .fact dd').first().textContent())!), said = Number((await say.textContent())!.match(/^[\d.]+/)![0].replace(/\./g, '')); expect(said).toBe(Math.round(Math.abs(total)))
  await page.getByRole('button', { name: 'Beträge ausblenden' }).click(); await expect(say).toHaveText(/Prozent im (Plus|Minus)|etwa beim Kaufwert/); await expect(say).not.toContainText('Euro')
})
test('Performance: Monatstabelle passt zur Jahresrendite, Risiko steht dabei, Zeitraum wirkt auf den Vergleich', async ({ page }) => {
  await demo(page); await page.getByRole('link', { name: 'Monatsrenditen und Risiko ansehen' }).click(); await expect(page.getByRole('heading', { level: 1, name: 'Performance' })).toBeVisible()
  const rows = page.locator('.heat tbody tr'); await expect(rows.first()).toBeVisible()
  for (const r of await rows.all()) { const cells = (await r.locator('td').allTextContents()).filter(t => t !== '–').map(euro), year = cells.pop()!; expect(Math.abs((cells.reduce((a, v) => a * (1 + v / 100), 1) - 1) * 100 - year)).toBeLessThan(0.8) } // Monate sind auf eine Stelle gerundet
  await expect(page.getByText('Größter Rückgang')).toBeVisible(); const v = page.locator('.versus'), before = await v.textContent(); await page.getByRole('group', { name: 'Zeitraum' }).getByRole('button', { name: '3M' }).click(); await expect(v).not.toHaveText(before!)
})
test('Watchlist: Lineal zeigt Jahrestief, Jahreshoch, Kurs und aktiven Alarm an der richtigen Stelle', async ({ page }) => {
  await demo(page); await goto(page, 'watchlist'); const r = page.locator('.ruler[data-symbol="MOOS.DEMO"]'); await expect(r).toHaveAttribute('aria-label', /Kurs .+\s€, Jahrestief .+\s€, Jahreshoch .+\s€/)
  const [now, low, high] = (await r.getAttribute('aria-label'))!.match(/[\d.]+,\d+/g)!.map(x => Number(x.replace('.', '').replace(',', '.'))) as [number, number, number], left = (s: string) => r.locator(s).evaluate(e => parseFloat((e as HTMLElement).style.left))
  expect(Math.abs((await left('b')) - ((now - low) / (high - low)) * 100)).toBeLessThan(0.1); expect(Math.abs((await left('i')) - ((80 - low) / (high - low)) * 100)).toBeLessThan(0.1)
})
test('Dividendenkalender: zwölf Monate ab jetzt, Summen passen zur Schätzung und zu den Terminen', async ({ page }) => {
  await demo(page); await goto(page, 'auswertung/dividenden'); const cal = page.getByRole('list', { name: 'Dividendenkalender' }), months = cal.getByRole('listitem'); await expect(months.first()).toContainText(new Date().toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })); expect([12, 13]).toContain(await months.count())
  const sum = (await cal.locator('p span').allTextContents()).map(euro).reduce((a, b) => a + b, 0), said = euro((await page.locator('.estimate').textContent())!); expect(Math.abs(sum - said)).toBeLessThan(1)
})
test('Navigation: am PC oben, mobil unten; beim Tippen in ein Feld macht sie Platz; aktiver Unterreiter bleibt im Bild', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 }); await demo(page); const nav = page.getByRole('navigation', { name: 'Hauptnavigation' }); expect((await nav.boundingBox())!.y).toBeLessThan(30)
  await nav.getByRole('button', { name: 'Mehr' }).click(); for (const g of ['Beobachten', 'Auswerten', 'Verwalten']) await expect(page.getByRole('dialog').getByRole('group', { name: g })).toBeVisible(); await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 800 }); const b = (await nav.boundingBox())!; expect(b.y + b.height).toBeGreaterThan(770); expect(b.y + b.height).toBeLessThanOrEqual(800)
  await goto(page, 'charts'); await page.getByRole('main').getByRole('combobox').focus(); await expect(nav).toBeHidden(); await page.getByRole('main').getByRole('combobox').blur(); await expect(nav).toBeVisible()
  await goto(page, 'auswertung/bericht'); const t = page.getByRole('navigation', { name: 'Auswertung' }).getByRole('link', { name: 'Jahresbericht' }); await expect(t).toBeInViewport({ ratio: 0.95 })
  // Der letzte Inhalt der Seite liegt nicht unter den Reitern
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); const foot = (await page.locator('footer p').last().boundingBox())!; expect(foot.y + foot.height).toBeLessThanOrEqual((await nav.boundingBox())!.y)
})
