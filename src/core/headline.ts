/** Der Satz über dem Dashboard. Reine Funktion; sagt nur, was die Zahlen hergeben. */
import { num } from './format'

export interface Share { name: string; /** Kursgewinn, Verkäufe und Dividenden dieser Aktie zusammen */ gain: number }
export interface HeadlineInput { /** Gesamtergebnis in Euro; null, solange Kurse oder ein Split fehlen */ gain: number | null; /** Kursgewinn auf den Kaufwert in Prozent */ pct: number | null; shares: Share[]; /** Beträge ausgeblendet */ hidden: boolean }
export const NEUTRAL = 'Dein Depot im Überblick'
export function headline({ gain, pct, shares, hidden }: HeadlineInput): string {
  if (gain === null) return NEUTRAL
  if (hidden) return pct === null ? NEUTRAL : Math.abs(pct) < 0.5 ? 'Deine Aktien stehen etwa beim Kaufwert' : `Deine Aktien liegen ${num(Math.abs(pct), 0)} Prozent ${pct > 0 ? 'im Plus' : 'im Minus'}`
  if (Math.abs(gain) < 0.5) return 'Dein Depot steht genau bei null'
  const up = gain > 0, lead = `${num(Math.abs(gain), 0)} Euro ${up ? 'im Plus' : 'im Minus'}`
  const top = [...shares].sort((a, b) => (up ? b.gain - a.gain : a.gain - b.gain))[0]
  return shares.length > 1 && top && (up ? top.gain > 0 : top.gain < 0) ? `${lead}, ${top.name} ${up ? 'trägt' : 'belastet'} am meisten` : lead
}
