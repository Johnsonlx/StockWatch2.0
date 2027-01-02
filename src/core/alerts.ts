/** Status, Richtung und Kursniveau von Alarmen sowie der Ausschnitt im Chart. Reine Funktionen. */
import type { Alert, AlertChannel, AlertKind, Num } from './types'

export type AlertState = 'active' | 'paused' | 'triggered' | 'off'
export const STATES: Record<AlertState, string> = { active: 'Aktiv', paused: 'Pausiert', triggered: 'Ausgelöst', off: 'Ausgeschaltet' }
export const CHANNELS: Record<AlertChannel, string> = { mail: 'E-Mail', push: 'Push', both: 'Push und E-Mail' }

/** Ausgeschaltet geht vor; ein pausierter Alarm gilt nie als aktiv. */
export const alertState = (a: Pick<Alert, 'enabled' | 'paused' | 'triggered_at'>): AlertState => (!a.enabled ? 'off' : a.triggered_at ? 'triggered' : a.paused ? 'paused' : 'active')
/** Löst beim Fallen oder beim Steigen aus? */
export const direction = (k: AlertKind): 'down' | 'up' => (k === 'buy' || k === 'below' ? 'down' : 'up')
/** Kauflimit und Verkaufsziel stehen an der Aktie, die beiden anderen Arten haben eine eigene Grenze. */
export const alertLimit = (a: Pick<Alert, 'kind' | 'price'>, s: { buy_target: Num | null; sell_target: Num | null }): Num | null => (a.kind === 'buy' ? s.buy_target : a.kind === 'sell' ? s.sell_target : a.price)
export const sameAlert = (a: Pick<Alert, 'kind' | 'price'>, kind: AlertKind, price: Num) => a.kind === kind && a.price != null && Number(a.price) === Number(price)

/** Rundet auf die gröbste griffige Stufe (1 oder 5 × 10ⁿ), die höchstens einen Bildpunkt ausmacht. Ab 1 nie feiner als ein Cent. */
export function roundLevel(value: number, perPixel: number): number {
  const p = 10 ** Math.floor(Math.log10(perPixel)), fine = 5 * p <= perPixel ? 5 * p : p, step = value >= 1 ? Math.max(fine, 0.01) : Math.max(fine, 0.0001)
  return Number((Math.round(value / step) * step).toPrecision(10))
}

/** Sichtbarer Ausschnitt als erste und letzte Stelle; null heißt alles. */
export type View = { from: number; to: number } | null
const LEAST = 10
export function clampView(v: View, count: number): View {
  if (!v) return null
  const size = Math.min(count, v.to - v.from + 1), from = Math.max(0, Math.min(v.from, count - size))
  return size >= count ? null : { from, to: from + size - 1 }
}
/** factor < 1 vergrößert. `at` ist die Stelle, die stehen bleibt: 0 links, 1 rechts. */
export function zoomView(v: View, count: number, factor: number, at = 0.5): View {
  const from = v?.from ?? 0, size = (v?.to ?? count - 1) - from + 1, next = Math.max(Math.min(LEAST, count), Math.round(size * factor))
  const start = Math.round(from + (size - next) * at)
  return clampView({ from: start, to: start + next - 1 }, count)
}
export function panView(v: View, count: number, share: number): View {
  if (!v) return null
  const by = Math.round((v.to - v.from + 1) * share)
  return clampView({ from: v.from + by, to: v.to + by }, count)
}

/** Jüngster Split nach dem Anlegen, damit die Grenze geprüft wird. Der Hinweis endet nach 90 Tagen von selbst. */
export function splitSince(splits: readonly (readonly [string, number])[] | undefined, created: string, today: string): string | null {
  const s = (splits ?? []).filter(x => x[0] > created.slice(0, 10) && Date.parse(today) - Date.parse(x[0]) <= 90 * 86_400_000).at(-1)
  return s?.[0] ?? null
}

export interface Near<A> { alert: A; limit: number; /** Abstand in Prozent: negativ = Kurs muss fallen */ gap: number }
/** Aktive Alarme nach Abstand zum aktuellen Kurs. Ohne frischen Kurs in der Währung der Grenze fehlt ein Alarm, statt falsch dazustehen. */
export function nearest<A extends Pick<Alert, 'kind' | 'price' | 'enabled' | 'paused' | 'triggered_at' | 'security_id'>>(alerts: readonly A[], of: (id: string) => { security: { buy_target: Num | null; sell_target: Num | null; currency: string }; quote: { price: number; currency: string; stale: boolean } | null } | undefined): Near<A>[] {
  return alerts.flatMap(a => {
    const p = alertState(a) === 'active' ? of(a.security_id) : undefined, limit = p && Number(alertLimit(a, p.security))
    return p?.quote && limit && !p.quote.stale && p.quote.currency === p.security.currency ? [{ alert: a, limit, gap: (limit / p.quote.price - 1) * 100 }] : []
  }).sort((x, y) => Math.abs(x.gap) - Math.abs(y.gap))
}
