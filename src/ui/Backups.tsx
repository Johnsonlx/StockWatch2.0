import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { count, day, moment, num, todayIso } from '../core/format'
import { backupDue, makeBackup, planRestore, readBackup, type Backup, type ImportTransaction } from '../core/transfer'
import { useDepot, useExtras, useStore } from '../data/hooks'
import { explain, NOT_EXTENDED } from '../data/store'
import { Dialog, download, toast } from './basics'
import { KINDS } from './TransactionForm'

/** Lädt die Sicherung als Datei herunter. `remember` merkt den Tag für die monatliche Erinnerung. */
export function useBackupFile() {
  const d = useDepot(), extras = useExtras(), store = useStore()
  return (remember = true) => {
    download(`stockwatch-sicherung-${todayIso()}.json`, JSON.stringify(makeBackup(d.depot.data!, new Date().toISOString(), extras.data), null, 1), 'application/json')
    if (remember && extras.data) void store.savePrefs({ backupFile: todayIso() }).then(() => extras.refetch(), () => {})
  }
}

/** Erinnerung einmal im Monat auf dem Dashboard. */
export function BackupReminder() {
  const d = useDepot(), extras = useExtras(), store = useStore(), save = useBackupFile()
  if (store.demo || !extras.data || !backupDue(extras.data.prefs, d.transactions, d.today)) return null
  const last = extras.data.prefs.backupFile
  return <p className="notice">{last ? `Deine letzte heruntergeladene Sicherung ist vom ${day(last)}.` : 'Du hast noch keine Sicherung heruntergeladen.'} Die Datei schützt deine Buchungen auch dann, wenn dein Supabase-Projekt ausfällt oder gelöscht wird. <button className="link" onClick={() => save()}>Jetzt herunterladen</button> <button className="link" onClick={() => void store.savePrefs({ backupLater: d.today }).then(() => extras.refetch(), e => toast(explain(e), 'error'))}>In einem Monat erinnern</button></p>
}

export function Backups() {
  const store = useStore(), d = useDepot(), extras = useExtras(), save = useBackupFile(), [plan, setPlan] = useState<Backup | null>(null), [busy, setBusy] = useState(false)
  const q = useQuery({ queryKey: ['safety'], queryFn: () => store.safety() })
  const open = async (load: () => Promise<unknown>, then: (b: Backup) => void) => {
    setBusy(true)
    try { then(readBackup(await load())) } catch (e) { toast(e instanceof SyntaxError ? 'Die Datei ist beschädigt oder kein JSON.' : explain(e).replace(/^Fehler: /, ''), 'error') } finally { setBusy(false) }
  }
  const last = extras.data?.prefs.backupFile
  return <section aria-labelledby="sich"><h2 id="sich">Sicherung</h2>
    <p>Die Datei enthält alle Depots, Aktien, Ziele, Notizen, Buchungen, Kontobewegungen, Sparpläne, Freibeträge und Alarme.{extras.data && <> Zuletzt heruntergeladen: <b>{last ? day(last) : 'noch nie'}</b>.</>}</p>
    <p className="actions"><button onClick={() => save()} disabled={!d.securities.length}>Sicherung herunterladen</button><label className={`button${busy ? ' off' : ''}`}>{busy ? 'Wird eingelesen …' : 'Sicherung wiederherstellen'}<input type="file" accept=".json,application/json" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void open(async () => JSON.parse(await f.text()), setPlan); e.target.value = '' }} /></label></p>
    <h3>Automatische Sicherungen</h3>
    {q.error ? <p className="error">{explain(q.error)}</p> : q.isPending ? <p className="quiet">Wird geladen …</p> : !q.data ? <p className="notice">{NOT_EXTENDED}</p> : <>
      {q.data.backups.length ? <ul className="entries">{q.data.backups.map(b => <li key={b.id}><div><b>{moment(b.created_at)}</b><p className="quiet">{count(b.transactions, 'Buchung', 'Buchungen')}, {count(b.securities, 'Aktie', 'Aktien')}, {num(Math.max(1, b.bytes / 1024), 0, 0)} KB</p></div>
        <div className="row-actions"><button className="link" disabled={busy} onClick={() => void open(() => store.backup(b.id), x => download(`stockwatch-sicherung-${b.created_at.slice(0, 10)}.json`, JSON.stringify(x, null, 1), 'application/json'))}>Herunterladen</button><button className="link" disabled={busy} onClick={() => void open(() => store.backup(b.id), setPlan)}>Wiederherstellen</button></div></li>)}</ul> : <p className="hint">Noch keine. Die erste entsteht am nächsten Sonntag, sobald Aktien im Depot sind.</p>}
      <p className="hint">Jeden Sonntag entsteht eine Sicherung, die letzten acht bleiben erhalten. Sie liegen im selben Supabase-Projekt wie deine Daten. Geht das Projekt verloren, sind auch sie weg. Lade deshalb zusätzlich regelmäßig eine Datei herunter.</p></>}
    {plan && <Restore b={plan} onClose={() => setPlan(null)} />}
  </section>
}

