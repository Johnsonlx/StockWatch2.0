/** Nachrichten der Presse zu Aktien. Überschrift, Quelle, Zeit und Link kommen unverändert vom Anbieter. */
export interface NewsItem { title: string; source: string; at: string; url: string }
export interface StockNews extends NewsItem { symbols: string[] }

/** Dieselbe Meldung zu mehreren Aktien erscheint einmal. Neueste zuerst. */
export function mergeNews(by: Record<string, readonly NewsItem[]>): StockNews[] {
  const out = new Map<string, StockNews>()
  for (const [symbol, list] of Object.entries(by)) for (const n of list) {
    const old = out.get(n.url)
    if (!old) out.set(n.url, { ...n, symbols: [symbol] })
    else if (!old.symbols.includes(symbol)) old.symbols.push(symbol)
  }
  return [...out.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}
export const NEWS_MAX = 60
/** Bestand nach Wert, danach die Watchlist */
export function newsSymbols(list: readonly { symbol: string; value: number | null; held: boolean; watched: boolean }[]): string[] {
  const held = list.filter(p => p.held).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
  return [...new Set([...held, ...list.filter(p => !p.held && p.watched)].map(p => p.symbol))].slice(0, NEWS_MAX)
}
