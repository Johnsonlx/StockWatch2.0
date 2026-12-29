import { useState, type FormEvent, type ReactNode } from 'react'
import { signOut } from '../data/signOut'
import { usePublicInfo } from '../data/publicInfo'
import { client } from '../data/supabase'
import { explain } from '../data/store'
import { toast } from '../ui/basics'
import { Logo } from '../ui/Shell'
import { useRoute } from '../ui/route'
import { usePageTitle } from '../ui/title'
import { CodeInput } from '../ui/TwoStep'

export const MIN = 10, MAX = 72 // mehr als 72 Zeichen verarbeitet Supabase nicht
/** „Konto anlegen“ zeigen (VITE_SIGNUP=1). Ob ein Einladungscode nötig ist, entscheidet Supabase über check_invite, nicht diese Seite. */
const SIGNUP = import.meta.env.VITE_SIGNUP === '1'
export const passwordOk = (p: string) => p.length >= MIN && new TextEncoder().encode(p).length <= MAX

/** Passwortfeld mit sichtbaren Vorgaben, die sich beim Tippen abhaken. */
export function NewPasswordField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false)
  const long = value.length >= MIN, fits = new TextEncoder().encode(value).length <= MAX
  const rule = (ok: boolean, text: string) => <li className={value && ok ? 'pos' : value ? 'neg' : ''}>{value ? (ok ? '✓' : '✗') : '•'} {text}</li>
  return <div className="field"><label htmlFor={id}>Passwort festlegen</label>
    <input id={id} type={show ? 'text' : 'password'} required autoComplete="new-password" aria-describedby={id + 'r'} value={value} onChange={e => onChange(e.target.value)} />
    <div id={id + 'r'} className="hint"><p><b>So muss das Passwort aussehen:</b></p>
      <ul>{rule(long, `mindestens ${MIN} Zeichen${value && !long ? `, es fehlen noch ${MIN - value.length}` : ''}`)}{rule(fits, `höchstens ${MAX} Zeichen`)}</ul>
      <p>Groß- und Kleinbuchstaben, Zahlen, Leerzeichen und Sonderzeichen sind erlaubt, aber nicht Pflicht. Am besten merken lassen sich mehrere Wörter hintereinander. Verwende kein Passwort, das du schon woanders nutzt.</p></div>
    <label className="check"><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Passwort anzeigen</label></div>
}

