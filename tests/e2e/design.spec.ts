import { expect, test, type Page } from '@playwright/test'

const PAGES = ['', 'portfolio', 'aktie/FJRB.DEMO', 'charts', 'watchlist', 'watchlist/alarme', 'auswertung', 'auswertung/dividenden', 'auswertung/freibetrag', 'buchungen', 'import', 'einstellungen']
const goto = (page: Page, h: string) => page.evaluate(x => { location.hash = '#/' + x }, h)
const demo = async (page: Page) => { await page.goto('/'); await page.getByRole('button', { name: 'Demo ansehen' }).click(); await expect(page.locator('.big')).toBeVisible() }
const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme)

/** Misst jeden sichtbaren Text gegen den tatsächlich dahinterliegenden Hintergrund (WCAG AA). */
const contrast = (page: Page) => page.evaluate(() => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const rgb = (c: string) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data] }
  const lum = (c: number[]) => { const [r, g, b] = c.slice(0, 3).map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
  const back = (e: Element | null): number[] => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] === 255) return c } return [255, 255, 255] }
  const bad = new Set<string>(); let n = 0
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let t = w.nextNode(); t; t = w.nextNode()) {
    const e = t.parentElement!, s = getComputedStyle(e)
    if (!t.textContent!.trim() || !e.checkVisibility() || e.closest('script,style,.skip,:disabled')) continue
    const svg = e.closest('svg'), pill = e.closest('.now')?.querySelector('rect'), a = lum(rgb(svg ? s.fill : s.color)), b = lum(pill ? rgb(getComputedStyle(pill).fill) : back(svg ? svg.parentElement : e)), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), px = parseFloat(s.fontSize)
    n++; if (ratio < (px >= 24 ? 3 : 4.5)) bad.add(`${ratio.toFixed(2)} ${e.getAttribute('class') || e.tagName}: ${t.textContent!.slice(0, 40)}`)
  }
  return { n, bad: [...bad] }
})
for (const scheme of ['light', 'dark'] as const) test(`Kontrast auf allen Seiten und im Dialog, ${scheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' }); await demo(page); expect(await theme(page)).toBe(scheme); let total = 0
  for (const h of PAGES) { await goto(page, h); await page.waitForTimeout(350); const c = await contrast(page); total += c.n; expect.soft(c.bad, h).toEqual([]) }
  await goto(page, ''); await page.getByRole('button', { name: 'Marktvergleich' }).click(); await expect(page.locator('.versus')).toBeVisible(); expect.soft((await contrast(page)).bad, 'Vergleich').toEqual([])
  await page.getByRole('button', { name: 'Buchung erfassen' }).click(); expect.soft((await contrast(page)).bad, 'Dialog').toEqual([])
  console.log(`${scheme}: ${total} Texte gemessen`); expect(total).toBeGreaterThan(300)
})
test('Umschalten: sofort, gespeichert, überall gleich, folgt dem Gerät', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' }); await demo(page)
  await page.getByRole('button', { name: 'Dunkles Design einschalten' }).click(); await expect.poll(() => theme(page)).toBe('dark')
  await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', '#080f26')
  // schon vor dem Start der Anwendung richtig, sonst blitzt die Seite hell auf
  await page.route('**/assets/*.js', r => r.abort()); await page.reload(); expect(await theme(page)).toBe('dark'); await page.unroute('**/assets/*.js')
  await demo(page); expect(await theme(page)).toBe('dark')
  await goto(page, 'einstellungen'); const g = page.getByRole('group', { name: 'Darstellung' }); await expect(g.getByRole('button', { name: 'Dunkel' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Helles Design einschalten' }).click(); await expect(g.getByRole('button', { name: 'Hell', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await g.getByRole('button', { name: 'Wie das Gerät' }).click(); await page.emulateMedia({ colorScheme: 'dark' }); await expect.poll(() => theme(page)).toBe('dark'); await page.emulateMedia({ colorScheme: 'light' }); await expect.poll(() => theme(page)).toBe('light')
})
test('Bewegung: Einblenden nur einmal, abschaltbar, bremst den Chartwechsel nicht', async ({ page }) => {
  await demo(page); await expect(page.locator('.dash.first')).toHaveCount(1); await goto(page, 'portfolio'); await expect(page.locator('.positions')).toBeVisible(); await goto(page, ''); await expect(page.locator('.dash')).toBeVisible(); await expect(page.locator('.dash.first')).toHaveCount(0)
  await goto(page, 'charts'); await expect(page.locator('.value-line')).toBeVisible(); expect(await page.locator('.chart').evaluate(e => e.getAnimations({ subtree: true }).length)).toBe(0)
  const ms = await page.evaluate(async () => { const names = [...document.querySelectorAll<HTMLAnchorElement>('.switch a')].slice(0, 5).map(a => a.getAttribute('href')!), t = performance.now(); for (const n of names) { location.hash = n; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) } return (performance.now() - t) / names.length })
  console.log(`Chartwechsel im Mittel ${ms.toFixed(0)} ms`); expect(ms).toBeLessThan(400)
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.getByRole('button', { name: 'Buchung erfassen' }).click(); await expect(page.getByRole('dialog')).toBeVisible()
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
})
test('Weitere Kennzahlen klappen auf und zu, ohne neue Kurse wird nichts hervorgehoben', async ({ page }) => {
  await demo(page); const k = page.locator('.more .fact').first(); await expect(k).toBeHidden(); await page.getByText('Weitere Kennzahlen').click(); await expect(k).toBeVisible(); await page.getByText('Weitere Kennzahlen').click(); await expect(k).toBeHidden()
  await expect(page.locator('.changed')).toHaveCount(0)
})
