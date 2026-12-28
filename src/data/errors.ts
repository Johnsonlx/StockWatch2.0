import { area, browser, place, scrub, type ErrorReport } from '../core/errors'

let send: ((r: ErrorReport) => Promise<void>) | null = null, names: string[] = [], count = 0
const seen = new Set<string>()
/** Ohne Anmeldung und in der Demo wird nichts gesendet. */
export const reportTo = (f: typeof send) => { send = f }
export const knownNames = (list: string[]) => { names = list }
export function report(e: unknown) {
  const x = e as { name?: string; message?: string; stack?: string } | null, text = scrub(`${x?.name ?? 'Fehler'}: ${x?.message ?? String(e)}`, names), at = place(x?.stack)
  // Verbindungsabbrüche sind kein Programmfehler; derselbe Fehler nur einmal, höchstens zehn je Sitzung.
  if (!send || !navigator.onLine || /failed to fetch|load failed|connection was lost|loading dynamically imported|importing a module|networkerror|aborterror|resizeobserver/i.test(text) || seen.has(text + at) || count >= 10) return
  seen.add(text + at); count++
  void send({ version: __VERSION__, page: area(location.hash), message: text, place: at, browser: browser(navigator.userAgent) }).catch(() => {})
}
export function watchErrors() {
  addEventListener('error', e => { if (e.error) report(e.error) })
  addEventListener('unhandledrejection', e => report(e.reason))
}