export const Frame = ({ children, wide }: { children: ReactNode; wide?: boolean }) => <main className={wide ? 'auth wide' : 'auth'}><p className="brand"><Logo /><span>StockWatch</span></p>{children}</main>
export function Setup({ onDemo }: { onDemo: () => void }) {
  return <Frame><h1>Noch nicht mit einer Datenbank verbunden</h1><p>Trage in der Datei <code>.env</code> die Adresse und den öffentlichen Schlüssel deines Supabase-Projekts ein und starte die Anwendung neu. Die Schritte stehen in <code>docs/EINRICHTUNG.md</code>.</p><button className="primary" onClick={onDemo}>Demo mit erfundenen Daten ansehen</button></Frame>
}
export function Auth({ onDemo }: { onDemo: () => void }) {
  // Einladungslink: #/einladung/CODE öffnet „Konto anlegen“ mit eingetragenem Code
  const [page, code = ''] = useRoute(), invited = SIGNUP && page === 'einladung' && /^[A-Za-z0-9-]{8,20}$/.test(code), closed = usePublicInfo()?.signup_open === false
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>(invited ? 'up' : 'in'), [email, setEmail] = useState(''), [pass, setPass] = useState(''), [invite, setInvite] = useState(invited ? code.toUpperCase() : ''), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const title = { in: 'Anmelden', up: 'Konto anlegen', reset: 'Passwort zurücksetzen' }[mode]
  usePageTitle(title)
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    const back = location.origin + location.pathname
    try {
      if (mode === 'in') { const { error } = await client!.auth.signInWithPassword({ email, password: pass }); if (error) throw error }
      else if (mode === 'up') {
        if (!passwordOk(pass)) return setMsg({ ok: false, text: `Das Passwort muss ${MIN} bis ${MAX} Zeichen lang sein.` })
        const { data, error } = await client!.auth.signUp({ email, password: pass, options: { emailRedirectTo: back, data: { invite: invite.trim() } } }); if (error) throw error
        if (data.session && page === 'einladung') location.hash = '#/'
        if (!data.session) setMsg({ ok: true, text: 'Fast fertig: Bitte den Link in der Bestätigungs-E-Mail öffnen.' })
      } else { const { error } = await client!.auth.resetPasswordForEmail(email, { redirectTo: back }); if (error) throw error; setMsg({ ok: true, text: 'Falls es ein Konto zu dieser Adresse gibt, ist der Link unterwegs.' }) }
    } catch (x) { setMsg({ ok: false, text: explain(x) }) } finally { setBusy(false) }
  }
  const sw = (m: typeof mode) => { setMode(m); setMsg(null) }
  return <Frame><h1>{title}</h1><p className="intro">{{ in: 'Dein Depot im Blick: Wert, Gewinn, Dividenden und Kursalarme an einem Ort.', up: 'Du brauchst eine E-Mail-Adresse, ein Passwort und deinen Einladungscode.', reset: 'Gib deine E-Mail-Adresse ein. Du bekommst einen Link, mit dem du ein neues Passwort festlegst.' }[mode]}</p>{mode === 'up' && closed && <p className="notice">Die Registrierung ist zurzeit geschlossen.</p>}<form onSubmit={submit}>
    <div className="field"><label htmlFor="em">E-Mail</label><input id="em" type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></div>
    {mode === 'up' && <NewPasswordField id="pw" value={pass} onChange={v => { setPass(v); setMsg(null) }} />}
    {mode === 'up' && <><div className="field"><label htmlFor="inv">Einladungscode</label><input id="inv" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCD-1234-EF56" value={invite} onChange={e => { setInvite(e.target.value); setMsg(null) }} /><p className="hint">Den Code bekommst du vom Betreiber. Ohne Code kannst du die Demo ansehen.</p></div>
      <p className="hint">Welche Daten gespeichert werden, steht unter <a href="#/datenschutz">Datenschutz</a>. Es gelten die <a href="#/hinweise">Nutzungshinweise</a>.</p></>}
    {mode === 'in' && <div className="field"><label htmlFor="pw">Passwort</label><input id="pw" type="password" required autoComplete="current-password" value={pass} onChange={e => setPass(e.target.value)} /></div>}
    {msg && <p role="alert" className={msg.ok ? 'notice' : 'hint error'}>{msg.text}</p>}
    <button className="primary" disabled={busy}>{busy ? 'Einen Moment …' : { in: 'Anmelden', up: 'Konto anlegen', reset: 'Link anfordern' }[mode]}</button></form>
    <p className="actions">{mode !== 'in' && <button className="link" onClick={() => sw('in')}>Zur Anmeldung</button>}{SIGNUP && !closed && mode !== 'up' && <button className="link" onClick={() => sw('up')}>Konto anlegen</button>}{mode === 'in' && <button className="link" onClick={() => sw('reset')}>Passwort vergessen</button>}</p>
    <div className="try"><p><b>Erst einmal umsehen?</b> Die Demo zeigt alles mit erfundenen Firmen und Kursen, ohne Konto.</p><button onClick={onDemo}>Demo ansehen</button></div></Frame>
}
export function NewPassword({ done }: { done: () => void }) {
  const [pass, setPass] = useState(''), [err, setErr] = useState('')
  usePageTitle('Neues Passwort')
  return <Frame><h1>Neues Passwort</h1><form onSubmit={async e => { e.preventDefault(); if (!passwordOk(pass)) return setErr(`Das Passwort muss ${MIN} bis ${MAX} Zeichen lang sein.`); const { error } = await client!.auth.updateUser({ password: pass }); if (error) setErr(explain(error)); else { toast('Passwort geändert'); done() } }}>
    <NewPasswordField id="np" value={pass} onChange={v => { setPass(v); setErr('') }} />{err && <p role="alert" className="hint error">{err}</p>}<button className="primary">Passwort speichern</button></form></Frame>
}
/** Zweiter Schritt der Anmeldung. Ohne gültigen Code gibt die Datenbank keine Zeile heraus. */
export function CodeStep({ email }: { email: string }) {
  const [code, setCode] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  usePageTitle('Code eingeben')
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr('')
    try {
      const { data, error } = await client!.auth.mfa.listFactors(); if (error) throw error
      if (!data.totp.length) { await client!.auth.refreshSession(); return } // inzwischen entfernt
      // Bei mehreren eingerichteten Geräten gilt der Code eines beliebigen.
      let last: unknown = null
      for (const f of data.totp) { last = (await client!.auth.mfa.challengeAndVerify({ factorId: f.id, code })).error; if (!last) return }
      throw last
    } catch (x) { setErr(explain(x)); setCode('') } finally { setBusy(false) }
  }
  return <Frame><h1>Code eingeben</h1><p>Öffne deine Authenticator-App und gib den sechsstelligen Code für StockWatch ein.</p><form onSubmit={submit}>
    <div className="field"><label htmlFor="code">Code</label><CodeInput id="code" value={code} onChange={v => { setCode(v); setErr('') }} /></div>
    {err && <p role="alert" className="hint error">{err}</p>}
    <button className="primary" disabled={busy || code.length !== 6}>{busy ? 'Einen Moment …' : 'Anmelden'}</button></form>
    <details><summary>Handy verloren?</summary><p className="hint">Nimm den Code vom zweiten eingerichteten Gerät. Oder trage den Schlüssel, den du beim Einrichten aufbewahrt hast, in eine neue Authenticator-App ein. Hast du beides nicht, wende dich an den Betreiber. Seine Adresse steht im <a href="#/impressum">Impressum</a>. (Als Betreiber: <code>docs/EINRICHTUNG.md</code>, Abschnitt 7.)</p></details>
    <p className="actions"><span className="quiet">{email}</span><button className="link" onClick={() => void signOut()}>Abmelden</button></p></Frame>
}
