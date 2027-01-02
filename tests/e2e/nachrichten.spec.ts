import { expect, test, type Page } from '@playwright/test'

const demo = async (page: Page) => { await page.goto('/'); await page.getByRole('button', { name: 'Demo ansehen' }).click(); await expect(page.locator('.big')).toContainText('€') }

test('Nachrichten: Zahl in der Kopfleiste, drei auf dem Dashboard, nach dem Öffnen gelesen', async ({ page }) => {
  await demo(page); const sign = page.locator('.inbox-link'); await expect(sign).toHaveAccessibleName('Nachrichten, 1 ungelesen')
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'Nachrichten', exact: true }) }); await expect(card.getByRole('listitem')).toHaveCount(3)
  await sign.click(); await expect(page.getByRole('heading', { level: 1, name: 'Nachrichten' })).toBeVisible(); await expect(page).toHaveTitle('Nachrichten – StockWatch')
  const fresh = page.locator('.inbox li.new'); await expect(fresh).toHaveCount(1); await expect(fresh).toContainText('Dein Kursalarm hat ausgelöst.'); await expect(fresh).toContainText('Neu'); await expect(sign).toHaveAccessibleName('Nachrichten')
  await page.reload(); await page.getByRole('button', { name: 'Demo ansehen' }).click(); await expect(page.locator('.inbox li').first()).toBeVisible(); await expect(page.locator('.inbox li.new')).toHaveCount(0)
  await page.getByRole('link', { name: /Dein Kursalarm hat ausgelöst/ }).click(); await expect(page).toHaveURL(/#\/charts\/FJRB/)
})
test('Nachrichten: ausgeblendete Beträge bleiben verborgen; am Handy passt die Kopfleiste', async ({ page }) => {
  await demo(page); await page.getByRole('button', { name: 'Beträge ausblenden' }).click(); await page.locator('.inbox-link').click(); const d = page.locator('.inbox li', { hasText: 'Dividende von' }).first(); await expect(d).toBeVisible(); await expect(d).not.toContainText(/\d+,\d\d/)
  for (const width of [320, 390, 430]) { await page.setViewportSize({ width, height: 800 }); expect((await page.getByRole('button', { name: 'Buchung erfassen' }).boundingBox())!.width).toBeGreaterThanOrEqual(42); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0) }
})
test('Hilfe: Die offene Frage hebt sich in jedem Design von ihrer Antwort ab', async ({ page }) => {
  await page.goto('/#/hilfe'); await page.getByText('Wie fange ich an?').click(); const look = (s: string) => page.locator('details[open]').locator(s).first().evaluate(e => { const c = getComputedStyle(e); return { weight: Number(c.fontWeight), color: c.color, back: c.backgroundColor } })
  for (const t of ['light', 'alt', 'dark', 'blue']) { await page.evaluate(x => { document.documentElement.dataset.theme = x }, t); await page.waitForTimeout(350); const q = await look('summary'), a = await look('.answer p'); expect(q.weight - a.weight, t).toBeGreaterThanOrEqual(200); expect(q.color, t).not.toBe(a.color); expect(q.back, t).not.toBe(a.back) }
})
