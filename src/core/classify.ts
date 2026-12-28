/** Branche, Land und Anlageklasse: eigene Angabe vor Vorschlag der Quelle, sonst offen. Es wird nichts geraten. */
import type { Profile, Security } from './types'

export const MIXED = 'mixed'
/** Schlüssel wie bei der Quelle, damit Vorschlag und eigene Angabe zusammenpassen */
export const SECTORS: Record<string, string> = {
  'Basic Materials': 'Grundstoffe', 'Communication Services': 'Kommunikation', 'Consumer Cyclical': 'Zyklischer Konsum', 'Consumer Defensive': 'Basiskonsum', Energy: 'Energie', 'Financial Services': 'Finanzen',
  Healthcare: 'Gesundheit', Industrials: 'Industrie', 'Real Estate': 'Immobilien', Technology: 'Technologie', Utilities: 'Versorger', [MIXED]: 'ETF, gemischt', other: 'Sonstiges',
}
export const ASSETS: Record<string, string> = { stock: 'Aktie', etf: 'ETF', fund: 'Fonds', bond: 'Anleihe', commodity: 'Rohstoff', crypto: 'Kryptowährung', other: 'Sonstiges' }
/** Auswahlliste; ein Land aus der Quelle, das hier fehlt, wird trotzdem angezeigt. */
export const COUNTRIES = 'AR AT AU BE BM BR CA CH CL CN CZ DE DK ES FI FR GB GR HK HU ID IE IL IN IT JP KR KY LU MX MY NL NO NZ PH PL PT RO SA SE SG TH TR TW UA US UY VN ZA'.split(' ')
const names = new Intl.DisplayNames(['de'], { type: 'region' })
export const countryName = (c: string) => (c === MIXED ? 'ETF, gemischt' : c === 'other' ? 'Sonstiges' : names.of(c) ?? c)
const KINDS: Record<string, string> = { EQUITY: 'stock', ETF: 'etf', MUTUALFUND: 'fund', CRYPTOCURRENCY: 'crypto' }

export interface Classes { sector: string | null; country: string | null; asset: string | null }
/** Was die App vorschlägt, wenn nichts Eigenes eingetragen ist. `asset` ist die geltende Anlageklasse. */
export function suggestion(p: Profile | undefined, own: string | null = null): Classes {
  const asset = own ?? KINDS[p?.type ?? ''] ?? null
  // Zur Zusammensetzung eines ETF gibt es keine verlässliche Quelle. Sein Sitzland (oft Irland) sagt darüber nichts.
  if (asset === 'etf') return { asset, sector: MIXED, country: MIXED }
  return { asset, sector: p?.sector && SECTORS[p.sector] ? p.sector : null, country: p?.country ?? null }
}
export function classify(s: Pick<Security, 'sector' | 'country' | 'asset_class'>, p: Profile | undefined): Classes {
  const x = suggestion(p, s.asset_class)
  return { sector: s.sector ?? x.sector, country: s.country ?? x.country, asset: x.asset }
}
