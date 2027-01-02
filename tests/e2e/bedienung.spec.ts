/** 5.15: Jeder Knopf tut etwas, jeder Dialog lässt sich mit der Tastatur schließen, jeder interne Link führt zu einer Seite mit eigenem Titel. */
import { expect, test, type Page } from '@playwright/test'

const PAGES = ['', 'portfolio', 'aktie/FJRB.DEMO', 'charts', 'watchlist', 'watchlist/alarme', 'auswertung/performance', 'auswertung', 'auswertung/dividenden', 'auswertung/freibetrag', 'auswertung/bericht', 'buchungen', 'depots', 'sparplaene', 'import', 'einstellungen', 'hilfe']
const demo = async (page: Page) => { await page.goto('/'); await page.getByRole('button', { name: 'Demo ansehen' }).click(); await expect(page.locator('.big')).toBeVisible() }
const goto = async (page: Page, h: string) => { await page.evaluate(x => { location.hash = '#/' + x }, h); await expect(page.locator('main h1').first()).toBeVisible(); await page.waitForTimeout(250) }
const BUTTONS = 'main button:visible:enabled, header button:visible:enabled'
/** Zustand der Seite: Inhalt, Adresse, Meldungen und alles, was nach außen geht */
const state = (page: Page) => page.evaluate(() => document.documentElement.outerHTML.replace(/ (class|style)="[^"]*"/g, '') + document.documentElement.dataset.theme + location.hash + JSON.stringify((window as any).__out ?? []))

for (const [name, width, height] of [['PC', 1366, 768], ['Smartphone', 390, 844]] as const) test(`Jeder Knopf auf jeder Seite bewirkt etwas, Dialoge schließen mit Escape und geben den Fokus zurück, ${name}`, async ({ page }) => {
  test.setTimeout(900_000); const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !m.text().includes('interactive-widget')) errors.push(m.text()) })
  await page.addInitScript(() => { const out: string[] = (window as any).__out = []; window.print = () => { out.push('print') }; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) out.push('datei ' + this.download); else click.call(this) }; const pick = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type === 'file') out.push('dateiauswahl'); else pick.call(this) } })
  await page.setViewportSize({ width, height }); await page.emulateMedia({ reducedMotion: 'reduce' }); await demo(page)
  const dead: string[] = [], keep: string[] = [], lost: string[] = []; let clicked = 0
  for (const h of PAGES) {
    await goto(page, h); const n = await page.locator(BUTTONS).count(), seen = new Set<string>()
    for (let i = 0; i < n; i++) {
      if (await page.locator(BUTTONS).count() !== n || !(await page.evaluate(() => location.hash)).endsWith('/' + h)) { await goto(page, 'impressum'); await goto(page, h) }
      const b = page.locator(BUTTONS).nth(i); if (!await b.count()) continue
      const info = await b.evaluate(e => ({ text: (e.getAttribute('aria-label') || e.textContent || '').trim(), on: e.getAttribute('aria-pressed') === 'true' || e.getAttribute('aria-checked') === 'true', name: e.closest('li,tr')?.className ?? '' }))
      if (info.on || info.text === 'Demo beenden' || seen.has(info.text + info.name)) continue // schon gewählt; gleiche Zeilen einer Liste nur einmal
      seen.add(info.text + info.name); const where = `/${h}: ${info.text}`, before = await state(page)
      await b.click(); clicked++; await page.waitForTimeout(120); let after = await state(page); if (after === before) { await page.waitForTimeout(700); after = await state(page) }
      if (after === before) dead.push(where)
      const d = page.locator('dialog[open]')
      if (await d.count()) {
        if (!await d.evaluate(e => e.contains(document.activeElement))) lost.push(where + ' (Fokus nicht im Dialog)')
        await page.keyboard.press('Escape'); await page.waitForTimeout(80)
        if (await d.count()) { keep.push(where); await page.reload(); await demo(page); await goto(page, h) }
        else if (!await b.evaluate(e => e === document.activeElement).catch(() => true)) lost.push(where)
      }
    }
  }
  console.log(`${name}: ${clicked} Knöpfe bedient`); expect(clicked).toBeGreaterThan(80)
  expect.soft(dead, 'ohne sichtbare Wirkung').toEqual([]); expect.soft(keep, 'Escape schließt nicht').toEqual([]); expect.soft(lost, 'Fokus nach dem Dialog verloren').toEqual([]); expect.soft(errors, 'Fehler in der Konsole').toEqual([])
})

