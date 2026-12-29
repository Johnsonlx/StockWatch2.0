import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { imprintGaps, imprintText, inviteLink, inviteState, NOTICES, noticeGaps, parseImprint, type AdminCalls, type AdminSettings, type AdminUser, type Imprint, type Invite, type Status } from '../core/access'
import { day, moment, todayIso } from '../core/format'
import { useAccess, useStore } from '../data/hooks'
import { explain, noConnection } from '../data/store'
import { client } from '../data/supabase'
import { Confirm, Dialog, Fact, toast } from '../ui/basics'
import { CodeInput } from '../ui/TwoStep'

const TABS = [['', 'Übersicht'], ['einladungen', 'Einladungen'], ['benutzer', 'Benutzer'], ['einstellungen', 'Einstellungen'], ['system', 'System'], ['protokoll', 'Protokoll']] as const
const STATUS: Record<Status, string> = { active: 'Aktiv', readonly: 'Nur lesen', blocked: 'Gesperrt' }
const JOBS: Record<string, string> = { rechte: 'Rechte geändert', einladung: 'Einladung erstellt', 'einladung-beendet': 'Einladung beendet', einstellungen: 'Einstellungen geändert', passwort: 'Neues Passwort gesetzt', loeschen: 'Konto gelöscht' }
const whole = (n: number, one = '', many = '') => `${n.toLocaleString('de-DE')}${one && ' ' + (n === 1 ? one : many)}`
const mb = (b: number) => `${(b / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })}\u00a0MB`
type Reads = { [K in keyof AdminCalls]: AdminCalls[K][0] extends undefined ? K : never }[keyof AdminCalls]

/** Liest eine Liste des Adminbereichs. Ist die Stunde um, wird sofort wieder nach dem Code gefragt. */
function useAdmin<K extends Reads>(call: K) {
  const store = useStore(), qc = useQueryClient()
  const q = useQuery<AdminCalls[K][1]>({ queryKey: ['admin', call], queryFn: () => (store.admin as (c: K) => Promise<AdminCalls[K][1]>)(call), retry: (n, e) => n < 1 && noConnection(e), staleTime: 10_000 })
  useEffect(() => { if (/ADMIN_CODE|KEIN_ADMIN/.test((q.error as Error | null)?.message ?? '')) void qc.invalidateQueries({ queryKey: ['access'] }) }, [q.error, qc])
  return q
}
function useAct<V>(run: (store: ReturnType<typeof useStore>, v: V) => Promise<unknown>, done: string) {
  const store = useStore(), qc = useQueryClient()
  return useMutation({ mutationFn: (v: V) => run(store, v), onSuccess: () => { if (done) toast(done) }, onError: e => { toast(explain(e), 'error'); void qc.invalidateQueries({ queryKey: ['access'] }) }, onSettled: () => qc.invalidateQueries({ queryKey: ['admin'] }) })
}
const Loaded = <T,>({ q, children }: { q: { data: T | undefined; error: unknown; refetch: () => unknown }; children: (d: T) => ReactNode }) =>
  q.error ? <p className="notice" role="alert">{explain(q.error)} <button className="link" onClick={() => q.refetch()}>Erneut laden</button></p> : q.data === undefined ? <p className="quiet" role="status">Wird geladen …</p> : <>{children(q.data)}</>

export function Admin({ tab = '' }: { tab?: string | undefined }) {
  const a = useAccess(), [now, setNow] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t) }, [])
  if (a.isPending) return <p className="quiet" role="status">Wird geladen …</p>
  if (!a.data?.admin) return <><h1>Adminbereich</h1><section><p>{a.error ? explain(a.error) : 'Dieser Bereich ist nur für Admins.'}</p></section></>
  const until = a.data.open_until
  if (!until || Date.parse(until) <= now) return <Unlock />
  return <><h1>Adminbereich</h1>
    <nav className="subnav always" aria-label="Adminbereich">{TABS.map(([k, l]) => <a key={k} href={`#/admin${k && '/' + k}`} aria-current={tab === k ? 'page' : undefined}>{l}</a>)}</nav>
    {tab === 'einladungen' ? <Invites /> : tab === 'benutzer' ? <Users /> : tab === 'einstellungen' ? <AdminOptions /> : tab === 'system' ? <System /> : tab === 'protokoll' ? <Journal /> : <Summary />}
    <p className="hint">Offen bis {new Date(until).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr, danach fragt StockWatch den Code neu ab.</p></>
}

