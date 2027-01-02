import type { Session } from '@supabase/supabase-js'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { reportTo } from './data/errors'
import { StoreContext, useAccess } from './data/hooks'
import { signOut } from './data/signOut'
import { clearOffline, offlineStore, storedSession, useOffline } from './data/offline'
import type { Store } from './data/store'
import { client, needsCode, SESSION_KEY, supabaseStore } from './data/supabase'
import { Auth, CodeStep, Frame, NewPassword, Setup } from './pages/Auth'
import { Inbox } from './ui/Inbox'
import { INFO_PAGES } from './pages/infoPages'
import { Charts } from './pages/Charts'
import { Bookings } from './pages/Bookings'
import { Overview } from './pages/Overview'
import { Plans } from './pages/Plans'
import { Portfolio } from './pages/Portfolio'
import { Security } from './pages/Security'
import { Watchlist } from './pages/Watchlist'
import { Shell } from './ui/Shell'
import { Toasts } from './ui/basics'
import { PublicLinks } from './ui/Footer'
import { Catch, UpdateBar } from './ui/Frame'
import { usePrivate } from './ui/privacy'
import { useRoute } from './ui/route'

// Selten gebrauchte Bereiche kommen erst beim Öffnen. Der Service Worker hält sie danach für den Betrieb ohne Internet bereit.
const Analysis = lazy(() => import('./pages/Analysis').then(m => ({ default: m.Analysis }))), Import = lazy(() => import('./pages/Import').then(m => ({ default: m.Import })))
const Admin = lazy(() => import('./pages/Admin').then(m => ({ default: m.Admin })))
const Info = lazy(() => import('./pages/Info').then(m => ({ default: m.Info })))
const Settings = lazy(() => import('./pages/Settings').then(m => ({ default: m.Settings }))), Depots = lazy(() => import('./pages/Depots').then(m => ({ default: m.Depots })))

// „always“: Ohne Internet liefert der Offline-Speicher die Antwort, statt dass Abfragen ewig warten.
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, networkMode: 'always' }, mutations: { networkMode: 'always' } } })

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(client ? undefined : null)
  const [recovery, setRecovery] = useState(false)
  const [demo, setDemo] = useState(import.meta.env.VITE_DEMO === '1'), [demoData, setDemoData] = useState<Store | null>(null)
  useEffect(() => { if (demo) void import('./data/demo').then(m => setDemoData(m.demoStore())); else setDemoData(null) }, [demo])
  useEffect(() => {
    if (!client) return
    // Ohne Verbindung kann Supabase eine abgelaufene Anmeldung nicht erneuern. Dann gilt die auf dem Gerät gespeicherte, solange sie nicht ungültig ist.
    const local = () => setSession(s => s ?? storedSession(SESSION_KEY) ?? s), wait = setTimeout(local, 4000)
    if (!navigator.onLine) local()
    const { data } = client.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (event === 'SIGNED_OUT') void clearOffline()
      const kept = s ?? (event === 'INITIAL_SESSION' ? storedSession(SESSION_KEY) : null)
      // Hat der Anmeldedienst eine beendete Anmeldung schon vor diesem Zuhörer verworfen, kommt kein SIGNED_OUT. Der Stand muss trotzdem weg.
      if (event === 'INITIAL_SESSION' && !kept) void clearOffline()
      setSession(kept)
    })
    return () => { clearTimeout(wait); data.subscription.unsubscribe() }
  }, [])
  const user = session?.user.id, code = needsCode(session)
  // Je Konto ein eigener Speicher: Nach einem Kontowechsel bleiben keine fremden Daten im Arbeitsspeicher.
  const ctx = useMemo(() => {
    if (demo) return demoData && { store: demoData, queries: newClient() }
    return user && client ? { store: offlineStore(supabaseStore(client), user), queries: newClient() } : null
  }, [demo, demoData, user])
  // Ohne Verbindung alle fünf Sekunden nachsehen. Ist sie wieder da, alles einmal neu laden.
  const queries = ctx?.queries, away = useOffline() !== false
  useEffect(() => {
    if (!queries || !away) return
    const look = () => { if (navigator.onLine) void queries.invalidateQueries({ queryKey: ['depot'] }) }, t = setInterval(look, 5000)
    addEventListener('online', look); return () => { clearInterval(t); removeEventListener('online', look); void queries.invalidateQueries() }
  }, [queries, away])
  useEffect(() => { reportTo(ctx && !demo && !code ? r => ctx.store.logError(r) : null) }, [ctx, demo, code])

  const [route = '', sub] = useRoute(), info = INFO_PAGES.includes(route)
  let view, outside = true
  if (ctx && (demo || !(recovery || code))) { outside = false; view = (
    <StoreContext value={ctx.store}><QueryClientProvider client={ctx.queries}>
      <Pages email={demo ? null : session?.user.email ?? ''} leaveDemo={demo && import.meta.env.VITE_DEMO !== '1' ? () => setDemo(false) : undefined} />
    </QueryClientProvider></StoreContext>) }
  else if (info) view = <Frame wide><a className="back" href="#/">Zurück zur Anmeldung</a><Suspense fallback={<p className="quiet">Wird geladen …</p>}><Info page={route} id={sub} /></Suspense></Frame>
  else if (demo) view = <p className="center quiet">Demo wird geladen …</p>
  else if (!client) view = <Setup onDemo={() => setDemo(true)} />
  else if (session === undefined) view = <p className="center quiet">Wird geladen …</p>
  else if (code) view = <CodeStep email={session?.user.email ?? ''} />
  else if (recovery) view = <NewPassword done={() => setRecovery(false)} />
  else view = <Auth onDemo={() => setDemo(true)} />
  return <><UpdateBar /><Catch key={user}>{view}</Catch>{outside && <PublicLinks />}<Toasts /></>
}

function Pages({ email, leaveDemo }: { email: string | null; leaveDemo?: () => void }) {
  const [page = '', id] = useRoute()
  const access = useAccess().data
  usePrivate() // zeichnet beim Umschalten alles neu, ohne Eingaben zu verlieren
  if (access?.status === 'blocked') return <Frame><h1>Zugang gesperrt</h1><p>Dein Zugang zu StockWatch ist {access.until ? 'abgelaufen oder ' : ''}gesperrt. Deine Daten sind noch da, aber nicht abrufbar. Bitte wende dich an den Betreiber, seine Adresse steht im <a href="#/impressum">Impressum</a>.</p>{INFO_PAGES.includes(page) && <Suspense><Info page={page} /></Suspense>}<p className="actions"><button onClick={() => void signOut()}>Abmelden</button></p></Frame>
  return (
    <Shell page={page} id={id} leaveDemo={leaveDemo} access={access ?? null}><Catch at={`${page}/${id ?? ''}`}><Suspense fallback={<p className="center quiet">Wird geladen …</p>}>
      {page === 'portfolio' ? <Portfolio /> : page === 'charts' ? <Charts id={id} /> : page === 'aktie' && id ? <Security key={id} id={id} /> : page === 'auswertung' ? <Analysis tab={id} /> : page === 'watchlist' ? <Watchlist tab={id} /> : page === 'nachrichten' ? <Inbox tab={id} /> : page === 'depots' ? <Depots /> : page === 'sparplaene' ? <Plans /> : page === 'import' ? <Import /> :
        page === 'buchungen' ? <Bookings key={id} find={id} /> : page === 'admin' ? <Admin tab={id} /> : page === 'einstellungen' ? <Settings email={email} /> : INFO_PAGES.includes(page) ? <Info page={page} id={id} /> : <Overview />}
    </Suspense></Catch></Shell>)
}
