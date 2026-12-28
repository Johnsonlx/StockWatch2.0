import { expect, test } from '@playwright/test'
for (const width of [320, 390, 768, 1280]) test(`Darstellung bei ${width} px: nichts ragt heraus, Bedienflächen groß genug`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 })
  await page.goto('/'); await page.getByRole('button', { name: 'Demo ansehen' }).click()
  const id = 'FJRB.DEMO'
  for (const h of ['', 'portfolio', `aktie/${id}`, 'charts', 'auswertung', 'watchlist', 'buchungen', 'einstellungen']) {
    await page.evaluate(x => { location.hash = '#/' + x }, h); await page.waitForTimeout(250)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), h).toBeLessThanOrEqual(0)
    // Kopf und Zeilen müssen dieselben Spalten zeigen
    if (h === 'portfolio' && width > 736) { const n = (s: string) => page.locator(s).filter({ visible: true }).count(); expect(await n('.positions thead th')).toBe(await n('.positions tbody tr:first-child td')) }
  }
  for (const b of await page.locator('.top nav a, .top button').filter({ visible: true }).all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(width > 1024 ? 35.5 : 43.5)
  await page.getByRole('button', { name: 'Buchung erfassen' }).click()
  const d = page.getByRole('dialog'), box = (await d.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5)
  expect(await d.evaluate(e => e.querySelector('.dialog-body')!.scrollWidth - e.querySelector('.dialog-body')!.clientWidth)).toBeLessThanOrEqual(0)
  await expect(d.getByRole('button', { name: 'Kauf buchen' })).toBeInViewport()
  await page.keyboard.press('Escape'); await expect(d).toHaveCount(0)
})
test('Demo: Verkauf mit Vorschau und Tastaturbedienung des Diagramms', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Demo ansehen' }).click()
  await page.locator('.plot').first().focus(); await page.keyboard.press('ArrowLeft'); await expect(page.locator('.tip')).toContainText('Gewinn:')
  await page.getByRole('button', { name: 'Depotwert', exact: true }).click(); await page.locator('.plot').first().focus(); await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.tip')).toContainText('Eingesetztes Kapital')
  await page.getByRole('link', { name: 'Portfolio', exact: true }).click(); await page.locator('.positions').getByRole('link', { name: 'Kranwerk' }).click()
  await page.getByRole('button', { name: 'Verkaufen' }).click(); await page.getByRole('button', { name: 'Alle verkaufen' }).click()
  await page.getByLabel('Kurs je Stück').fill('130'); await expect(page.locator('.preview')).toContainText('Kaufwert nach FIFO')
  await page.getByRole('button', { name: 'Verkauf buchen' }).click()
  await expect(page.locator('.facts')).toContainText('0 Stück')
})