/** Eigene Anmeldung für den Adminbereich: frischer Code aus der Authenticator-App, geprüft vom Anmeldedienst und von der Datenbank. */
function Unlock() {
  const qc = useQueryClient(), [code, setCode] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const factors = useQuery({ queryKey: ['factors', 'admin'], queryFn: async () => { const { data, error } = await client!.auth.mfa.listFactors(); if (error) throw error; return data.totp } })
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr('')
    try {
      let last: unknown = null
      for (const f of factors.data ?? []) { last = (await client!.auth.mfa.challengeAndVerify({ factorId: f.id, code })).error; if (!last) break }
      if (last) throw last
      await qc.invalidateQueries({ queryKey: ['admin'] }); await qc.invalidateQueries({ queryKey: ['access'] })
    } catch (x) { setErr(explain(x)); setCode('') } finally { setBusy(false) }
  }
  return <><h1>Adminbereich</h1><section className="narrow"><h2>Anmeldung für den Adminbereich</h2>
    {factors.error ? <p className="error">{explain(factors.error)}</p> : !factors.data ? <p className="quiet">Wird geladen …</p> : factors.data.length === 0 ? <><p>Der Adminbereich verlangt zusätzlich zum Passwort einen Code aus einer Authenticator-App. So kommt niemand hinein, der nur dein Passwort kennt.</p><p className="actions"><a className="button primary" href="#/einstellungen">Code in den Einstellungen einrichten</a></p></>
      : <form onSubmit={submit}><p>Gib den aktuellen Code aus deiner Authenticator-App ein. Der Bereich ist danach eine Stunde offen.</p>
        <div className="field"><label htmlFor="admincode">Code</label><CodeInput id="admincode" value={code} onChange={v => { setCode(v); setErr('') }} /></div>{err && <p role="alert" className="hint error">{err}</p>}
        <p className="actions"><button className="primary" disabled={busy || code.length !== 6}>{busy ? 'Einen Moment …' : 'Öffnen'}</button></p></form>}</section></>
}

function Summary() {
  const q = useAdmin('admin_overview'), s = useAdmin('admin_settings')
  return <section aria-labelledby="ueber"><h2 id="ueber">Überblick</h2><Loaded q={q}>{o => <>
    <dl className="facts">
      <Fact label="Konten" hint={o.new_users ? `${o.new_users} neu in 7 Tagen` : 'keine neuen in 7 Tagen'}>{whole(o.users)}</Fact>
      <Fact label="Heute aktiv" hint="Kurse in den letzten 24 Stunden abgerufen">{whole(o.active_today)}</Fact>
      <Fact label="Gesperrt oder abgelaufen"><a href="#/admin/benutzer">{whole(o.blocked)}</a></Fact>
      <Fact label="Offene Einladungen" hint={o.signup_open ? 'Registrierung ist geöffnet' : 'Registrierung ist geschlossen'}><a href="#/admin/einladungen">{whole(o.invites)}</a></Fact>
      <Fact label="Buchungen insgesamt">{whole(o.transactions)}</Fact>
      <Fact label="Datenbank" hint="der kostenlose Tarif hat 500 MB">{mb(o.db_bytes)}</Fact>
      <Fact label="Kursabrufe in 24 Stunden">{whole(o.calls)}</Fact>
      <Fact label="Programmfehler in 7 Tagen"><a href="#/admin/system">{whole(o.errors)}</a></Fact>
    </dl><p className="hint">{o.last_run ? `Kursalarme zuletzt geprüft: ${moment(o.last_run)}` : 'Kursalarme wurden noch nicht geprüft.'}</p></>}</Loaded>
    {s.data && imprintGaps(parseImprint(s.data.imprint)).length > 0 && <p className="notice">Im Impressum fehlt noch etwas. <a href="#/admin/einstellungen">Jetzt eintragen</a></p>}</section>
}

