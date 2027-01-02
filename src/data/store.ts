import { isPrivate, MASK } from '../core/format'
import type { Access, AdminCalls } from '../core/access'
import type { DepotData, ExtrasBackup, ImportPayload, ImportResult } from '../core/transfer'
import type { NewsItem } from '../core/news'
import type { ErrorEntry, ErrorReport } from '../core/errors'
import type { Alert, AlertChannel, AlertKind, AlertLogData, BackupInfo, CashEntry, DepotInfo, EarningsDate, Extras, FxTable, History, Intraday, LogEntry, Prefs, PlanRun, PushDevice, Profile, Quote, SavingsPlan, SearchHit, Security, SecurityDraft, SourceStatus, TaxYear, Transaction, TransactionDraft } from '../core/types'

export interface Depot extends DepotData { /** false, solange die Datenbank noch keine Depots kennt */ extended: boolean; /** false, solange die Spalten für Einordnung und Zielgewichte fehlen */ classified: boolean; /** false, solange die Spalten für die Steuer fehlen */ taxed: boolean }
export type DepotDraft = Pick<DepotInfo, 'id' | 'name' | 'archived' | 'cash_since'>
export type CashDraft = Omit<CashEntry, 'import_ref' | 'created_at'>
export type PlanDraft = Omit<SavingsPlan, 'import_ref' | 'created_at'>
export type SecurityPatch = Partial<Pick<Security, 'name' | 'watched' | 'sell_target' | 'buy_target' | 'note' | 'sector' | 'country' | 'asset_class' | 'target_weight' | 'tax_class'>>
type Errors = Record<string, string>