const line = (t: ImportTransaction) => `${day(t.trade_date)}: ${KINDS[t.kind]} ${t.symbol}`
function Restore({ b, onClose }: { b: Backup; onClose: () => void }) {
  const store = useStore(), d = useDepot(), extras = useExtras(), [busy, setBusy] = useState(false)
  const [p] = useState(() => planRestore(b, d.depot.data!, extras.data)), nothing = !p.securities.length && !p.transactions.length && !p.taxYears && !p.alerts && !p.depots.length && !p.cash && !p.plans
  const run = async () => {
    setBusy(true)
    try {
      const r = await store.importData(b)
      // Kommt aus einer Sicherung ab Version 4.1; ohne erweiterte Datenbank bleiben nur diese Angaben liegen.
      const lost = b.extras ? await store.restoreExtras(b.extras).then(() => false, () => true) : false
      await Promise.all([d.depot.refetch(), extras.refetch()])
      if (lost) toast('Einstellungen, Freibeträge und Alarme konnten nicht wiederhergestellt werden.', 'error')
      toast(`${count(r.transactions, 'Buchung', 'Buchungen')} wiederhergestellt, ${r.skipped} schon vorhanden`); onClose()
    } catch (e) { toast(explain(e).replace(/^Fehler: /, ''), 'error'); setBusy(false) }
  }
  const list = (items: string[]) => <ul className="bullets">{items.slice(0, 8).map((x, i) => <li key={i}>{x}</li>)}{items.length > 8 && <li>und {items.length - 8} weitere</li>}</ul>
  return <Dialog title="Sicherung wiederherstellen?" onClose={onClose}><div className="dialog-body">
    <p>Stand vom {moment(b.exported)}. Vorhandene Daten bleiben unverändert, es wird nur ergänzt, was fehlt.</p>
    {nothing ? <p><b>Es kommt nichts hinzu.</b> Alles aus dieser Sicherung ist schon vorhanden ({count(p.known, 'Buchung', 'Buchungen')}).</p> : <div><h3>Das kommt hinzu</h3><p>{[[p.transactions.length, 'Buchung', 'Buchungen'] as const, [p.securities.length, 'Aktie', 'Aktien'] as const, [p.depots.length, 'Depot', 'Depots'] as const, [p.cash, 'Kontobewegung', 'Kontobewegungen'] as const, [p.plans, 'Sparplan', 'Sparpläne'] as const, [p.taxYears, 'Steuerjahr', 'Steuerjahre'] as const, [p.alerts, 'Alarm', 'Alarme'] as const].filter(x => x[0]).map(x => count(x[0], x[1], x[2])).join(', ')}. {p.known > 0 && `Schon vorhanden: ${count(p.known, 'Buchung', 'Buchungen')}.`}</p>
      {p.transactions.length > 0 && list(p.transactions.map(line))}{p.securities.length > 0 && <><p>Neue Aktien:</p>{list(p.securities.map(s => `${s.name} (${s.symbol})`))}</>}</div>}
    {p.different.length > 0 && <div className="notice"><p>{p.different.length === 1 ? 'Eine Buchung wurde' : `${p.different.length} Buchungen wurden`} seit der Sicherung geändert und {p.different.length === 1 ? 'bleibt' : 'bleiben'} auf dem heutigen Stand:</p>{list(p.different.map(line))}<p>Die alten Werte stehen unter „Buchungen“ bei „Geänderte und gelöschte Buchungen“.</p></div>}
  </div><footer className="dialog-foot"><button onClick={onClose}>{nothing ? 'Schließen' : 'Abbrechen'}</button>{!nothing && <button className="primary" disabled={busy} onClick={() => void run()}>{busy ? 'Wird eingelesen …' : 'Fehlendes ergänzen'}</button>}</footer></Dialog>
}
