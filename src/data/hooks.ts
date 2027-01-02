import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useMemo } from 'react'
import { cashSummary, type Book } from '../core/cash'
import { todayIso } from '../core/format'
import { inDepot } from '../core/ledger'
import { buildSeries } from '../core/performance'
import { buildPositions, totals } from '../core/valuation'
import { toast } from '../ui/basics'
import type { Profile, Security } from '../core/types'
import { knownNames } from './errors'
import { explain, type Store } from './store'

export const StoreContext = createContext<Store>(null!)
export const useStore = () => useContext(StoreContext)

const NONE: never[] = []
/**
 * Alles, was die Seiten brauchen, aus einer gemeinsamen Datenbasis. Mit `view` nur ein Depot (siehe useDepotView):
 * Dann zeigen Positionen, Buchungen und Summen dieses Depot, `every` enthält weiter alle Buchungen.
 */
export function useDepot(view: string | null = null) {
  const store = useStore()
  const today = todayIso()
  // Regelmäßig und bei Rückkehr in die App neu laden: Änderungen anderer Geräte erscheinen spätestens nach 30 s.
  const depot = useQuery({ queryKey: ['depot'], queryFn: () => store.load(), refetchInterval: 30_000, refetchOnWindowFocus: 'always' })
  const securities = useMemo(() => depot.data?.securities ?? [], [depot.data])
  const every = useMemo(() => depot.data?.transactions ?? [], [depot.data])
  // Damit das Fehlerprotokoll diese Namen vor dem Senden entfernen kann
  useEffect(() => { if (depot.data) knownNames([...depot.data.securities.flatMap(s => [s.name, s.symbol]), ...depot.data.depots.map(d => d.name)]) }, [depot.data])
  const depots = depot.data?.depots ?? NONE, cash = depot.data?.cash ?? NONE
  const depotId = depots.some(d => d.id === view) ? view : null
  const transactions = useMemo(() => (depotId === null ? every : every.filter(t => inDepot(t, depotId))), [every, depotId])
  const book = useMemo((): Book => ({ depots, cash, depot: depotId }), [depots, cash, depotId])
  const symbols = useMemo(() => securities.map(s => s.symbol).sort(), [securities])
  const quotes = useQuery({ queryKey: ['quotes', symbols], queryFn: () => store.quotes(symbols), enabled: symbols.length > 0, refetchInterval: 120_000, staleTime: 60_000, placeholderData: keepPreviousData })
  const from = useMemo(() => [...every.map(t => t.trade_date), ...cash.map(c => c.entry_date)].reduce((m, d) => (d < m ? d : m), today), [every, cash, today])
  const currencies = useMemo(() => [...new Set([...Object.values(quotes.data?.quotes ?? {}).map(q => q.currency), ...securities.map(s => s.currency)])].filter(c => c !== 'EUR').sort(), [quotes.data, securities])
  const fx = useQuery({ queryKey: ['fx', currencies, from], queryFn: () => store.fx(currencies, from), enabled: currencies.length > 0, staleTime: 3_600_000, placeholderData: keepPreviousData })
  const positions = useMemo(() => buildPositions(securities, every, quotes.data?.quotes ?? {}, fx.data?.rates ?? {}, today, depotId), [securities, every, quotes.data, fx.data, today, depotId])
  return {
    depot, quotes, fx, securities, transactions, every, positions, today, from, depots, depotId, book,
    extended: depot.data?.extended ?? false, classified: depot.data?.classified ?? false, taxed: depot.data?.taxed ?? false, plans: depot.data?.plans ?? NONE, runs: depot.data?.runs ?? NONE,
    /** ohne archivierte, für neue Buchungen */
    active: useMemo(() => depots.filter(d => !d.archived), [depots]),
    main: depots.find(d => d.is_main)?.id ?? '',
    cash: useMemo(() => cashSummary(every, book), [every, book]),
    totals: useMemo(() => totals(positions), [positions]),
    /** Kurse werden noch geholt: fehlende Werte sind dann kein Fehler */
    pricing: symbols.length > 0 && (quotes.isPending || (currencies.length > 0 && fx.isPending)),
    marketError: quotes.error ?? fx.error,
  }
}
/** Einstellungen, Freibeträge, Alarme. `data === null`: Datenbank noch nicht erweitert. */
export function useExtras(enabled = true) {
  const store = useStore()
  return useQuery({ queryKey: ['extras'], queryFn: () => store.extras(), enabled, refetchInterval: 60_000, staleTime: 20_000 })
}
export type DepotState = ReturnType<typeof useDepot>