test('Jeder interne Link führt zu einer Seite mit Überschrift und eigenem Titel', async ({ page }) => {
  test.setTimeout(240_000); await demo(page); const links = new Set<string>(), titles = new Map<string, string>()
  for (const h of PAGES) { await goto(page, h); for (const l of await page.locator('a[href^="#/"]').evaluateAll(a => a.map(x => x.getAttribute('href')!.slice(2)))) links.add(l) }
  for (const l of links) { await goto(page, l); const h1 = await page.locator('main h1').first().textContent(); expect.soft(await page.title(), l).toMatch(/.+ – StockWatch$/); if (l !== '' && !l.startsWith('aktie') && !l.startsWith('charts/')) { const t = await page.title(); expect.soft(titles.has(t) ? `${titles.get(t)} und ${l}` : '', `doppelter Titel „${t}“`).toBe(''); titles.set(t, l) }; expect.soft(h1, l).toBeTruthy(); if (/^(portfolio|charts|watchlist|buchungen|depots|import)$/.test(l)) expect(await page.locator('main').textContent()).not.toContain('Depotwert je') }
  console.log(`${links.size} Ziele geprüft`)
})

test('Hilfe: aufklappen mit Maus und Tastatur, suchen, direkter Link zu einer Frage, 320 px ohne Überlauf', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 }); await page.goto('/#/hilfe'); const q = (t: string) => page.locator('details', { has: page.getByText(t, { exact: true }) })
  await expect(q('Wie fange ich an?')).not.toHaveAttribute('open'); await page.getByText('Wie fange ich an?').click(); await expect(q('Wie fange ich an?')).toContainText('deinen ersten Kauf'); await expect(q('Wie fange ich an?').locator('.answer')).toBeVisible(); await page.getByText('Wie fange ich an?').click(); await expect(q('Wie fange ich an?').locator('.answer')).toBeHidden()
  await q('Wie kommt StockWatch auf den Startbildschirm?').locator('summary').focus(); await page.keyboard.press('Enter'); await expect(q('Wie kommt StockWatch auf den Startbildschirm?').locator('.answer')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  const s = page.getByRole('searchbox'); await s.fill('gestohlen'); await expect(page.getByRole('status').first()).toHaveText('1 passende Antwort'); await expect(page.locator('.faq details')).toHaveCount(1); await expect(q('Mein Handy ist weg. Was tun?').locator('.answer')).toBeVisible()
  await s.fill('qwertz'); await expect(page.locator('main')).toContainText('Keine passende Antwort'); await expect(page.getByRole('heading', { name: 'Deine Frage ist nicht dabei?' })).toBeVisible(); await s.fill(''); await expect(page.locator('.faq details')).toHaveCount(29)
  await page.goto('/#/hilfe/fifo'); await expect(q('Welche Stücke gelten bei einem Teilverkauf als verkauft?').locator('.answer')).toBeInViewport(); await expect(page).toHaveTitle('Hilfe – StockWatch')
  await q('Welche Stücke gelten bei einem Teilverkauf als verkauft?').locator('summary').evaluate(e => e.focus({ focusVisible: true } as FocusOptions)); /* wie mit der Tastatur; Firefox unterscheidet das */ expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).not.toBe('none')
})
test('Breite Tabellen am Smartphone zeigen, dass rechts noch Spalten folgen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await demo(page); await goto(page, 'auswertung/bericht'); await page.getByLabel('Jahr', { exact: true }).selectOption(new Date(Date.now() - 31 * 86_400_000).toISOString().slice(0, 4)) /* im Januar liegen die Demoverkäufe im Vorjahr */; const t = page.getByRole('region', { name: 'Verkäufe, seitlich verschiebbar' })
  await expect(t).toHaveClass(/more-right/); await expect(page.getByText('Seitlich wischen').first()).toBeVisible(); await t.evaluate(e => { e.scrollLeft = 9999 }); await expect(t).not.toHaveClass(/more-right/)
  await page.setViewportSize({ width: 1366, height: 768 }); await expect(page.getByText('Seitlich wischen')).toHaveCount(0)
})
