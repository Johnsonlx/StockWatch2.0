import { useState, type FormEvent, type ReactNode } from 'react'
import { client } from '../data/supabase'
import { explain } from '../data/store'
import { toast } from '../ui/basics'

const Frame = ({ children }: { children: ReactNode }) => <main className="auth"><p className="brand">StockWatch</p>{children}</main>
export function Setup({ onDemo }: { onDemo: () => void }) {
  return <Frame><h1>Noch nicht mit einer Datenbank verbunden</h1><p>Trage in der Datei <code>.env</code> die Adresse und den öffentlichen Schlüssel deines Supabase-Projekts ein und starte die Anwendung neu. Die Schritte stehen in <code>docs/EINRICHTUNG.md</code>.</p><button className="primary" onClick={onDemo}>Demo mit erfundenen Daten ansehen</button></Frame>
}
export function Auth({ onDemo }: { onDemo: () => void }) {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in'), [email, setEmail] = useState(''), [pass, setPass] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const title = { in: 'Anmelden', up: 'Konto anlegen', reset: 'Passwort zurücksetzen' }[mode]
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    const back = location.origin + location.pathname
    try {
      if (mode === 'in') { const { error } = await client!.auth.signInWithPassword({ email, password: pass }); if (error) throw error }
      else if (mode === 'up') {
        if (pass.length < 10) throw new Error('password too short')
        const { data, error } = await client!.auth.signUp({ email, password: pass, options: { emailRedirectTo: back } }); if (error) throw error
        if (!data.session) setMsg({ ok: true, text: 'Fast fertig: Bitte den Link in der Bestätigungs-E-Mail öffnen.' })
      } else { const { error } = await client!.auth.resetPasswordForEmail(email, { redirectTo: back }); if (error) throw error; setMsg({ ok: true, text: 'Falls es ein Konto zu dieser Adresse gibt, ist der Link unterwegs.' }) }
    } catch (x) { setMsg({ ok: false, text: explain(x) }) } finally { setBusy(false) }
  }
  const sw = (m: typeof mode) => { setMode(m); setMsg(null) }
  return <Frame><h1>{title}</h1><form onSubmit={submit}>
    <div className="field"><label htmlFor="em">E-Mail</label><input id="em" type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></div>
    {mode !== 'reset' && <div className="field"><label htmlFor="pw">Passwort</label><input id="pw" type="password" required autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={pass} onChange={e => setPass(e.target.value)} />{mode === 'up' && <p className="hint">Mindestens 10 Zeichen</p>}</div>}
    {msg && <p role="alert" className={msg.ok ? 'notice' : 'hint error'}>{msg.text}</p>}
    <button className="primary" disabled={busy}>{busy ? 'Einen Moment …' : { in: 'Anmelden', up: 'Konto anlegen', reset: 'Link anfordern' }[mode]}</button></form>
    <p className="actions">{mode !== 'in' && <button className="link" onClick={() => sw('in')}>Zur Anmeldung</button>}{mode !== 'up' && <button className="link" onClick={() => sw('up')}>Konto anlegen</button>}{mode === 'in' && <button className="link" onClick={() => sw('reset')}>Passwort vergessen</button>}<button className="link" onClick={onDemo}>Demo ansehen</button></p></Frame>
}
export function NewPassword({ done }: { done: () => void }) {
  const [pass, setPass] = useState(''), [err, setErr] = useState('')
  return <Frame><h1>Neues Passwort</h1><form onSubmit={async e => { e.preventDefault(); if (pass.length < 10) return setErr('Bitte mindestens 10 Zeichen.'); const { error } = await client!.auth.updateUser({ password: pass }); if (error) setErr(explain(error)); else { toast('Passwort geändert'); done() } }}>
    <div className="field"><label htmlFor="np">Neues Passwort</label><input id="np" type="password" autoComplete="new-password" value={pass} onChange={e => setPass(e.target.value)} />{err && <p className="hint error">{err}</p>}</div><button className="primary">Passwort speichern</button></form></Frame>
}
