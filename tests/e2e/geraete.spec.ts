import { expect, test, type Page } from '@playwright/test'

/** Breite × Höhe in CSS-Pixeln, wie sie der Browser meldet */
const SCREENS: [string, number, number][] = [
  ['Galaxy Fold außen', 280, 653], ['iPhone SE 1', 320, 568], ['Galaxy S', 360, 740], ['iPhone SE 3', 375, 667], ['iPhone 14', 390, 844], ['Pixel 7', 412, 915], ['iPhone Pro Max', 430, 932],
  ['iPhone SE 1 quer', 568, 320], ['iPhone SE 3 quer', 667, 375], ['iPhone 14 quer', 844, 390], ['Pixel quer', 915, 412],
  ['Fold offen', 673, 841], ['iPad mini', 744, 1133], ['iPad', 820, 1180], ['iPad quer', 1180, 820], ['Notebook', 1366, 768], ['Full HD', 1920, 1080], ['4K', 2560, 1440],
]
const PAGES = ['', 'portfolio', 'charts/SAP.DE', 'auswertung/performance', 'auswertung', 'auswertung/dividenden', 'auswertung/freibetrag', 'auswertung/bericht', 'watchlist', 'watchlist/alarme', 'nachrichten', 'nachrichten/depot', 'buchungen', 'depots', 'sparplaene', 'import', 'einstellungen', 'impressum', 'datenschutz', 'hinweise', 'hilfe']
const TABS = ['Dashboard', 'Portfolio', 'Charts', 'Watchlist', 'Mehr'], RAIL = 1025
const goto = (page: Page, h: string) => page.evaluate(x => { location.hash = '#/' + x }, h)

