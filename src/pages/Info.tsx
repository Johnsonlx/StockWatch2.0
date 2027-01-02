import type { ReactNode } from 'react'
import { usePublicInfo } from '../data/publicInfo'
import { usePageTitle } from '../ui/title'
import { Help } from './Help'

/** Angaben zum Betreiber stehen nicht im Quelltext: Sie kommen aus dem Adminbereich, ersatzweise aus der GitHub-Variablen VITE_IMPRESSUM. */
function Operator() {
  const info = usePublicInfo(), lines = (info?.imprint || String(import.meta.env.VITE_IMPRESSUM ?? '')).split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  return lines.length ? <address>{lines.map(l => <span key={l}>{/^\S+@\S+\.\S+$/.test(l) ? <>E-Mail: <a href={`mailto:${l}`}>{l}</a></> : l}</span>)}</address> : <p className="notice">Die Angaben zum Betreiber sind noch nicht eingetragen.</p>
}
const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>

const Imprint = () => <><h1>Impressum</h1>
  <section><h2>Anbieter</h2><Operator /><p>Angaben nach § 5 Digitale-Dienste-Gesetz und § 18 Absatz 1 Medienstaatsvertrag. StockWatch ist ein privates Projekt ohne Gewinnabsicht.</p></section>
  <section><h2>Streitbeilegung</h2><p>Der Anbieter nimmt nicht an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teil und ist dazu nicht verpflichtet.</p></section>
  <section><h2>Bilder, Schrift und Namen</h2><p>Schriften: Instrument Sans, Libre Franklin und Newsreader (SIL Open Font License). Symbole: Lucide (ISC-Lizenz). Namen von Unternehmen, Indizes und Kursanbietern gehören ihren Inhabern und dienen nur der Bezeichnung.</p></section></>

const Privacy = () => <><h1>Datenschutz</h1>
  <section><h2>Das Wichtigste in Kürze</h2><ul className="bullets"><li>Keine Werbung, keine Besucherzählung, keine Cookies zur Auswertung, kein Verkauf von Daten.</li><li>Gespeichert wird, was du selbst einträgst, dazu das technisch Nötige.</li><li>Andere Nutzer sehen deine Daten nicht. <b>Der Betreiber kann sie in der Datenbank technisch einsehen.</b> Zum Testen genügen erfundene Buchungen.</li><li>Im Adminbereich sieht der Betreiber deine E-Mail-Adresse, Anmeldezeiten, Rechte und die Zahl deiner Buchungen, aber keine Aktien und Beträge.</li><li>Du kannst deine Daten jederzeit herunterladen und löschen.</li></ul></section>
  <section><h2>Verantwortlich</h2><Operator /></section>
  <section><h2>Aufruf der Seite</h2><p>Die Seite liegt bei GitHub Pages (GitHub, Inc., USA). GitHub protokolliert beim Aufruf aus Sicherheitsgründen die IP-Adresse. Das ist nötig, um die Seite auszuliefern und zu schützen (Art. 6 Abs. 1 Buchst. f DSGVO). Der Betreiber hat auf diese Protokolle keinen Zugriff. Dabei können Daten in die USA gelangen. Mehr dazu in der <Out href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">Datenschutzerklärung von GitHub</Out>.</p></section>
  <section><h2>Konto und Depotdaten</h2><p>Für ein Konto werden gespeichert: E-Mail-Adresse, Passwort (nur als nicht umkehrbarer Prüfwert), Zeitpunkte der Anmeldung, bei der Registrierung der Einladungscode und auf Wunsch der Schlüssel für die Anmeldung in zwei Schritten. Dazu kommt, was du einträgst: Depots, Aktien, Buchungen, Kontobewegungen, Sparpläne, Ziele, Notizen, Angaben zu Freibetrag und Steuern, Kursalarme und Einstellungen.</p>
    <p>Zweck ist allein der Betrieb von StockWatch für dich (Art. 6 Abs. 1 Buchst. b DSGVO). Ohne E-Mail-Adresse und Passwort ist kein Konto möglich, alle weiteren Angaben sind freiwillig.</p>
    <p>Datenbank, Anmeldung und Kursdienst laufen bei Supabase (Supabase Pte. Ltd., Singapur) als Auftragsverarbeiter. Supabase protokolliert Zugriffe samt IP-Adresse, um den Dienst zu betreiben und zu schützen. Für Übermittlungen außerhalb der EU gelten Standardvertragsklauseln. Mehr dazu in der <Out href="https://supabase.com/privacy">Datenschutzerklärung</Out> und im <Out href="https://supabase.com/legal/dpa">Vertrag zur Auftragsverarbeitung</Out>.</p></section>
  <section><h2>Kurse</h2><p>Kurse holt der Kursdienst bei Yahoo Finance, Finnhub und Frankfurter. Übermittelt werden nur Börsensymbole, Suchbegriffe und Zeiträume, nicht deine IP-Adresse, dein Name oder deine Bestände. Zum Schutz vor Überlastung wird je Konto die Zahl der Abrufe gezählt und nach einem Tag gelöscht (Art. 6 Abs. 1 Buchst. f DSGVO).</p></section>
  <section><h2>Kursalarme per E-Mail und Push</h2><p>Nur wenn du sie einschaltest (Art. 6 Abs. 1 Buchst. a DSGVO). E-Mails verschickt der Dienst Resend (USA); er erhält deine Adresse, den Namen der Aktie, den Kurs und deine Grenze. Push-Nachrichten laufen über den Dienst deines Browsers oder Geräts, also Apple, Google, Mozilla oder Microsoft. Ihr Inhalt ist verschlüsselt. Du kannst beides jederzeit in den Kursalarmen abschalten.</p></section>
  <section><h2>Speicher auf deinem Gerät</h2><p>StockWatch speichert auf deinem Gerät deine Anmeldung, die Programmdateien, den letzten Stand deines Depots für den Betrieb ohne Internet und Einstellungen wie das Design oder den Zeitpunkt, zu dem du zuletzt deine Nachrichten gelesen hast. Das ist für die gewünschten Funktionen nötig (§ 25 Abs. 2 TDDDG), eine Einwilligung ist dafür nicht erforderlich. Beim Abmelden werden Anmeldung und Depotstand vom Gerät gelöscht. Wird StockWatch 60 Tage nicht genutzt, löscht es den Depotstand beim nächsten Start.</p></section>
  <section><h2>Fehlerprotokoll</h2><p>Tritt ein Programmfehler auf, speichert StockWatch die technische Meldung, den Bereich, die Version und den Browser. Beträge, Namen und Adressen werden vorher entfernt. Du siehst deine Einträge in den Einstellungen und kannst sie löschen, der Betreiber sieht sie zusammengefasst (Art. 6 Abs. 1 Buchst. f DSGVO).</p></section>
  <section><h2>Wie lange gespeichert wird</h2><ul className="bullets"><li>Konto und Depotdaten: bis du sie löschst oder die Löschung verlangst</li><li>Automatische Sicherungen: die letzten acht, je Woche eine</li><li>Protokoll der Kursalarme: ein Jahr</li><li>Fehlerprotokoll: 30 Tage</li><li>Protokoll des Adminbereichs (Änderungen an Rechten, Passwörtern und Konten, mit E-Mail-Adresse): ein Jahr</li></ul><p>„Alle Daten löschen“ in den Einstellungen entfernt deine Depotdaten samt Sicherungen sofort. Soll auch das Konto selbst weg, genügt eine E-Mail an den Betreiber.</p></section>
  <section><h2>Deine Rechte</h2><p>Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und Übertragbarkeit deiner Daten. Einer Verarbeitung aus berechtigtem Interesse kannst du widersprechen, eine Einwilligung jederzeit für die Zukunft widerrufen. Eine E-Mail an den Betreiber genügt. Deine Daten kannst du auch selbst über „Sicherung herunterladen“ mitnehmen.</p><p>Außerdem kannst du dich bei einer Datenschutzaufsichtsbehörde beschweren, zum Beispiel in dem Bundesland, in dem du wohnst. Eine automatisierte Entscheidung über dich findet nicht statt.</p></section>
  <p className="quiet">Stand: 29. Dezember 2026</p></>

