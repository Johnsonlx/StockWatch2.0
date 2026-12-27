import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { moment } from '../core/format'
import { useStore } from '../data/hooks'
import { explain, NOT_EXTENDED } from '../data/store'
import { client } from '../data/supabase'
import { Confirm, Dialog, toast } from './basics'

export const cleanCode = (v: string) => v.replace(/\D/g, '').slice(0, 6)
export const CodeInput = ({ value, onChange, id }: { value: string; onChange: (v: string) => void; id: string }) =>
  <input id={id} className="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required pattern="\d{6}" title="sechs Ziffern" value={value} onChange={e => onChange(cleanCode(e.target.value))} />

const ok = <T,>(r: { data: T; error: unknown }): NonNullable<T> => { if (r.error) throw r.error; return r.data! }
interface Setup { id: string; totp: { qr_code: string; secret: string; uri: string } }

/** Anmeldung mit einem zusätzlichen Code, über die eingebaute Funktion von Supabase. */
export function TwoStep() {
  const store = useStore(), qc = useQueryClient(), [setup, setSetup] = useState<Setup | null>(null), [drop, setDrop] = useState<string | null>(null)
  // Nur anbieten, wenn auch die Datenbank den Code verlangt; sonst wäre der Schutz nur Schein.
  const safety = useQuery({ queryKey: ['safety'], queryFn: () => store.safety() })
  const q = useQuery({ queryKey: ['factors'], queryFn: async () => ok(await client!.auth.mfa.listFactors()).all })
  const active = q.data?.filter(f => f.status === 'verified') ?? []
  const start = useMutation({
    mutationFn: async (): Promise<Setup> => {
      // Reste einer abgebrochenen Einrichtung entfernen
      for (const f of ok(await client!.auth.mfa.listFactors()).all) if (f.status === 'unverified') await client!.auth.mfa.unenroll({ factorId: f.id })
      return ok(await client!.auth.mfa.enroll({ factorType: 'totp', issuer: 'StockWatch', friendlyName: `Eingerichtet ${new Date().toISOString().slice(0, 19)}` })) as Setup
    },
    onSuccess: setSetup, onError: e => toast(explain(e), 'error'),
  })
  const remove = useMutation({
    mutationFn: async (factorId: string) => { ok(await client!.auth.mfa.unenroll({ factorId })); await client!.auth.refreshSession() },
    onSuccess: () => toast('Authenticator-App entfernt'), onError: e => toast(explain(e), 'error'), onSettled: () => { setDrop(null); void qc.invalidateQueries({ queryKey: ['factors'] }) },
  })
  return <section aria-labelledby="zwei"><h2 id="zwei">Anmeldung in zwei Schritten</h2>
    {q.error || safety.error ? <p className="error">{explain(q.error ?? safety.error)}</p> : !q.data || safety.isPending ? <p className="quiet">Wird geladen …</p> : !safety.data && !active.length ? <p className="notice">{NOT_EXTENDED}</p> : <>
      <p>{active.length ? <><b className="pos">Eingeschaltet.</b> Nach dem Passwort fragt StockWatch den sechsstelligen Code aus deiner Authenticator-App ab.</> : <><b>Ausgeschaltet.</b> Mit einem zusätzlichen Code aus einer Authenticator-App ist dein Depot auch dann geschützt, wenn jemand dein Passwort kennt.</>}</p>
      {active.length > 0 && <ul className="entries">{active.map(f => <li key={f.id}><div>Authenticator-App <span className="quiet">eingerichtet {moment(f.created_at)}</span></div><button className="link" onClick={() => setDrop(f.id)}>Entfernen</button></li>)}</ul>}
      <p className="actions"><button className={active.length ? undefined : 'primary'} disabled={start.isPending} onClick={() => start.mutate()}>{active.length ? 'Zweites Gerät einrichten' : 'Code einrichten'}</button></p>
      {active.length === 1 && <p className="hint">Richte ein zweites Gerät ein, zum Beispiel dein Tablet. Dann kommst du auch hinein, wenn das Handy fehlt.</p>}</>}
    {setup && <Enroll setup={setup} onClose={done => { setSetup(null); if (!done) void client!.auth.mfa.unenroll({ factorId: setup.id }); void qc.invalidateQueries({ queryKey: ['factors'] }) }} />}
    {drop && <Confirm title="Authenticator-App entfernen?" action="Entfernen" busy={remove.isPending} onClose={() => setDrop(null)} onYes={() => remove.mutate(drop)} text={active.length === 1 ? 'Danach reicht zur Anmeldung wieder das Passwort allein.' : 'Codes von diesem Gerät gelten danach nicht mehr. Deine andere App bleibt eingerichtet.'} />}
  </section>
}

function Enroll({ setup, onClose }: { setup: Setup; onClose: (done: boolean) => void }) {
  const [code, setCode] = useState(''), [kept, setKept] = useState(false)
  const verify = useMutation({ mutationFn: async () => ok(await client!.auth.mfa.challengeAndVerify({ factorId: setup.id, code })), onSuccess: () => { toast('Anmeldung in zwei Schritten ist eingerichtet'); onClose(true) } })
  return <Dialog title="Authenticator-App einrichten" onClose={() => onClose(false)}><form onSubmit={e => { e.preventDefault(); if (!verify.isPending) verify.mutate() }}><div className="dialog-body">
    <p>1. Scanne das Bild mit einer Authenticator-App, zum Beispiel „Passwörter“ auf dem iPhone, Google Authenticator oder Microsoft Authenticator.</p>
    <img className="qr" src={setup.totp.qr_code} alt="QR-Code zum Einrichten der Authenticator-App" />
    <p className="actions"><a className="button" href={setup.totp.uri}>Auf diesem Gerät einrichten</a></p>
    <div><p>2. Bewahre diesen Schlüssel sicher auf, zum Beispiel in deinem Passwortmanager. Damit richtest du die App neu ein, wenn das Handy verloren geht.</p>
      <p><code className="secret-key">{setup.totp.secret}</code> <button type="button" className="link" onClick={() => void navigator.clipboard.writeText(setup.totp.secret).then(() => toast('Schlüssel kopiert'), () => toast('Kopieren nicht möglich. Bitte den Schlüssel markieren.', 'error'))}>Kopieren</button></p>
      <label className="check"><input type="checkbox" required checked={kept} onChange={e => setKept(e.target.checked)} /> Ich habe den Schlüssel aufbewahrt</label></div>
    <div className="field"><label htmlFor="neucode">3. Code aus der App</label><CodeInput id="neucode" value={code} onChange={v => { setCode(v); verify.reset() }} />{verify.error && <p role="alert" className="hint error">{explain(verify.error)}</p>}</div>
  </div><footer className="dialog-foot"><button type="button" onClick={() => onClose(false)}>Abbrechen</button><button className="primary" disabled={verify.isPending || !kept || code.length !== 6}>Einschalten</button></footer></form></Dialog>
}
