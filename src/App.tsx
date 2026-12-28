import type { Session } from '@supabase/supabase-js'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { demoStore } from './data/demo'
import { StoreContext } from './data/hooks'
import { client, needsCode, supabaseStore } from './data/supabase'
import { Analysis } from './pages/Analysis'
import { Auth, CodeStep, NewPassword, Setup } from './pages/Auth'
import { Depots } from './pages/Depots'
import { Import } from './pages/Import'
import { Charts } from './pages/Charts'
import { Bookings } from './pages/Bookings'
import { Overview } from './pages/Overview'
import { Plans } from './pages/Plans'
import { Portfolio } from './pages/Portfolio'
import { Security } from './pages/Security'
import { Settings } from './pages/Settings'
import { Watchlist } from './pages/Watchlist'
import { Shell } from './ui/Shell'
import { Toasts } from './ui/basics'
import { usePrivate } from './ui/privacy'
import { useRoute } from './ui/route'

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } })

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(client ? undefined : null)
  const [recovery, setRecovery] = useState(false)
  const [demo, setDemo] = useState(import.meta.env.VITE_DEMO === '1')
  useEffect(() => {
    if (!client) return
    const { data } = client.auth.onAuthStateChange((event, s) => { if (event === 'PASSWORD_RECOVERY') setRecovery(true); setSession(s) })
    return () => data.subscription.unsubscribe()
  }, [])
  const user = session?.user.id, code = needsCode(session)
  // Je Konto ein eigener Speicher: Nach einem Kontowechsel bleiben keine fremden Daten im Arbeitsspeicher.
  const ctx = useMemo(() => {
    if (demo) return { store: demoStore(), queries: newClient() }
    return user && client ? { store: supabaseStore(client), queries: newClient() } : null
  }, [demo, user])

  let view
  if (ctx && (demo || !(recovery || code))) view = (
    <StoreContext value={ctx.store}><QueryClientProvider client={ctx.queries}>
      <Pages email={demo ? null : session?.user.email ?? ''} leaveDemo={demo && import.meta.env.VITE_DEMO !== '1' ? () => setDemo(false) : undefined} />
    </QueryClientProvider></StoreContext>)
  else if (!client) view = <Setup onDemo={() => setDemo(true)} />
  else if (session === undefined) view = <p className="center quiet">Wird geladen …</p>
  else if (code) view = <CodeStep email={session?.user.email ?? ''} />
  else if (recovery) view = <NewPassword done={() => setRecovery(false)} />
  else view = <Auth onDemo={() => setDemo(true)} />
  return <>{view}<Toasts /></>
}

function Pages({ email, leaveDemo }: { email: string | null; leaveDemo?: () => void }) {
  const [page = '', id] = useRoute()
  usePrivate() // zeichnet beim Umschalten alles neu, ohne Eingaben zu verlieren
  return (
    <Shell page={page} id={id} leaveDemo={leaveDemo}>
      {page === 'portfolio' ? <Portfolio /> : page === 'charts' ? <Charts id={id} /> : page === 'aktie' && id ? <Security key={id} id={id} /> : page === 'auswertung' ? <Analysis tab={id} /> : page === 'watchlist' ? <Watchlist tab={id} /> : page === 'depots' ? <Depots /> : page === 'sparplaene' ? <Plans /> : page === 'import' ? <Import /> :
        page === 'buchungen' ? <Bookings key={id} find={id} /> : page === 'einstellungen' ? <Settings email={email} /> : <Overview />}
    </Shell>)
}