function Invites() {
  const q = useAdmin('admin_invites'), [uses, setUses] = useState('1'), [days, setDays] = useState('30'), [note, setNote] = useState(''), [fresh, setFresh] = useState(''), [end, setEnd] = useState<Invite | null>(null)
  const make = useAct<void>(async s => { setFresh(await s.admin('admin_new_invite', { p_uses: Number(uses), p_days: Number(days), p_note: note.trim() })); setNote('') }, 'Einladung erstellt'), stop = useAct<Invite>((s, i) => s.admin('admin_end_invite', { p_hash: i.hash }), 'Einladung beendet')
  const valid = /^\d+$/.test(uses) && Number(uses) >= 1 && Number(uses) <= 100 && /^\d+$/.test(days) && Number(days) >= 1 && Number(days) <= 365
  return <>
    <section aria-labelledby="neu"><h2 id="neu">Neue Einladung</h2><form className="admin-form" onSubmit={e => { e.preventDefault(); if (valid && !make.isPending) make.mutate() }}>
      <div className="field"><label htmlFor="in">Für wen? <span className="quiet">(freiwillig)</span></label><input id="in" maxLength={100} autoComplete="off" placeholder="zum Beispiel Familie" value={note} onChange={e => setNote(e.target.value)} /></div>
      <div className="field"><label htmlFor="iu">Anzahl Konten</label><input id="iu" inputMode="numeric" value={uses} onChange={e => setUses(e.target.value)} /></div>
      <div className="field"><label htmlFor="id">Gültig für Tage</label><input id="id" inputMode="numeric" value={days} onChange={e => setDays(e.target.value)} /></div>
      <button className="primary" disabled={!valid || make.isPending}>Einladungslink erstellen</button></form>
      {!valid && <p className="hint error">Möglich sind 1 bis 100 Konten und 1 bis 365 Tage.</p>}
      {fresh && <div className="notice" role="status"><p>Der Link ist fertig. Wer ihn öffnet, kann ein Konto anlegen.</p><LinkRow code={fresh} /></div>}</section>
    <section aria-labelledby="alle"><h2 id="alle">Einladungen</h2><Loaded q={q}>{list => list.length === 0 ? <p className="placeholder">Noch keine Einladung erstellt.</p> : <ul className="entries">{list.map(i => { const st = inviteState(i); return <li key={i.hash}>
      <div><b>{i.note || 'Ohne Bezeichnung'}</b><em className={`tag${st === 'offen' ? '' : ' mute'}`}>{st}</em><p className="hint">{i.used} von {i.max_uses} benutzt, gültig bis {moment(i.expires_at)}</p>{st === 'offen' && (i.code ? <LinkRow code={i.code} /> : <p className="hint">Vor Version 5.14 erstellt, der Code ist nicht mehr lesbar.</p>)}</div>
      <div className="r">{st === 'offen' && <button className="link" onClick={() => setEnd(i)}>Beenden</button>}</div></li> })}</ul>}</Loaded></section>
    {end && <Confirm title="Einladung beenden?" action="Beenden" busy={stop.isPending} onClose={() => setEnd(null)} onYes={() => stop.mutate(end, { onSettled: () => setEnd(null) })} text="Mit diesem Link kann danach niemand mehr ein Konto anlegen. Schon angelegte Konten bleiben bestehen." />}</>
}
function LinkRow({ code }: { code: string }) {
  const link = inviteLink(location.href, code), copy = () => void navigator.clipboard.writeText(link).then(() => toast('Link kopiert'), () => toast('Kopieren nicht möglich. Bitte den Link markieren.', 'error'))
  return <div className="link-row"><code>{link}</code><p className="actions"><button onClick={copy}>Link kopieren</button>{'share' in navigator && <button onClick={() => void navigator.share({ title: 'Einladung zu StockWatch', text: 'Du kannst StockWatch testen. Mit diesem Link legst du ein Konto an:', url: link }).catch(() => {})}>Teilen</button>}</p></div>
}