export function useHistory(d: Pick<DepotState, 'securities' | 'every' | 'from'>) {
  const store = useStore()
  const symbols = useMemo(() => { const used = new Set(d.every.map(t => t.security_id)); return d.securities.filter(s => used.has(s.id)).map(s => s.symbol).sort() }, [d.securities, d.every])
  // mindestens 400 Tage: Mini-Kurven und die Ausschüttungen des letzten Jahres, auch bei jungem Depot
  const early = todayIso(new Date(Date.now() - 400 * 86_400_000)), from = d.from < early ? d.from : early
  return useQuery({ queryKey: ['history', symbols, from], queryFn: () => store.history(symbols, from), enabled: symbols.length > 0, staleTime: 3_600_000, placeholderData: keepPreviousData })
}
export function useSeries(d: DepotState) {
  const history = useHistory(d)
  const series = useMemo(() => {
    if (!history.data) return null
    const live = Object.fromEntries(Object.values(d.quotes.data?.quotes ?? {}).map(q => [q.symbol, q]))
    return buildSeries(d.securities, d.every, history.data.history, d.fx.data?.rates ?? {}, d.today, live, d.book)
  }, [history.data, d.securities, d.every, d.book, d.quotes.data, d.fx.data, d.today])
  return { history, series }
}

/** Schlusskurse seit Anfang des Vorjahres, für Tief und Hoch der letzten zwölf Monate. Der feste Stichtag hält den Zwischenspeicher klein. */
export function useYear(list: string[], today: string) {
  const store = useStore(), symbols = useMemo(() => [...list].sort(), [list]), from = `${Number(today.slice(0, 4)) - 1}-01-01`
  return useQuery({ queryKey: ['year', symbols, from], queryFn: () => store.history(symbols, from), enabled: symbols.length > 0, staleTime: 3_600_000, placeholderData: keepPreviousData })
}

/** Einordnung der Aktien. `ready` ist false, solange der Kursdienst keine Vorschläge liefern kann. */
export function useClasses(securities: Security[]) {
  const store = useStore()
  const symbols = useMemo(() => securities.map(s => s.symbol).sort(), [securities])
  const q = useQuery({ queryKey: ['profiles', symbols], queryFn: () => store.profiles(symbols), enabled: symbols.length > 0, staleTime: 86_400_000, placeholderData: keepPreviousData })
  return { profiles: q.data ?? EMPTY, loading: q.isPending && symbols.length > 0, ready: !!q.data, failed: !!q.error }
}
const EMPTY: Record<string, Profile> = {}

export function useEarnings(symbols: string[]) {
  const store = useStore(), list = [...symbols].sort()
  return useQuery({ queryKey: ['earnings', list], queryFn: () => store.earnings(list), enabled: list.length > 0, staleTime: 3_600_000, placeholderData: keepPreviousData })
}

/** Speichern -> Erfolgsmeldung -> Daten neu laden; Fehler werden verständlich angezeigt. */
export function useSave<A>(run: (store: Store, a: A) => Promise<unknown>, done?: string | ((a: A) => string)) {
  const store = useStore(), qc = useQueryClient()
  return useMutation({
    mutationFn: (a: A) => run(store, a),
    onSuccess: async (_r, a) => { await Promise.all([qc.invalidateQueries({ queryKey: ['depot'] }), qc.invalidateQueries({ queryKey: ['extras'] }), qc.invalidateQueries({ queryKey: ['log'] })]); if (done) toast(typeof done === 'string' ? done : done(a)) },
    onError: e => { toast(explain(e), 'error'); void qc.invalidateQueries({ queryKey: ['depot'] }) },
  })
}
/** Eigene Rechte und Mitteilung des Betreibers. Ohne Antwort gilt: normaler Nutzer. Durchgesetzt werden Rechte in der Datenbank. */
export function useAccess() {
  const store = useStore()
  return useQuery({ queryKey: ['access'], queryFn: () => store.access(), refetchInterval: 5 * 60_000, staleTime: 60_000, retry: 0 })
}
