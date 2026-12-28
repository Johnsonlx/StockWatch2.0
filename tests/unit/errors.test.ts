import { expect, it } from 'vitest'
import { area, browser, place, scrub } from '../../src/core/errors'
it('entfernt Beträge, Namen, Symbole, Texte und Adressen', () => {
  expect(scrub('Betrag 1.234,56 € bei Bayer AG (BAYN.DE) ungültig', ['Bayer AG', 'BAYN.DE', 'Bayer'])).toBe('Betrag # € bei [Name] ([Name]) ungültig')
  expect(scrub(`Cannot read "Mein geheimes Depot" of undefined (reading 'price')`)).toBe('Cannot read [Text] of undefined (reading [Text])')
  expect(scrub('Failed: https://x.supabase.co/rest/v1/securities?symbol=eq.SAP von a@b.de')).toBe('Failed: [Adresse] von [Mail]'); expect(scrub('x'.repeat(900))).toHaveLength(200)
})
it('vom Aufrufweg bleiben nur Programmdatei und Zeile', () => {
  expect(place('TypeError: Bayer 12\n  at Xy (https://johnsonlx.github.io/StockWatch2.0/assets/index-Db9g.js:12:3456)\n at foo@https://x/assets/Import-a.js:1:2')).toBe('index-Db9g.js:12:3456 < Import-a.js:1:2'); expect(place(undefined)).toBe('')
})
it('Bereich ohne Aktie', () => { expect(['#/aktie/abc-123', '#/charts/SAP.DE', '#/auswertung/bericht', '#/', '#access_token=x'].map(area)).toEqual(['aktie', 'charts', 'auswertung/bericht', '', '']) })
it('Browser grob', () => { expect(browser('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1')).toBe('Safari 26, iOS'); expect(browser('Mozilla/5.0 (Windows NT 10.0; rv:145.0) Gecko/20100101 Firefox/145.0')).toBe('Firefox 145, Windows') })