function Users() {
  const q = useAdmin('admin_users'), [find, setFind] = useState(''), [open, setOpen] = useState<AdminUser | null>(null), today = todayIso()
  return <section aria-labelledby="nutzer"><h2 id="nutzer">Benutzer</h2><Loaded q={q}>{list => { const rows = list.filter(u => `${u.email} ${u.note} ${u.invite ?? ''}`.toLowerCase().includes(find.trim().toLowerCase())); return <>
    {list.length > 5 && <div className="field narrow"><label htmlFor="suche">Suchen</label><input id="suche" type="search" value={find} onChange={e => setFind(e.target.value)} /></div>}
    <ul className="entries">{rows.map(u => { const over = !!u.until && u.until < today; return <li key={u.id}><div><b>{u.email}</b>{u.me && <span className="quiet"> du</span>}{u.role === 'admin' && <em className="tag">Admin</em>}{(u.status !== 'active' || over) && <em className="tag warn">{over ? 'Abgelaufen' : STATUS[u.status]}</em>}
      <p className="hint">{[u.note, u.invite && `eingeladen über „${u.invite}“`, `Konto seit ${day(u.created_at)}`, u.last_sign_in_at ? `zuletzt angemeldet ${moment(u.last_sign_in_at)}` : 'noch nie angemeldet', whole(u.transactions, 'Buchung', 'Buchungen'), u.calls > 0 && `${whole(u.calls, 'Kursabruf', 'Kursabrufe')} in 24 Stunden`, u.two_step ? 'Anmeldung mit Code' : 'ohne Code', u.until && !over && `Zugang bis ${day(u.until)}`, !u.alerts && 'ohne Kursalarme', u.alerts && !u.mail && 'ohne E-Mails'].filter(Boolean).join(', ')}</p></div>
      <div className="r"><button className="link" aria-label={`${u.email} bearbeiten`} onClick={() => setOpen(u)}>Bearbeiten</button></div></li> })}</ul>
    {rows.length === 0 && <p className="hint">Niemand gefunden.</p>}<p className="hint">Du siehst hier nur Verwaltungsdaten. Aktien und Beträge anderer Nutzer zeigt StockWatch nicht.</p></> }}</Loaded>
    {open && <EditUser u={open} onClose={() => setOpen(null)} />}</section>
}
function EditUser({ u, onClose }: { u: AdminUser; onClose: () => void }) {
  const [role, setRole] = useState(u.role), [status, setStatus] = useState<Status>(u.status), [alerts, setAlerts] = useState(u.alerts), [mail, setMail] = useState(u.mail), [until, setUntil] = useState(u.until ?? ''), [note, setNote] = useState(u.note)
  const [ask, setAsk] = useState<'password' | 'delete' | 'admin' | null>(null), [password, setPassword] = useState(''), [word, setWord] = useState(''), admin = role === 'admin'
  const save = useAct<void>(s => s.admin('admin_set_access', { p_user: u.id, p_role: role, p_status: admin ? 'active' : status, p_alerts: alerts, p_mail: mail, p_until: admin ? null : until || null, p_note: note.trim() }), 'Gespeichert')
  const reset = useAct<void>(async s => setPassword((await s.admin('admin-password', { user: u.id })).password), ''), drop = useAct<void>(s => s.admin('admin-delete', { user: u.id }), 'Konto gelöscht')
  const store = () => save.mutate(undefined, { onSuccess: onClose, onError: () => setAsk(null) })
  if (password) return <Dialog title="Neues Passwort" onClose={onClose}><div className="dialog-body"><p>Das neue Passwort für <b>{u.email}</b> lautet:</p><p><code className="secret-key">{password}</code> <button className="link" onClick={() => void navigator.clipboard.writeText(password).then(() => toast('Passwort kopiert'), () => toast('Kopieren nicht möglich. Bitte markieren.', 'error'))}>Kopieren</button></p><p className="hint">Es wird nur jetzt angezeigt. Gib es persönlich weiter. Der Nutzer kann es in den Einstellungen unter „Passwort ändern“ durch ein eigenes ersetzen.</p></div><footer className="dialog-foot"><button className="primary" onClick={onClose}>Fertig</button></footer></Dialog>
  if (ask === 'password') return <Confirm title="Neues Passwort setzen?" action="Passwort setzen" busy={reset.isPending} onClose={() => setAsk(null)} onYes={() => reset.mutate(undefined, { onError: () => setAsk(null) })} text={<>Das bisherige Passwort von <b>{u.email}</b> gilt danach nicht mehr. Du bekommst ein neues angezeigt.</>} />
  if (ask === 'admin') return <Confirm title="Zum Admin machen?" action="Zum Admin machen" busy={save.isPending} onClose={() => setAsk(null)} onYes={store} text={<><b>{u.email}</b> kann danach alles, was du hier kannst: Konten sperren, Passwörter setzen, Einstellungen ändern und dir die Adminrolle nehmen.</>} />
  if (ask === 'delete') return <Dialog title="Konto löschen?" onClose={() => setAsk(null)}><div className="dialog-body"><p>Das Konto <b>{u.email}</b> wird mit allen Depots, Buchungen und Sicherungen endgültig gelöscht. Das lässt sich nicht rückgängig machen.</p><div className="field"><label htmlFor="del">Zur Bestätigung LÖSCHEN eingeben</label><input id="del" autoComplete="off" value={word} onChange={e => setWord(e.target.value)} /></div></div>
    <footer className="dialog-foot"><button onClick={() => setAsk(null)}>Abbrechen</button><button className="danger" disabled={word.trim() !== 'LÖSCHEN' || drop.isPending} onClick={() => drop.mutate(undefined, { onSuccess: onClose })}>Endgültig löschen</button></footer></Dialog>
  return <Dialog title={u.email} onClose={onClose}><form onSubmit={e => { e.preventDefault(); if (save.isPending) return; if (admin && u.role !== 'admin') setAsk('admin'); else store() }}><div className="dialog-body tall">
    <div className="field"><label htmlFor="ur">Rolle</label><select id="ur" value={role} disabled={u.me} onChange={e => setRole(e.target.value as AdminUser['role'])}><option value="user">Nutzer</option><option value="admin">Admin</option></select>{u.me && <p className="hint">Deine eigene Rolle kannst du nicht ändern, damit immer ein Admin bleibt.</p>}</div>
    {!admin && <><fieldset className="choices"><legend>Zugang</legend>{([['active', 'darf alles nutzen'], ['readonly', 'sieht seine Daten, kann aber nichts ändern'], ['blocked', 'kommt nicht mehr an seine Daten']] as [Status, string][]).map(([k, t]) => <label key={k} className="check"><input type="radio" name="status" checked={status === k} onChange={() => setStatus(k)} /> <span><b>{STATUS[k]}</b> <span className="quiet">{t}</span></span></label>)}</fieldset>
      <div className="field"><label htmlFor="uu">Zugang bis <span className="quiet">(leer = unbegrenzt)</span></label><input id="uu" type="date" value={until} onChange={e => setUntil(e.target.value)} /></div></>}
    <fieldset className="choices"><legend>Funktionen</legend><label className="check"><input type="checkbox" checked={alerts} onChange={e => setAlerts(e.target.checked)} /> Kursalarme</label><label className="check"><input type="checkbox" checked={mail && alerts} disabled={!alerts} onChange={e => setMail(e.target.checked)} /> Kursalarme per E-Mail</label></fieldset>
    <div className="field"><label htmlFor="un">Notiz <span className="quiet">(nur für Admins sichtbar)</span></label><input id="un" maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></div>
    {!u.me && u.role !== 'admin' && <div className="danger-zone"><button type="button" onClick={() => setAsk('password')}>Neues Passwort setzen</button><button type="button" className="danger" onClick={() => setAsk('delete')}>Konto löschen</button></div>}</div>
    <footer className="dialog-foot"><button type="button" onClick={onClose}>Abbrechen</button><button className="primary" disabled={save.isPending}>Speichern</button></footer></form></Dialog>
}

