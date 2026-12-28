import { useState } from 'react'
import { useDepot, useSave } from '../data/hooks'
import { signOut } from '../data/signOut'
import { Backups, useBackupFile } from '../ui/Backups'
import { Dialog, Loading } from '../ui/basics'
import { ErrorLog } from '../ui/ErrorLog'
import { Sources } from '../ui/Sources'
import { LOOKS, setTheme, useTheme, type Theme } from '../ui/theme'
import { TwoStep } from '../ui/TwoStep'

export function Settings({ email }: { email: string | null }) {
  const d = useDepot(), backup = useBackupFile(), theme = useTheme(), [wipe, setWipe] = useState(false), [word, setWord] = useState('')
  const all = useSave<void>(s => s.deleteAll(), 'Alle Daten gelöscht')
  if (!d.depot.data) return <Loading d={d} />
  return (
    <div className="settings"><h1>Einstellungen</h1>
      {email !== null && <section><h2>Konto</h2><p>Angemeldet als <b>{email}</b>. Deine Daten liegen in deinem Supabase-Projekt und erscheinen auf jedem Gerät, auf dem du dich anmeldest.</p><button onClick={() => void signOut()}>Abmelden</button><p className="hint">Beim Abmelden wird der für den Offline-Betrieb gespeicherte Stand von diesem Gerät gelöscht.</p></section>}
      {email !== null && <TwoStep />}
      <section><h2>Darstellung</h2><div className="segments small four" role="group" aria-label="Darstellung">{([['system', 'Wie das Gerät'], ...LOOKS] as [Theme, string][]).map(([k, l]) => <button key={k} aria-pressed={theme === k} onClick={() => setTheme(k)}>{l}</button>)}</div><p className="hint">Gilt für dieses Gerät. „Wie das Gerät“ wechselt zwischen Hell und Dunkel mit der Einstellung von Windows, macOS, Android oder iOS.</p></section>
      <Backups />
      <section><h2>Buchungen importieren</h2><p>Käufe, Verkäufe und Dividenden aus der CSV-Datei deiner Bank oder deines Brokers übernehmen.</p><p className="actions"><a className="button" href="#/import">CSV importieren</a></p></section>
      <Sources />
      <section><h2>Berechnung</h2><p>Verkäufe verbrauchen die ältesten Stücke im selben Depot zuerst (FIFO). Alle Ergebnisse sind in Euro und enthalten Gebühren und Währungseffekte, aber keine Steuern. Fremdwährungen werden mit dem EZB-Referenzkurs des Buchungstags umgerechnet, sofern du keinen eigenen Kurs einträgst.</p><p className="quiet">StockWatch ist kein Steuerprogramm und keine Anlageberatung.</p></section>
      <ErrorLog />
      <section><h2>Alle Daten löschen</h2><p>Entfernt alle Depots, Aktien, Buchungen, Kontobewegungen, Sparpläne, Freibeträge, Alarme und automatischen Sicherungen dieses Kontos auf allen Geräten.</p><button className="danger" onClick={() => { setWord(''); setWipe(true) }}>Alle Daten löschen</button></section>
      {wipe && <Dialog title="Alle Daten löschen?" onClose={() => setWipe(false)}><div className="dialog-body"><p>{d.transactions.length} Buchungen zu {d.securities.length} Aktien werden endgültig gelöscht. Auch die automatischen Sicherungen werden entfernt. Eine Sicherung wird vorher heruntergeladen.</p><div className="field"><label htmlFor="w">Zur Bestätigung LÖSCHEN eingeben</label><input id="w" autoComplete="off" value={word} onChange={e => setWord(e.target.value)} /></div></div>
        <footer className="dialog-foot"><button onClick={() => setWipe(false)}>Abbrechen</button><button className="danger" disabled={word.trim() !== 'LÖSCHEN' || all.isPending} onClick={() => { backup(false); all.mutate(undefined, { onSuccess: () => setWipe(false) }) }}>Endgültig löschen</button></footer></Dialog>}
    </div>)
}