const Notes = () => <><h1>Nutzungshinweise</h1>
  <section><h2>Keine Beratung</h2><p>StockWatch zeigt und rechnet, was du einträgst. Es ist keine Anlageberatung, keine Steuerberatung und keine Aufforderung zum Kauf oder Verkauf. Prüfe wichtige Zahlen immer an den Unterlagen deiner Bank. Für Steuern gilt die Steuerbescheinigung.</p></section>
  <section><h2>Kurse ohne Gewähr</h2><p>Kurse stammen von fremden Anbietern. Sie können verspätet, lückenhaft oder falsch sein. Fehlt ein Kurs oder ist er veraltet, kennzeichnet StockWatch das. Kursalarme können ausbleiben oder zu spät kommen. Verlasse dich bei einer Order nie allein darauf.</p></section>
  <section><h2>Testbetrieb</h2><p>StockWatch ist kostenlos und im Testbetrieb. Es kann zeitweise ausfallen, sich ändern oder eingestellt werden. Lade deshalb regelmäßig eine Sicherung herunter.</p></section>
  <section><h2>Dein Konto</h2><p>Gib dein Passwort nicht weiter und schalte am besten die Anmeldung in zwei Schritten ein. Einen Einladungscode gibst du nur nach Absprache weiter. Wer den Dienst überlastet oder missbraucht, kann gesperrt werden.</p></section></>

const TITLES: Record<string, string> = { impressum: 'Impressum', datenschutz: 'Datenschutz', hinweise: 'Nutzungshinweise', hilfe: 'Hilfe' }
export function Info({ page, id }: { page: string; id?: string | undefined }) {
  usePageTitle(TITLES[page] ?? '')
  return <div className={page === 'hilfe' ? 'info help' : 'info'}>{page === 'impressum' ? <Imprint /> : page === 'datenschutz' ? <Privacy /> : page === 'hinweise' ? <Notes /> : <Help key={id} id={id} />}</div>
}