function AdminOptions() { const q = useAdmin('admin_settings'); return <Loaded q={q}>{s => <OptionsForm s={s} />}</Loaded> }
function OptionsForm({ s }: { s: AdminSettings }) {
  const [open, setOpen] = useState(s.signup_open), [notice, setNotice] = useState(s.notice), [i, setI] = useState<Imprint>(() => parseImprint(s.imprint)), gaps = imprintGaps(i), empty = !imprintText(i), holes = noticeGaps(notice), qc = useQueryClient()
  const save = useAct<void>(async x => { await x.admin('admin_save_settings', { p_signup: open, p_notice: notice, p_imprint: imprintText(i) }); await qc.invalidateQueries({ queryKey: ['access'] }) }, 'Einstellungen gespeichert')
  const line = (k: keyof Imprint, label: string, auto: string, type = 'text') => <div className="field"><label htmlFor={'im' + k}>{label}</label><input id={'im' + k} type={type} maxLength={90} autoComplete={auto} value={i[k]} onChange={e => setI({ ...i, [k]: e.target.value })} /></div>
  return <form className="stack" onSubmit={e => { e.preventDefault(); if (!save.isPending && (empty || !gaps.length) && !holes.length) save.mutate() }}>
    <section><h2>Registrierung</h2><label className="check"><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} /> Neue Konten mit Einladung erlauben</label><p className="hint">Ausgeschaltet kann niemand ein Konto anlegen, auch nicht mit gültigem Link.</p></section>
    <section><h2>Mitteilung an alle <span className="quiet">(freiwillig)</span></h2><p>Steht als Balken oben auf jeder Seite, bei allen angemeldeten Nutzern und auch bei dir. Es wird keine E-Mail und keine Push-Nachricht verschickt.</p>
      <div className="templates" role="group" aria-label="Vorlagen"><span className="quiet">Vorlage einsetzen:</span>{NOTICES.map(([n, t]) => <button key={n} type="button" onClick={() => setNotice(t)}>{n}</button>)}</div><div className="field"><label htmlFor="mit">Text</label><textarea id="mit" rows={3} maxLength={400} value={notice} onChange={e => setNotice(e.target.value)} /><p className="hint">{notice.length} von 400 Zeichen. {notice.trim() ? 'Zum Entfernen das Feld leeren und speichern.' : 'Leer heißt: Niemand sieht eine Mitteilung.'}</p></div>
      {holes.length > 0 && <p className="hint error" role="alert">Bitte noch ausfüllen: {holes.join(', ')}</p>}
      {notice.trim() !== '' && <><p className="quiet">So sehen es die Nutzer:</p><p className="demo-bar as-seen">{notice.trim()}</p>{notice.trim() !== s.notice && !holes.length && <p className="hint">Noch nicht gespeichert. Unten auf „Einstellungen speichern“ tippen.</p>}{notice.trim() !== '' && <p className="actions"><button type="button" onClick={() => setNotice('')}>Feld leeren</button></p>}</>}</section>
    <section><h2>Impressum</h2><div className="admin-form">{line('name', 'Vor- und Nachname', 'name')}{line('street', 'Straße und Hausnummer', 'street-address')}{line('city', 'PLZ und Ort', 'off')}{line('mail', 'E-Mail-Adresse', 'email', 'email')}{line('phone', 'Telefon (freiwillig)', 'tel', 'tel')}</div>
      {!empty && gaps.length > 0 && <p className="hint error" role="alert">Es fehlt noch: {gaps.join(', ')}.</p>}<p className="hint">Diese Angaben sind öffentlich, auch ohne Anmeldung. Sie erscheinen sofort im <a href="#/impressum">Impressum</a> und in der Datenschutzerklärung und haben Vorrang vor der Variablen in GitHub.</p></section>
    <p className="actions"><button className="primary" disabled={save.isPending || holes.length > 0 || (!empty && gaps.length > 0)}>Einstellungen speichern</button></p></form>
}

