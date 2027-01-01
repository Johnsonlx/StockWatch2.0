import { expect, test } from '@playwright/test'
test('Tippen im Chart wählt ein Kursniveau, die Auswahl passt auf den Bildschirm, Wischen scrollt weiter', async ({ page }) => {
  test.skip(!test.info().project.use.hasTouch, 'nur mit Touch')
  await page.goto('/'); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await page.getByLabel('E-Mail').fill(`ma${Date.now()}@test.de`); await page.getByRole('textbox', { name: /^Passwort/ }).fill('ein-langes-passwort'); await page.getByRole('button', { name: 'Konto anlegen' }).click(); await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible()
  await page.goto('/#/charts/AAPL'); const plot = page.locator('.plot'); await expect(page.locator('.value-line')).toHaveCount(1); await plot.scrollIntoViewIfNeeded(); expect(await plot.evaluate(e => getComputedStyle(e).touchAction)).toBe('pan-y')
  for (const [x, y] of [[30, 200], [250, 40]] as const) {
    await plot.tap({ position: { x, y } }); const menu = page.getByRole('dialog', { name: /^Alarm bei/ }); await expect(menu).toBeVisible(); await expect(menu).toContainText('USD'); await page.waitForTimeout(350); const b = (await menu.boundingBox())!, w = page.viewportSize()!.width
    expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(w); await expect(page.locator('.alert-form')).toHaveCount(0) // das Tippen löst nicht schon einen Knopf darunter aus
    for (const k of await menu.getByRole('button').all()) expect((await k.boundingBox())!.height).toBeGreaterThanOrEqual(40)
    await menu.getByRole('button', { name: 'Auswahl schließen' }).tap()
  }
  await plot.tap({ position: { x: 150, y: 220 } }); await page.getByRole('group', { name: 'Fällt der Kurs darauf' }).getByRole('button', { name: 'Nur melden' }).tap(); await page.getByRole('button', { name: 'Alarm speichern' }).tap(); await expect(page.locator('.price-line.down.active')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})