/** Einzige Schnittstelle zwischen Oberfläche und Datenhaltung. */
export interface Store {
  demo: boolean
  load(): Promise<Depot>
  /** legt das Wertpapier bei Bedarf mit an; dieselbe id bucht nie doppelt. Mit `plan` gilt der Termin danach als erledigt. */
  addTransaction(security: SecurityDraft, tx: TransactionDraft, plan?: { id: string; due: string }): Promise<void>
  updateTransaction(old: Transaction, tx: TransactionDraft): Promise<void>
  deleteTransaction(id: string): Promise<void>
  /** Depots, Kontobewegungen und Sparpläne: neu oder geändert, je nach id */
  saveDepot(d: DepotDraft): Promise<void>
  saveCash(e: CashDraft): Promise<void>
  deleteCash(id: string): Promise<void>
  savePlan(p: PlanDraft): Promise<void>
  deletePlan(id: string): Promise<void>
  /** Termin ohne neue Buchung erledigen: ausgelassen oder mit einem vorhandenen Kauf verknüpft */
  closePlanDate(r: PlanRun): Promise<void>
  reopenPlanDate(planId: string, due: string): Promise<void>
  addSecurity(s: SecurityDraft): Promise<void>
  updateSecurity(id: string, patch: SecurityPatch): Promise<void>
  deleteSecurity(id: string): Promise<void>
  importData(p: ImportPayload): Promise<ImportResult>
  deleteAll(): Promise<void>
  /** geänderte und gelöschte Buchungen, neueste zuerst; null, solange die Datenbank dafür noch nicht erweitert ist */
  log(): Promise<LogEntry[] | null>
  /** Einstellungen, Freibeträge und Alarme; null, solange die Datenbank dafür noch nicht erweitert ist */
  extras(): Promise<Extras | null>
  savePrefs(patch: Prefs): Promise<void>
  saveAlertEmail(email: string): Promise<void>
  saveTaxYear(y: TaxYear): Promise<void>
  addAlert(a: { security_id: string; kind: AlertKind; price: string | null; enabled?: boolean; /** nur mit `alertExtras` */ paused?: boolean; channel?: AlertChannel | null }): Promise<void>
  updateAlert(id: string, patch: Partial<Pick<Alert, 'kind' | 'enabled' | 'paused' | 'channel' | 'price' | 'waiting' | 'triggered_at' | 'mail_state' | 'mail_error'>> & { mail_tries?: number }): Promise<void>
  deleteAlert(id: string): Promise<void>
  /** null, solange die Datenbank dafür noch nicht erweitert ist */
  alertLog(): Promise<AlertLogData | null>
  saveAlertChannel(c: AlertChannel): Promise<void>
  /** Push: Geräte und Schlüssel; null = Datenbank noch nicht erweitert, key null = Kursdienst noch nicht aktualisiert */
  push(): Promise<{ key: string | null; devices: PushDevice[] } | null>
  savePush(p: { endpoint: string; p256dh: string; auth: string; label: string }): Promise<void>
  deletePush(endpoint: string): Promise<void>
  testPush(): Promise<{ ok: boolean; reason?: string }>
  /** Fehlerprotokoll des Browsers; null = Datenbank noch nicht erweitert */
  logError(r: ErrorReport): Promise<void>
  errors(): Promise<ErrorEntry[] | null>
  clearErrors(): Promise<void>
  testAlertMail(): Promise<{ ok: boolean; reason?: string }>
  restoreExtras(x: ExtrasBackup): Promise<void>
  /** automatische Sicherungen und Zustand der Kursquellen; null, solange die Datenbank dafür noch nicht erweitert ist */
  safety(): Promise<{ backups: BackupInfo[]; sources: SourceStatus[] } | null>
  /** Inhalt einer automatischen Sicherung, noch ungeprüft */
  backup(id: number): Promise<unknown>
  quotes(symbols: string[]): Promise<{ quotes: Record<string, Quote>; errors: Errors }>
  history(symbols: string[], from: string): Promise<{ history: Record<string, History>; errors: Errors }>
  fx(currencies: string[], from: string): Promise<{ rates: FxTable; errors: Errors }>
  /** Kurse innerhalb der letzten 1 bzw. 5 Handelstage; null, wenn die Quelle keine liefert */
  intraday(symbol: string, range: '1d' | '5d'): Promise<Intraday | null>
  /** Vorschläge für Branche, Land und Anlageklasse; null, solange der Kursdienst das noch nicht kann */
  profiles(symbols: string[]): Promise<Record<string, Profile> | null>
  /** Termine für Quartalszahlen; null, solange der Kursdienst das nicht kann, `keyed` false ohne Finnhub-Schlüssel */
  earnings(symbols: string[]): Promise<{ earnings: Record<string, EarningsDate[]>; keyed: boolean } | null>
  /** Nachrichten der letzten 30 Tage je Symbol; null, solange der Kursdienst das nicht kann. `stale`: Quelle nicht erreichbar, letzter Stand */
  news(symbols: string[], /** auf Knopfdruck: neu abfragen, wenn der letzte Abruf älter als eine Minute ist */ fresh?: boolean): Promise<NewsResult | null>
  search(q: string): Promise<SearchHit[]>
  /** eigene Rechte; null, solange die Datenbank dafür noch nicht erweitert ist */
  access(): Promise<Access | null>
  admin<K extends keyof AdminCalls>(call: K, ...args: AdminCalls[K][0] extends undefined ? [] : [AdminCalls[K][0]]): Promise<AdminCalls[K][1]>
}

export interface NewsResult { news: Record<string, NewsItem[]>; stale: boolean; /** ältester Abruf beim Anbieter */ asOf: string | null; errors: Errors }

export class AppError extends Error {}
export const NOT_EXTENDED = 'Diese Funktion ist noch nicht eingerichtet. Der Betreiber muss dafür einmal die Datenbank erweitern (neueste Dateien aus „supabase/migrations“).'

