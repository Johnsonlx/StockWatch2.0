/** Rechte des eigenen Kontos und Daten des Adminbereichs */
export type Status = 'active' | 'readonly' | 'blocked'
export interface Access { status: Status; admin: boolean; /** Adminbereich offen bis; null = Code nötig */ open_until: string | null; alerts: boolean; mail: boolean; until: string | null; notice: string }
export interface AdminUser { id: string; email: string; created_at: string; last_sign_in_at: string | null; me: boolean; role: 'user' | 'admin'; status: Status; alerts: boolean; mail: boolean; until: string | null; note: string; two_step: boolean; invite: string | null; transactions: number; calls: number }
export interface Invite { hash: string; code: string | null; note: string; max_uses: number; used: number; expires_at: string; created_at: string }
export interface Overview { users: number; new_users: number; active_today: number; blocked: number; invites: number; transactions: number; db_bytes: number; calls: number; errors: number; last_run: string | null; signup_open: boolean }
export interface AdminSettings { signup_open: boolean; notice: string; imprint: string }
export interface SystemInfo { runs: { at: string; result: string }[]; sources: { source: string; last_ok: string | null; last_error_at: string | null; last_error: string | null }[]; errors: { message: string; page: string; version: string; n: number; users: number; at: string }[]; tables: { name: string; bytes: number }[] }
export interface JournalEntry { id: number; at: string; admin: string; action: string; target: string; detail: string }

/** Aufrufe des Adminbereichs: Name der Datenbankfunktion, Angaben, Antwort. Jede prüft in der Datenbank, wer fragt. */
export interface AdminCalls {
  admin_overview: [undefined, Overview]; admin_users: [undefined, AdminUser[]]; admin_invites: [undefined, Invite[]]; admin_settings: [undefined, AdminSettings]; admin_system: [undefined, SystemInfo]; admin_journal: [undefined, JournalEntry[]]
  admin_set_access: [{ p_user: string; p_role: string; p_status: Status; p_alerts: boolean; p_mail: boolean; p_until: string | null; p_note: string }, void]
  admin_new_invite: [{ p_uses: number; p_days: number; p_note: string }, string]; admin_end_invite: [{ p_hash: string }, void]
  admin_save_settings: [{ p_signup: boolean; p_notice: string; p_imprint: string }, void]
  'admin-password': [{ user: string }, { password: string }]; 'admin-delete': [{ user: string }, { ok: true }]
}

export type InviteState = 'offen' | 'aufgebraucht' | 'abgelaufen'
export const inviteState = (i: Pick<Invite, 'used' | 'max_uses' | 'expires_at'>, now = Date.now()): InviteState => (Date.parse(i.expires_at) <= now ? 'abgelaufen' : i.used >= i.max_uses ? 'aufgebraucht' : 'offen')
/** Der Code steht hinter dem #, er landet also in keinem Serverprotokoll. */
export const inviteLink = (base: string, code: string) => `${base.replace(/#.*$/, '')}#/einladung/${code}`

export interface Imprint { name: string; street: string; city: string; mail: string; phone: string }
/** Eine Zeile je Angabe; so steht es auch in der GitHub-Variablen VITE_IMPRESSUM. */
export const imprintText = (i: Imprint) => [i.name, i.street, i.city, i.mail, i.phone && `Telefon: ${i.phone}`].map(x => x.trim()).filter(Boolean).join('\n')
export function parseImprint(text: string): Imprint {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean), mail = lines.find(l => /^\S+@\S+\.\S+$/.test(l)) ?? '', phone = lines.find(l => l.startsWith('Telefon: ')) ?? ''
  const [name = '', street = '', ...city] = lines.filter(l => l !== mail && l !== phone)
  return { name, street, city: city.join(' '), mail, phone: phone.slice(9) }
}
/** Was fehlt noch? Beispieltexte zählen nicht als Angabe. */
export function imprintGaps(i: Imprint): string[] {
  const sample = /^(vor- und nachname|name|straße( und hausnummer)?|plz( und ort)?|ort|plz ort|e-mail(-adresse)?)$/i, ok = (v: string) => v.trim() !== '' && !sample.test(v.trim())
  return [...(ok(i.name) ? [] : ['Name']), ...(ok(i.street) && /\d/.test(i.street) ? [] : ['Straße und Hausnummer']), ...(/\d{4,5}\s+\S/.test(i.city) ? [] : ['Postleitzahl und Ort']), ...(/^\S+@\S+\.\S+$/.test(i.mail.trim()) ? [] : ['E-Mail-Adresse'])]
}

/** Vorlagen für die Mitteilung an alle. Eckige Klammern sind Lücken, die vor dem Speichern gefüllt werden müssen. */
export const NOTICES: [string, string][] = [
  ['Testphase', 'Willkommen in der Testphase von StockWatch. Kurse können verzögert sein oder fehlen. Bitte sichere deine Buchungen regelmäßig in den Einstellungen. Fehler und Wünsche gern direkt an mich.'],
  ['Wartung', 'Am [Datum] von [Uhrzeit] bis [Uhrzeit] Uhr wird StockWatch gewartet und ist zeitweise nicht erreichbar. Deine Buchungen bleiben erhalten.'],
  ['Störung', 'Zurzeit werden Kurse verspätet oder gar nicht geladen. Ich arbeite daran. Deine Buchungen sind nicht betroffen.'],
  ['Neue Version', 'StockWatch hat neue Funktionen: [Was ist neu?]. Lade die Seite neu, falls du sie noch nicht siehst.'],
]
/** Noch nicht gefüllte Lücken einer Vorlage */
export const noticeGaps = (t: string) => t.match(/\[[^\]]+\]/g) ?? []
