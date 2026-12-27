import { useState } from 'react'
import { todayIso } from '../core/format'
import { makeBackup, readBackup } from '../core/transfer'
import { useDepot, useExtras, useSave, useStore } from '../data/hooks'
import { client } from '../data/supabase'
import { explain } from '../data/store'
import { Dialog, download, Loading, toast } from '../ui/basics'
import { setTheme, useTheme, type Theme } from '../ui/theme'
import { LegacyImport } from './LegacyImport'

export function Settings({ email }: { email: string | null }) {
  const extras = useExtras(), d = useDepot(), store = useStore(), theme = useTheme(), [wipe, setWipe] = useState(false), [word, setWord] = useState(''), [busy, setBusy] = useState(false)
  const all = useSave<void>(s => s.deleteAll(), 'Alle Daten gelöscht')
  if (!d.depot.data) return <Loading d={d} />
  const backup = () => download(`stockwatch-sicherung-${todayIso()}.json`, JSON.stringify(makeBackup(d.securities, d.transactions, new Date().toISOString(), extras.data), null, 1), 'application/json')
  const restore = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const b = readBackup(JSON.parse(await file.text()))
      const r = await store.importData(b)
      // Kommt aus einer Sicherung ab Version 4.1; ohne erweiterte Datenbank bleiben nur diese Angaben liegen.
      const lost = b.extras ? await store.restoreExtras(b.extras).then(() => false, () => true) : false
      await Promise.all([d.depot.refetch(), extras.refetch()])
      if (lost) toast('Einstellungen, Freibeträge und Alarme konnten nicht wiederhergestellt werden.', 'error')
      toast(`${r.transactions} Buchungen wiederhergestellt, ${r.skipped} waren schon vorhanden`)
    } catch (e) { toast(e instanceof SyntaxError ? 'Die Datei ist beschädigt oder kein JSON.' : explain(e).replace(/^Fehler: /, ''), 'error') } finally { setBusy(false) }
  }
  return (
    <div className="settings"><h1>Einstellungen</h1>
      {email !== null && <section><h2>Konto</h2><p>Angemeldet als <b>{email}</b>. Deine Daten liegen in deinem Supabase-Projekt und erscheinen auf jedem Gerät, auf dem du dich anmeldest.</p><button onClick={() => client?.auth.signOut({ scope: 'local' })}>Abmelden</button></section>}
      <section><h2>Darstellung</h2><div className="segments small" role="group" aria-label="Darstellung">{([['system', 'Wie das Gerät'], ['light', 'Hell'], ['dark', 'Dunkel']] as [Theme, string][]).map(([k, l]) => <button key={k} aria-pressed={theme === k} onClick={() => setTheme(k)}>{l}</button>)}</div><p className="hint">Gilt für dieses Gerät. „Wie das Gerät“ wechselt mit der Einstellung von Windows, macOS, Android oder iOS.</p></section>
      <section><h2>Sicherung</h2><p>Die Datei enthält alle Aktien, Ziele, Notizen, Buchungen, Freibeträge und Alarme. Beim Wiederherstellen werden vorhandene Buchungen erkannt und nicht verdoppelt.</p>
        <p className="actions"><button onClick={backup} disabled={!d.securities.length}>Sicherung herunterladen</button><label className={`button${busy ? ' off' : ''}`}>{busy ? 'Wird eingelesen …' : 'Sicherung wiederherstellen'}<input type="file" accept=".json,application/json" disabled={busy} onChange={e => { void restore(e.target.files?.[0]); e.target.value = '' }} /></label></p></section>
      <section><h2>Buchungen importieren</h2><p>Käufe, Verkäufe und Dividenden aus der CSV-Datei deiner Bank oder deines Brokers übernehmen.</p><p className="actions"><a className="button" href="#/import">CSV importieren</a></p></section>
      <LegacyImport />
      <section><h2>Berechnung</h2><p>Verkäufe verbrauchen die ältesten Stücke zuerst (FIFO). Alle Ergebnisse sind in Euro und enthalten Gebühren und Währungseffekte, aber keine Steuern. Fremdwährungen werden mit dem EZB-Referenzkurs des Buchungstags umgerechnet, sofern du keinen eigenen Kurs einträgst.</p><p className="quiet">StockWatch ist kein Steuerprogramm und keine Anlageberatung.</p></section>
      <section><h2>Alle Daten löschen</h2><p>Entfernt alle Aktien, Buchungen, Freibeträge und Alarme dieses Kontos auf allen Geräten.</p><button className="danger" onClick={() => { setWord(''); setWipe(true) }}>Alle Daten löschen</button></section>
      {wipe && <Dialog title="Alle Daten löschen?" onClose={() => setWipe(false)}><div className="dialog-body"><p>{d.transactions.length} Buchungen zu {d.securities.length} Aktien werden endgültig gelöscht. Eine Sicherung wird vorher heruntergeladen.</p><div className="field"><label htmlFor="w">Zur Bestätigung LÖSCHEN eingeben</label><input id="w" autoComplete="off" value={word} onChange={e => setWord(e.target.value)} /></div></div>
        <footer className="dialog-foot"><button onClick={() => setWipe(false)}>Abbrechen</button><button className="danger" disabled={word.trim() !== 'LÖSCHEN' || all.isPending} onClick={() => { backup(); all.mutate(undefined, { onSuccess: () => setWipe(false) }) }}>Endgültig löschen</button></footer></Dialog>}
    </div>)
}