/** Lange Namen und große Beträge, damit Umbrüche unter echten Bedingungen geprüft werden */
async function depot(page: Page) {
  const email = `g${Date.now()}@test.de`, sql = (q: string) => page.request.post('/__sql', { data: { sql: q } })
  await page.request.post('/__mock', { data: { down: false, fxDown: false, price: {}, clearCache: true } })
  await page.goto('/'); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await page.getByLabel('E-Mail').fill(email); await page.getByRole('textbox', { name: /^Passwort/ }).fill('ein-langes-passwort'); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible()
  for (const [s, name, c, q, p] of [['SAP.DE', 'Vanguard FTSE All-World UCITS ETF USD Accumulation', 'EUR', 125000, 123.4567], ['BMW.DE', 'Donaudampfschifffahrtsgesellschaftsaktien Vorzugsaktien', 'EUR', 100000, 81.5], ['NVDA', 'NVIDIA Corporation', 'USD', 1234.5678, 900]] as const)
    await sql(`with u as (select id from auth.users where email='${email}'), s as (insert into public.securities (user_id,symbol,name,currency,buy_target,sell_target,watched) select id,'${s}','${name}','${c}',185,215,true from u returning id,user_id), a as (insert into public.alerts (user_id,security_id,kind,price) select user_id,id,'above',12345.67 from s) insert into public.transactions (id,user_id,security_id,kind,trade_date,quantity,price,amount,currency,fx_rate) select gen_random_uuid(),user_id,id,x.k,x.d::date,x.q,x.p,x.a,'${c}',${c === 'EUR' ? 1 : 1.1} from s, (values ('buy','2024-05-06',${q},${p},null::numeric),('sell','2025-05-06',${q}/4,${p}*1.3,null),('dividend','2026-05-06',null,null,98765.43)) x(k,d,q,p,a)`)
  await page.reload(); await expect(page.locator('section[aria-labelledby=groesste] li')).toHaveCount(3)
}
async function tabsUsable(page: Page, where: string) {
  // Am PC stehen fünf Bereiche und „Mehr“ oben, sonst vier Reiter und „Mehr“ unten
  const rail = page.viewportSize()!.width >= RAIL, nav = page.getByRole('navigation', { name: 'Hauptnavigation' })
  expect(await nav.getByRole('link').count()).toBe(rail ? 5 : 4)
  for (const t of rail ? [...TABS, 'Kursalarme'] : TABS) {
    const link = nav.getByRole(t === 'Mehr' ? 'button' : 'link', { name: t, exact: true })
    const ok = await link.evaluate(e => { const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { in: r.left >= 0 && r.right <= document.documentElement.clientWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight, h: r.height, hit: !!hit && e.contains(hit) } })
    expect.soft(ok.in && ok.hit, `${where}: Reiter ${t} sichtbar und antippbar ${JSON.stringify(ok)}`).toBe(true); expect(ok.h).toBeGreaterThanOrEqual(39.5)
  }
}
test('Alle Seiten auf 18 Bildschirmgrößen: Reiter erreichbar, nichts ragt heraus, Dialog bedienbar', async ({ page }) => {
  test.setTimeout(400_000); await page.emulateMedia({ reducedMotion: 'reduce' }); await depot(page)
  for (const [name, width, height] of SCREENS) {
    await page.setViewportSize({ width, height })
    for (const h of PAGES) {
      await goto(page, h); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(120); const where = `${name} ${width}×${height} /${h}`
      const wide = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, who: [...document.querySelectorAll('main *, header *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.scroll,.subnav,.scroller-row,svg')).slice(0, 3).map(e => `${e.tagName}.${e.className} ${e.textContent!.slice(0, 30)}`) }))
      expect.soft(wide, where).toEqual({ over: expect.any(Number), who: [] }); expect.soft(wide.over, where).toBeLessThanOrEqual(0)
      await tabsUsable(page, where)
      if (width > 736 || height > 480) { await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await tabsUsable(page, where + ' am Seitenende') }
    }
    if ([280, 390, 744, 844, 2560].includes(width)) for (const [h, f] of [['', 'depot'], ['portfolio', 'portfolio'], ['charts/SAP.DE', 'charts']] as const) { await goto(page, h); await page.waitForTimeout(500); await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `/tmp/g-${width}-${f}.png` }) }
    await goto(page, ''); await page.evaluate(() => scrollTo(0, 0)); await page.getByRole('button', { name: 'Buchung erfassen' }).click(); const d = page.getByRole('dialog'), b = (await d.boundingBox())!
    expect(b.x >= 0 && b.y >= -0.5 && b.x + b.width <= width + 0.5 && b.y + b.height <= height + 0.5, `${name}: Dialog im Bild ${JSON.stringify(b)}`).toBe(true)
    await expect(d.getByRole('button', { name: 'Kauf buchen' })).toBeInViewport(); await page.keyboard.press('Escape'); await expect(d).toHaveCount(0)
  }
})
test('Reiter führen im Hochformat zur richtigen Seite, auch nach Eingabe und Drehen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await depot(page)
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' }), h1 = (h: string | RegExp) => expect(page.getByRole('heading', { level: 1, name: h, exact: true })).toBeVisible()
  for (const [t, h] of [['Portfolio', 'Portfolio'], ['Charts', 'Charts'], ['Watchlist', 'Watchlist'], ['Dashboard', /im Plus|im Minus|im Überblick/]] as const) { await nav.getByRole('link', { name: t, exact: true }).click(); await h1(h) }
  for (const [t, h] of [['Kursalarme', 'Kursalarme'], ['Performance', 'Performance'], ['Trades', 'Trades'], ['Dividenden', 'Dividenden'], ['Freibetrag', 'Freibetrag'], ['Depots', 'Depots'], ['Sparpläne', 'Sparpläne'], ['Buchungen', 'Buchungen'], ['CSV-Import', 'CSV-Import'], ['Einstellungen', 'Einstellungen']] as const) {
    await nav.getByRole('button', { name: 'Mehr' }).click(); await page.getByRole('dialog').getByRole('link', { name: t, exact: true }).click(); await expect(page.getByRole('dialog')).toHaveCount(0); await h1(h); await expect(nav.getByRole('button', { name: 'Mehr' })).toHaveAttribute('aria-current', 'true')
  }
  await goto(page, 'charts'); await page.getByRole('main').getByRole('combobox').fill('Apple'); await expect(nav).toBeHidden(); await page.getByRole('main').getByRole('combobox').blur(); await tabsUsable(page, 'nach Eingabe')
  await page.setViewportSize({ width: 844, height: 390 }); await tabsUsable(page, 'quer'); await page.setViewportSize({ width: 390, height: 844 }); await tabsUsable(page, 'wieder hoch')
})
test('Kauflimit und Verkaufsziel haben im Chart und an der Aktie verschiedene Farben, in allen drei Designs', async ({ page }) => {
  await depot(page)
  for (const scheme of ['Hell', 'Alternativ', 'Dunkel'] as const) {
    await page.getByRole('radio', { name: scheme }).click(); await goto(page, 'charts/SAP.DE'); await expect(page.locator('.price-line.buy')).toHaveCount(1); await expect(page.locator('.price-line.sell')).toHaveCount(1)
    const c = (s: string, prop: string) => page.locator(s).first().evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop), buy = await c('.price-line.buy', 'stroke'), sell = await c('.price-line.sell', 'stroke'), price = await c('.value-line', 'stroke')
    expect(new Set([buy, sell, price]).size).toBe(3); await page.screenshot({ path: `/tmp/farben-${scheme}.png` })
    await page.getByRole('link', { name: 'Bestand und Buchungen' }).click(); expect(await page.locator('.goal.sell').first().evaluate(e => getComputedStyle(e, '::before').backgroundColor)).toBe(sell); expect(await page.locator('.goal:not(.sell)').first().evaluate(e => getComputedStyle(e, '::before').backgroundColor)).toBe(buy)
  }
})