function System() {
  const q = useAdmin('admin_system')
  return <Loaded q={q}>{s => <>
    <section><h2>Kursquellen</h2><ul className="entries">{s.sources.map(x => { const bad = !!x.last_error_at && (!x.last_ok || Date.parse(x.last_error_at) > Date.parse(x.last_ok)); return <li key={x.source}><div><b>{x.source}</b><p className="hint">{x.last_ok ? `Letzter Abruf ${moment(x.last_ok)}` : 'Noch kein Abruf'}{x.last_error_at && `, letzter Fehler ${moment(x.last_error_at)}: ${x.last_error}`}</p></div><b className={bad ? 'neg' : 'pos'}>{bad ? 'Gestört' : 'In Ordnung'}</b></li> })}</ul>{s.sources.length === 0 && <p className="hint">Noch keine Abrufe.</p>}</section>
    <section><h2>Prüfung der Kursalarme</h2>{s.runs.length === 0 ? <p className="hint">Noch kein Lauf.</p> : <ul className="entries">{s.runs.map(r => <li key={r.at}><div>{r.result}</div><div className="r quiet">{moment(r.at)}</div></li>)}</ul>}</section>
    <section><h2>Programmfehler aller Nutzer</h2>{s.errors.length === 0 ? <p className="hint">Keine Fehler in den letzten 30 Tagen.</p> : <ul className="entries">{s.errors.map(e => <li key={e.message + e.page}><div><b>{e.message}</b><p className="hint">{e.page || 'Dashboard'}, Version {e.version}, {e.n}-mal bei {e.users} {e.users === 1 ? 'Konto' : 'Konten'}</p></div><div className="r quiet">{moment(e.at)}</div></li>)}</ul>}<p className="hint">Beträge, Aktiennamen und eigene Texte sind entfernt.</p></section>
    <section><h2>Größte Tabellen</h2><ul className="entries">{s.tables.map(t => <li key={t.name}><div>{t.name}</div><div className="r">{mb(t.bytes)}</div></li>)}</ul></section></>}</Loaded>
}
function Journal() {
  const q = useAdmin('admin_journal')
  return <section><h2>Protokoll</h2><Loaded q={q}>{l => l.length === 0 ? <p className="hint">Noch keine Einträge.</p> : <ul className="entries">{l.map(x => <li key={x.id}><div><b>{JOBS[x.action] ?? x.action}</b>{x.target && <> {x.target}</>}<p className="hint">{[x.detail, `von ${x.admin}`].filter(Boolean).join(', ')}</p></div><div className="r quiet">{moment(x.at)}</div></li>)}</ul>}</Loaded><p className="hint">Die letzten 100 Einträge. Nach einem Jahr werden sie gelöscht.</p></section>
}
