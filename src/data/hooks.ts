import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useMemo } from 'react'
import { todayIso } from '../core/format'
import { buildSeries } from '../core/performance'
import { buildPositions, totals } from '../core/valuation'
import { toast } from '../ui/basics'
import { explain, type Store } from './store'

export const StoreContext = createContext<Store>(null!)
export const useStore = () => useContext(StoreContext)

/** Alles, was die Seiten brauchen, aus einer gemeinsamen Datenbasis. */
export function useDepot() {
  const store = useStore()
  const today = todayIso()
  // Regelmäßig und bei Rückkehr in die App neu laden: Änderungen anderer Geräte erscheinen spätestens nach 30 s.
  const depot = useQuery({ queryKey: ['depot'], queryFn: () => store.load(), refetchInterval: 30_000, refetchOnWindowFocus: 'always' })
  const securities = useMemo(() => depot.data?.securities ?? [], [depot.data])
  const transactions = useMemo(() => depot.data?.transactions ?? [], [depot.data])
  const symbols = useMemo(() => securities.map(s => s.symbol).sort(), [securities])
  const quotes = useQuery({ queryKey: ['quotes', symbols], queryFn: () => store.quotes(symbols), enabled: symbols.length > 0, refetchInterval: 120_000, staleTime: 60_000, placeholderData: keepPreviousData })
  const from = useMemo(() => transactions.reduce((m, t) => (t.trade_date < m ? t.trade_date : m), today), [transactions, today])
  const currencies = useMemo(() => [...new Set([...Object.values(quotes.data?.quotes ?? {}).map(q => q.currency), ...securities.map(s => s.currency)])].filter(c => c !== 'EUR').sort(), [quotes.data, securities])
  const fx = useQuery({ queryKey: ['fx', currencies, from], queryFn: () => store.fx(currencies, from), enabled: currencies.length > 0, staleTime: 3_600_000, placeholderData: keepPreviousData })
  const positions = useMemo(() => buildPositions(securities, transactions, quotes.data?.quotes ?? {}, fx.data?.rates ?? {}, today), [securities, transactions, quotes.data, fx.data, today])
  return {
    depot, quotes, fx, securities, transactions, positions, today, from,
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

export function useHistory(d: Pick<DepotState, 'securities' | 'transactions' | 'from'>) {
  const store = useStore()
  const symbols = useMemo(() => { const used = new Set(d.transactions.map(t => t.security_id)); return d.securities.filter(s => used.has(s.id)).map(s => s.symbol).sort() }, [d.securities, d.transactions])
  // mindestens 45 Tage, damit auch ein junges Depot Mini-Kurven zeigt
  const early = todayIso(new Date(Date.now() - 45 * 86_400_000)), from = d.from < early ? d.from : early
  return useQuery({ queryKey: ['history', symbols, from], queryFn: () => store.history(symbols, from), enabled: symbols.length > 0, staleTime: 3_600_000, placeholderData: keepPreviousData })
}
export function useSeries(d: DepotState) {
  const history = useHistory(d)
  const series = useMemo(() => {
    if (!history.data) return null
    const live = Object.fromEntries(Object.values(d.quotes.data?.quotes ?? {}).map(q => [q.symbol, q]))
    return buildSeries(d.securities, d.transactions, history.data.history, d.fx.data?.rates ?? {}, d.today, live)
  }, [history.data, d.securities, d.transactions, d.quotes.data, d.fx.data, d.today])
  return { history, series }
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
