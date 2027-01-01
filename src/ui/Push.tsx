import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { moment } from '../core/format'
import { useSave, useStore } from '../data/hooks'
import { useOffline } from '../data/offline'
import { explain, NOT_EXTENDED } from '../data/store'
import type { AlertChannel } from '../core/types'
import { toast } from './basics'
import { current, disable, enable, isIos, pushState } from './push'

const WAYS: [AlertChannel, string][] = [['mail', 'E-Mail'], ['push', 'Push'], ['both', 'Beides']]
/** Geräte mit Push und dieses Gerät */
export function usePush() {
  const store = useStore()
  return useQuery({ queryKey: ['push'], queryFn: async () => ({ server: await store.push(), here: (await current())?.endpoint ?? null }) })
}
export function Push({ channel }: { channel: AlertChannel }) {
  const store = useStore(), qc = useQueryClient(), state = pushState(), offline = useOffline() !== false, [busy, setBusy] = useState(false)
  const q = usePush()
  const way = useSave<AlertChannel>((s, c) => s.saveAlertChannel(c), 'Benachrichtigung gespeichert')
  const act = (f: () => Promise<unknown>, done: string) => async () => { setBusy(true); try { await f(); toast(done) } catch (e) { toast(explain(e), 'error') } finally { setBusy(false); void qc.invalidateQueries({ queryKey: ['push'] }) } }
  const test = async () => { setBusy(true); try { const r = await store.testPush(); toast(r.ok ? 'Testnachricht gesendet.' : r.reason ?? 'Nicht gesendet.', r.ok ? 'ok' : 'error') } catch (e) { toast(explain(e), 'error') } finally { setBusy(false) } }
  const s = q.data?.server, here = s?.devices.find(d => d.endpoint === q.data!.here)
  return <section aria-labelledby="push"><h2 id="push">Push-Nachrichten</h2>
    {q.isPending ? <p className="quiet">Wird geladen …</p> : q.error ? <p className="error">{explain(q.error)}</p> : !s ? <p className="notice">{NOT_EXTENDED}</p> : <>
      {s.key === null && <p className="notice">Push funktioniert, sobald der Betreiber den Kursdienst „market“ aktualisiert hat. Bis dahin kommen Kursalarme per E-Mail.</p>}
      <h3>Wie sollen Kursalarme ankommen?</h3>
      <div className="segments small" role="group" aria-label="Benachrichtigung per">{WAYS.map(([k, l]) => <button key={k} aria-pressed={channel === k} disabled={offline || way.isPending || (k !== 'mail' && s.devices.length === 0 && channel !== k)} onClick={() => way.mutate(k)}>{l}</button>)}</div>
      <p className="hint">{s.devices.length === 0 ? 'Schalte zuerst auf mindestens einem Gerät Push ein.' : channel === 'push' ? 'Erreicht die Nachricht kein Gerät, kommt ersatzweise eine E-Mail, sofern eine Adresse hinterlegt ist.' : channel === 'both' ? 'Du bekommst beides.' : 'Push ist auf mindestens einem Gerät eingeschaltet, wird aber nicht genutzt. Wähle „Push“ oder „Beides“.'}</p>
      <h3>Dieses Gerät</h3>
      {state === 'install' ? <p>Auf iPhone und iPad gibt es Push nur in der App vom Startbildschirm. Die Schritte stehen unten.</p> : state === 'none' ? <p>Dieser Browser unterstützt keine Push-Nachrichten.</p>
        : s.key !== null && <p className="actions">{here ? <button disabled={busy || offline} onClick={act(() => disable(store), 'Push auf diesem Gerät ausgeschaltet')}>Hier ausschalten</button> : <button className="primary" disabled={busy || offline} onClick={act(() => enable(store, s.key!), 'Push auf diesem Gerät eingeschaltet')}>Hier einschalten</button>}{s.devices.length > 0 && <button disabled={busy || offline} onClick={test}>Testnachricht senden</button>}</p>}
      {s.devices.length > 0 && <><h3>Geräte mit Push</h3><ul className="entries">{s.devices.map(d => <li key={d.endpoint}><div><b>{d.label || 'Gerät'}</b>{d === here && <span className="quiet"> dieses Gerät</span>}<p className="hint">seit {moment(d.created_at)}</p></div>{d !== here && <div className="r"><button className="link" disabled={busy || offline} onClick={act(() => store.deletePush(d.endpoint), 'Gerät entfernt')}>Entfernen</button></div>}</li>)}</ul></>}
      <details className="more" open={state === 'install'}><summary>Einrichten auf iPhone und iPad</summary><ol className="steps">
        <li>StockWatch in <b>Safari</b> öffnen. Nötig ist iOS 16.4 oder neuer.</li>
        <li>Auf das <b>Teilen-Symbol</b> tippen, das Quadrat mit dem Pfeil nach oben. Je nach iOS-Version liegt es hinter den drei Punkten.</li>
        <li>Nach unten wischen und <b>„Zum Home-Bildschirm“</b> wählen. Ist „Als Web-App öffnen“ zu sehen, bleibt es eingeschaltet. Dann <b>„Hinzufügen“</b>.</li>
        <li>Safari schließen und StockWatch über das <b>neue Symbol</b> öffnen. Dort einmal anmelden.</li>
        <li>Unter <b>Mehr, Kursalarme</b> auf <b>„Hier einschalten“</b> tippen und die Frage nach Mitteilungen mit <b>„Erlauben“</b> beantworten.</li>
        <li><b>„Testnachricht senden“</b> antippen, danach oben „Push“ oder „Beides“ wählen.</li></ol>
        <p className="hint">Kommt nichts an: iPhone-Einstellungen, Mitteilungen, StockWatch prüfen, ebenso einen aktiven Fokus.{isIos() ? '' : ' Auf Android und am PC genügt „Hier einschalten“ im Browser.'}</p></details></>}
  </section>
}