/** Keine Verbindung? Jeder Browser meldet das anders; Safari zum Beispiel mit „Load failed“ oder „The network connection was lost“. */
export function noConnection(e: unknown): boolean {
  const x = e as { message?: string; name?: string } | null, m = x?.message ?? ''
  return x?.name === 'FunctionsFetchError' || x?.name === 'AuthRetryableFetchError' || /fetch|network|load failed|timeout|connection (was lost|appears)|could not connect|access control checks|blocked by web inspector/i.test(m)
}
/** technische Fehler -> verständliche Meldung mit nächstem Schritt */
export function explain(e: unknown): string {
  if (e instanceof AppError) return e.message
  const x = e as { message?: string; details?: string; code?: string; name?: string }
  const m = x?.message ?? String(e)
  if (m.includes('OVERSOLD')) {
    const [d, want, had] = (x.details ?? '').split('|')
    const de = (s = '') => (isPrivate() ? MASK : s.replace('.', ','))
    return d ? `Nicht gespeichert: Am ${d.split('-').reverse().join('.')} würden ${de(want)} Stück verkauft oder übertragen, im Depot waren ${de(had)}.` : 'Nicht gespeichert: Es würden mehr Stücke verkauft als vorhanden.'
  }
  if (m.includes('NUR_LESEN')) return 'Nicht gespeichert: Dein Konto darf Daten ansehen, aber nicht ändern.'
  if (m.includes('KEIN_ALARM')) return 'Kursalarme sind für dein Konto nicht freigeschaltet.'
  if (m.includes('KEIN_ADMIN')) return 'Dieser Bereich ist nur für Admins.'
  if (m.includes('ADMIN_CODE')) return 'Der Adminbereich ist wieder gesperrt. Bitte den Code neu eingeben.'
  if (m.includes('ADMIN_AKTIV')) return 'Ein Admin kann nicht gesperrt oder befristet werden. Nimm ihm zuerst die Adminrolle.'
  if (m.includes('SELBST')) return 'Das geht nicht beim eigenen und nicht bei anderen Adminkonten.'
  if (m.includes('Registrierung ist')) return m
  if (noConnection(e)) return 'Keine Verbindung zum Server. Internet prüfen und erneut versuchen.'
  if (m.includes('MFA_REQUIRED') || /aal2/i.test(m)) return 'Bitte zuerst mit dem Code aus deiner Authenticator-App anmelden.'
  if (x?.code === 'mfa_verification_failed' || /invalid totp|challenge.*expired/i.test(m)) return 'Der Code stimmt nicht oder ist abgelaufen. Bitte den aktuellen Code eingeben.'
  if (m.includes('Einladungscode')) return m
  if (/invalid login/i.test(m)) return 'E-Mail oder Passwort stimmt nicht.'
  if (/already registered|already exists/i.test(m)) return 'Für diese E-Mail gibt es schon ein Konto. Bitte anmelden.'
  if (/email not confirmed/i.test(m)) return 'Bitte zuerst den Bestätigungslink in der E-Mail öffnen.'
  if (/different from the old|same_password/i.test(m + (x?.code ?? ''))) return 'Das ist schon dein aktuelles Passwort. Bitte ein anderes wählen.'
  if (x?.code === 'reauthentication_needed') return 'Dafür bitte einmal abmelden, neu anmelden und es gleich noch einmal versuchen.'
  if (/password/i.test(m) && /short|least|weak/i.test(m)) return 'Das Passwort ist zu kurz oder zu einfach.'
  if (x?.code === '23505' && m.includes('depots_name')) return 'Ein Depot mit diesem Namen gibt es schon.'
  if (/rate limit/i.test(m)) return 'Zu viele Versuche. Bitte einige Minuten warten.'
  if (/signups? not allowed|signup.*disabled/i.test(m)) return 'Die Registrierung ist zurzeit geschlossen.'
  if (/jwt|not authenticated/i.test(m) || x?.code === '42501') return 'Die Anmeldung ist abgelaufen. Bitte neu anmelden.'
  if (m.startsWith('Höchstens ')) return `Nicht gespeichert: ${m}` // Mengengrenzen der Datenbank
  if (x?.code === '23514' || x?.code === '22P02') return 'Nicht gespeichert: Ein Wert ist zu groß, zu lang oder hat das falsche Format. Bitte die Eingaben prüfen.'
  if (x?.code === 'PGRST202' || x?.code === 'PGRST204' || (/user_settings|tax_years|alerts|depots|cash_entries|savings_plans|plan_runs/.test(m) && (x?.code === '42P01' || x?.code === 'PGRST205'))) return NOT_EXTENDED
  if (x?.code === '42P01' || x?.code === 'PGRST205') return 'Die Datenbank ist noch nicht eingerichtet. Die Schritte für den Betreiber stehen in docs/EINRICHTUNG.md.'
  return `Das hat nicht geklappt. Bitte noch einmal versuchen. Technische Meldung: ${m}`
}
