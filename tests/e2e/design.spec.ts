import { expect, test, type Page } from '@playwright/test'

const PAGES = ['', 'portfolio', 'aktie/FJRB.DEMO', 'charts', 'watchlist', 'watchlist/alarme', 'nachrichten', 'nachrichten/depot', 'auswertung/performance', 'auswertung', 'auswertung/dividenden', 'auswertung/freibetrag', 'auswertung/bericht', 'buchungen', 'depots', 'sparplaene', 'import', 'einstellungen', 'impressum', 'datenschutz', 'hinweise', 'hilfe']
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
const LOOKS = [['light', 'Hell'], ['alt', 'Alternativ'], ['dark', 'Dunkel']] as const
/** Schieferblau gibt es nur in den Einstellungen */
const ALL = [...LOOKS, ['blue', 'Schieferblau']] as const
const choose = async (page: Page, name: string) => { if (name !== 'Schieferblau') return pick(page, name).click(); await goto(page, 'einstellungen'); await page.getByRole('group', { name: 'Darstellung' }).getByRole('button', { name }).click(); await goto(page, ''); await expect(page.locator('.hero')).toBeVisible() }
const pick = (page: Page, name: string) => page.getByRole('radiogroup', { name: 'Design' }).getByRole('radio', { name })
/** Helligkeit 0 bis 100 (CIE L*) einer Farbvariable */
const light = (page: Page, name: string, at = ':root') => page.evaluate(([n, a]) => { const x = document.createElement('canvas').getContext('2d')!; x.fillStyle = getComputedStyle(document.querySelector(a!)!).getPropertyValue(n!); x.fillRect(0, 0, 1, 1); const [r, g, b] = [...x.getImageData(0, 0, 1, 1).data].map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 116 * Math.cbrt(0.2126 * r! + 0.7152 * g! + 0.0722 * b!) - 16 }, [name, at])
for (const [look, name] of ALL) test(`Kontrast auf allen Seiten und im Dialog, ${name}`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await demo(page); await choose(page, name); expect(await theme(page)).toBe(look); let total = 0
  for (const h of PAGES) { await goto(page, h); await page.waitForTimeout(350); const c = await contrast(page); total += c.n; expect.soft(c.bad, h).toEqual([]) }
  await goto(page, ''); await page.getByRole('button', { name: 'Depotwert', exact: true }).click(); await expect(page.locator('.legend')).toContainText('Eingesetztes Kapital'); expect.soft((await contrast(page)).bad, 'Depotwert').toEqual([])
  await page.getByRole('button', { name: 'Marktvergleich' }).click(); await expect(page.locator('.versus')).toBeVisible(); expect.soft((await contrast(page)).bad, 'Vergleich').toEqual([])
  await page.getByRole('button', { name: 'Buchung erfassen' }).click(); expect.soft((await contrast(page)).bad, 'Dialog').toEqual([])
  console.log(`${name}: ${total} Texte gemessen`); expect(total).toBeGreaterThan(300)
})
test('Hell dunkler, Dunkel heller als in 5.0, Alternativ mit eigenem Farbton, Hauptfeld je Design eigen', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await demo(page); const L: Record<string, number> = {}, hero = new Set<string>()
  for (const [look, name] of ALL) {
    await choose(page, name); L[look] = await light(page, '--bg')
    const bg = (s: string) => page.locator(s).evaluate(e => getComputedStyle(e).backgroundColor); const own = await bg('.hero'); expect(own, `${name}: Hauptfeld hebt sich vom Hintergrund ab`).not.toBe(await bg('body')); hero.add(await bg('.hero'))
  }
  expect(hero.size).toBe(4)
  // 5.0: Hell 97, Dunkel 5
  expect(L.light).toBeGreaterThan(90); expect(L.light).toBeLessThan(96); expect(L.dark).toBeGreaterThan(11); expect(L.dark).toBeLessThan(22); // beide liegen klar zwischen Hell und Dunkel
  for (const k of ['alt', 'blue']) { expect(L[k]).toBeLessThan(L.light! - 20); expect(L[k]).toBeGreaterThan(L.dark! + 20) }
})
test('Umschalten zwischen drei Designs: ohne Neuladen, gespeichert, überall gleich, folgt dem Gerät', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' }); await demo(page); await page.evaluate(() => { (window as any).same = true })
  for (const [look, name] of [...LOOKS].reverse()) {
    await pick(page, name).click(); await expect.poll(() => theme(page)).toBe(look); await expect(pick(page, name)).toHaveAttribute('aria-checked', 'true'); await expect(page.locator('.themes [aria-checked=true]')).toHaveCount(1)
    expect(await page.locator('meta[name=theme-color]').getAttribute('content')).toBe(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()))
  }
  expect(await page.evaluate(() => (window as any).same)).toBe(true)
  for (const [look, name] of LOOKS) {
    await pick(page, name).click()
    // schon vor dem Start der Anwendung richtig, sonst blitzt die Seite kurz falsch auf
    await page.route('**/assets/*.js', r => r.abort()); await page.reload(); expect(await theme(page)).toBe(look); await page.unroute('**/assets/*.js')
    await demo(page); expect(await theme(page)).toBe(look)
  }
  // wer in 5.1 „Mittel“ gewählt hatte, bekommt „Alternativ“
  await page.evaluate(() => localStorage.setItem('stockwatch.theme', 'mid')); await demo(page); await page.reload(); expect(await theme(page)).toBe('alt'); await demo(page); await pick(page, 'Dunkel').click()
  await goto(page, 'einstellungen'); const g = page.getByRole('group', { name: 'Darstellung' }); await expect(g.getByRole('button')).toHaveCount(5); await expect(g.getByRole('button', { name: 'Dunkel' })).toHaveAttribute('aria-pressed', 'true')
  await pick(page, 'Alternativ').click(); await expect(g.getByRole('button', { name: 'Alternativ' })).toHaveAttribute('aria-pressed', 'true')
  // Schieferblau: nur hier, bleibt nach dem Neuladen, oben ist dann keines der drei gewählt, der Wechsel zurück geht
  await expect(page.locator('.themes [role=radio]')).toHaveCount(3); await g.getByRole('button', { name: 'Schieferblau' }).click(); await expect.poll(() => theme(page)).toBe('blue'); await expect(page.locator('.themes [aria-checked=true]')).toHaveCount(0)
  await page.route('**/assets/*.js', r => r.abort()); await page.reload(); expect(await theme(page)).toBe('blue'); await page.unroute('**/assets/*.js'); await demo(page); expect(await theme(page)).toBe('blue'); await pick(page, 'Hell').click(); await expect.poll(() => theme(page)).toBe('light'); await goto(page, 'einstellungen')
  await g.getByRole('button', { name: 'Wie das Gerät' }).click(); await expect.poll(() => theme(page)).toBe('light'); await page.emulateMedia({ colorScheme: 'dark' }); await expect.poll(() => theme(page)).toBe('dark'); await page.emulateMedia({ colorScheme: 'light' }); await expect.poll(() => theme(page)).toBe('light')
})
test('Bewegung: Einblenden nur einmal, abschaltbar, bremst den Chartwechsel nicht', async ({ page }) => {
  await demo(page); await expect(page.locator('.dash.first')).toHaveCount(1); await goto(page, 'portfolio'); await expect(page.locator('.positions')).toBeVisible(); await goto(page, ''); await expect(page.locator('.dash')).toBeVisible(); await expect(page.locator('.dash.first')).toHaveCount(0)
  await goto(page, 'charts'); await expect(page.locator('.value-line')).toBeVisible(); expect(await page.locator('.chart').evaluate(e => e.getAnimations({ subtree: true }).length)).toBe(0)
  const ms = await page.evaluate(async () => { const names = [...document.querySelectorAll<HTMLAnchorElement>('.switch a')].slice(0, 5).map(a => a.getAttribute('href')!), t = performance.now(); for (const n of names) { location.hash = n; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) } return (performance.now() - t) / names.length })
  console.log(`Chartwechsel im Mittel ${ms.toFixed(0)} ms`); expect(ms).toBeLessThan(400)
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.getByRole('button', { name: 'Buchung erfassen' }).click(); await expect(page.getByRole('dialog')).toBeVisible()
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
})
test('Ohne neue Kurse wird nichts hervorgehoben', async ({ page }) => {
  await demo(page); await expect(page.locator('.headline .fact').first()).toBeVisible()
  await expect(page.locator('.changed')).toHaveCount(0)
})
test('Aktienreihe in den Charts: schlanke Leiste ziehen, anklicken, Reihe ziehen, Auswahl im Bild', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 900 }); await demo(page); await goto(page, 'charts')
  const row = page.getByRole('group', { name: 'Depot' }), track = row.locator('.scroller-row'), bar = row.locator('.scroller-bar'), thumb = row.locator('.scroller-thumb'), left = () => track.evaluate(e => e.scrollLeft), end = await track.evaluate(e => e.scrollWidth - e.clientWidth)
  expect(end).toBeGreaterThan(40); await expect(bar).toBeVisible(); expect(await track.evaluate(e => (e as HTMLElement).offsetHeight - e.clientHeight)).toBe(0) // keine Leiste des Browsers
  const h = async () => (await thumb.boundingBox())!.height, thin = await h(), b = (await bar.boundingBox())!, t = (await thumb.boundingBox())!, y = b.y + b.height / 2
  await thumb.hover(); await expect.poll(h).toBeGreaterThan(thin)
  // Griff ziehen: der Balken folgt dem Zeiger
  await page.mouse.move(t.x + 20, y); await page.mouse.down(); await page.mouse.move(t.x + 60, y, { steps: 4 }); expect(Math.abs((await thumb.boundingBox())!.x - (t.x + 40))).toBeLessThan(3); await page.mouse.move(478, y, { steps: 4 }); await expect.poll(async () => Math.abs((await left()) - end)).toBeLessThan(2); await page.mouse.up()
  await page.mouse.move(b.x + 5, y); expect(Math.abs((await left()) - end)).toBeLessThan(2) // losgelassen ist losgelassen
  await page.mouse.click(b.x + 5, y); await expect.poll(left).toBeLessThan(5)
  // Reihe ziehen verschiebt, öffnet aber keine Aktie
  const url = page.url(), r = (await track.boundingBox())!
  await page.mouse.move(r.x + 200, r.y + 25); await page.mouse.down(); await page.mouse.move(r.x + 120, r.y + 25, { steps: 5 }); await page.mouse.up(); await expect.poll(left).toBeGreaterThan(30); expect(page.url()).toBe(url)
  // Auswahl rückt ganz ins Bild
  await row.getByRole('link').first().focus(); for (let i = 1; i < await row.getByRole('link').count(); i++) await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await expect(row.getByRole('link').last()).toHaveAttribute('aria-current', 'true'); await page.waitForTimeout(500)
  const l = (await row.getByRole('link').last().boundingBox())!; expect(l.x + l.width).toBeLessThanOrEqual(r.x + r.width + 1)
  await page.setViewportSize({ width: 1700, height: 900 }); await expect(bar).toHaveCount(0)
})
test('Kennzahlen im Dashboard bleiben bei jeder Fensterbreite in ihrer Fläche', async ({ page }) => {
  await demo(page)
  for (let width = 280; width <= 1700; width += 20) {
    await page.setViewportSize({ width, height: 900 })
    const out = await page.evaluate(() => [...document.querySelectorAll('.headline .fact')].flatMap(f => { const r = document.createRange(), box = f.getBoundingClientRect(); return [...f.children].filter(c => { r.selectNodeContents(c); return r.getBoundingClientRect().right > box.right + 0.5 }).map(c => c.textContent) }))
    expect.soft(out, `${width} px`).toEqual([])
  }
})
