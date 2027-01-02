import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useDepot, useSave } from '../data/hooks'
import { signOut, signOutEverywhere } from '../data/signOut'
import { explain } from '../data/store'
import { client } from '../data/supabase'
import { Backups, useBackupFile } from '../ui/Backups'
import { Confirm, Dialog, Loading, toast } from '../ui/basics'
import { ErrorLog } from '../ui/ErrorLog'
import { Sources } from '../ui/Sources'
import { ALL_LOOKS, setTheme, useTheme, type Theme } from '../ui/theme'
import { TwoStep } from '../ui/TwoStep'
import { MAX, MIN, NewPasswordField, passwordOk } from './Auth'

export function Settings({ email }: { email: string | null }) {
  const d = useDepot(), backup = useBackupFile(), theme = useTheme(), [wipe, setWipe] = useState(false), [word, setWord] = useState('')
  const all = useSave<void>(s => s.deleteAll(), 'Alle Daten gelöscht')
  const [out, setOut] = useState(false), [pw, setPw] = useState(false)
  const everywhere = useMutation({ mutationFn: async () => { const { data, error } = await client!.auth.getSession(); if (error) throw error; await signOutEverywhere(data.session!.user.id) }, onError: e => { setOut(false); toast(explain(e), 'error') } })
  if (!d.depot.data) return <Loading d={d} />
  return (
    <div className="settings"><h1>Einstellungen</h1><div className="half">
      {email !== null && <section><h2>Konto</h2><p>Angemeldet als <b>{email}</b>. Deine Daten erscheinen auf jedem Gerät, auf dem du dich anmeldest.</p><p className="actions"><button onClick={() => void signOut()}>Abmelden</button><button onClick={() => setOut(true)}>Überall abmelden</button><button onClick={() => setPw(true)}>Passwort ändern</button></p><p className="hint">Beim Abmelden wird der für den Offline-Betrieb gespeicherte Stand von diesem Gerät gelöscht. „Überall abmelden“ hilft, wenn ein Handy oder Rechner verloren geht.</p></section>}
      {out && <Confirm title="Auf allen Geräten abmelden?" action="Überall abmelden" busy={everywhere.isPending} onClose={() => setOut(false)} onYes={() => everywhere.mutate()} text="Du meldest dich danach auf jedem Gerät neu an, auch hier. Push-Nachrichten schaltest du dort neu ein. Andere Geräte verlieren den Zugang spätestens nach etwa einer Stunde. Ein Gerät ohne Internet zeigt so lange noch den zuletzt gespeicherten Stand." detail={<p>Kennt jemand dein Passwort, ändere es vorher unter „Passwort ändern“.</p>} />}
      {pw && <ChangePassword onClose={() => setPw(false)} />}
      {email !== null && <TwoStep />}
      <section><h2>Darstellung</h2><div className="segments small five" role="group" aria-label="Darstellung">{([['system', 'Wie das Gerät'], ...ALL_LOOKS] as [Theme, string][]).map(([k, l]) => <button key={k} aria-pressed={theme === k} onClick={() => setTheme(k)}>{l}</button>)}</div><p className="hint">Gilt für dieses Gerät. Schieferblau gibt es nur hier, die drei anderen auch oben in der Leiste. „Wie das Gerät“ wechselt zwischen Hell und Dunkel mit der Einstellung von Windows, macOS, Android oder iOS.</p></section>
      <Backups /></div><div className="half">
      <section><h2>Buchungen importieren</h2><p>Käufe, Verkäufe und Dividenden aus der CSV-Datei deiner Bank oder deines Brokers übernehmen.</p><p className="actions"><a className="button" href="#/import">CSV importieren</a></p></section>
      <Sources />
      <section><h2>Berechnung</h2><p>Verkäufe verbrauchen die ältesten Stücke im selben Depot zuerst (FIFO). Alle Ergebnisse sind in Euro und enthalten Gebühren und Währungseffekte, aber keine Steuern. Fremdwährungen werden mit dem EZB-Referenzkurs des Buchungstags umgerechnet, sofern du keinen eigenen Kurs einträgst.</p><p className="quiet">StockWatch ist kein Steuerprogramm und keine Anlageberatung.</p></section>
      <ErrorLog />
      <section><h2>Alle Daten löschen</h2><p>Entfernt alle Depots, Aktien, Buchungen, Kontobewegungen, Sparpläne, Freibeträge, Alarme und automatischen Sicherungen dieses Kontos auf allen Geräten.</p><button className="danger" onClick={() => { setWord(''); setWipe(true) }}>Alle Daten löschen</button></section></div>
      {wipe && <Dialog title="Alle Daten löschen?" onClose={() => setWipe(false)}><div className="dialog-body"><p>{d.transactions.length} Buchungen zu {d.securities.length} Aktien werden endgültig gelöscht. Auch die automatischen Sicherungen werden entfernt. Eine Sicherung wird vorher heruntergeladen.</p><div className="field"><label htmlFor="w">Zur Bestätigung LÖSCHEN eingeben</label><input id="w" autoComplete="off" value={word} onChange={e => setWord(e.target.value)} /></div></div>
        <footer className="dialog-foot"><button onClick={() => setWipe(false)}>Abbrechen</button><button className="danger" disabled={word.trim() !== 'LÖSCHEN' || all.isPending} onClick={() => { backup(false); all.mutate(undefined, { onSuccess: () => setWipe(false) }) }}>Endgültig löschen</button></footer></Dialog>}
    </div>)
}

function ChangePassword({ onClose }: { onClose: () => void }) {
  const [pass, setPass] = useState('')
  const save = useMutation({ mutationFn: async () => { const { error } = await client!.auth.updateUser({ password: pass }); if (error) throw error }, onSuccess: () => { toast('Passwort geändert'); onClose() } })
  return <Dialog title="Passwort ändern" onClose={onClose}><form onSubmit={e => { e.preventDefault(); if (passwordOk(pass) && !save.isPending) save.mutate() }}><div className="dialog-body"><NewPasswordField id="neupw" value={pass} onChange={v => { setPass(v); save.reset() }} />
    {save.error && <p role="alert" className="hint error">{explain(save.error)}</p>}{pass !== '' && !passwordOk(pass) && <p className="hint">Nötig sind {MIN} bis {MAX} Zeichen.</p>}</div>
    <footer className="dialog-foot"><button type="button" onClick={onClose}>Abbrechen</button><button className="primary" disabled={!passwordOk(pass) || save.isPending}>Passwort speichern</button></footer></form></Dialog>
}
