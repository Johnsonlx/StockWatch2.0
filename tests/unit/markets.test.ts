import { expect, it } from 'vitest'
import { money } from '../../src/core/format'
import { MARKETS, marketName, unitOf, viewOnly } from '../../src/core/markets'
import { SYMBOL } from '../../supabase/functions/market/providers'

it('Märkte: gültige Symbole, Indizes in Punkten, nicht buchbar', () => {
  for (const [s] of MARKETS.flatMap(g => g.items)) expect(s).toMatch(SYMBOL)
  expect(marketName('^GDAXI')).toBe('DAX'); expect(marketName('SAP.DE')).toBeUndefined()
  expect(money(24123.456, unitOf('^GDAXI', 'EUR'))).toBe('24.123,46\u00a0Punkte'); expect(unitOf('SAP.DE', 'EUR')).toBe('EUR')
  expect(['^GDAXI', 'EURUSD=X', 'GC=F'].every(viewOnly)).toBe(true); expect(['SAP.DE', 'BTC-EUR', 'BRK-B'].some(viewOnly)).toBe(false)
})
