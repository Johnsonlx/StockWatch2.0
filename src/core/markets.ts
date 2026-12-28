/** Märkte im Fußbereich. Nur Anzeige: Indizes, Wechselkurse und Rohstoffe lassen sich hier nicht als Wertpapier buchen. */
export const MARKETS: { title: string; items: [symbol: string, label: string][] }[] = [
  { title: 'Indizes', items: [['^GDAXI', 'DAX'], ['^MDAXI', 'MDAX'], ['^TECDAX', 'TecDAX'], ['^DJI', 'Dow Jones'], ['^NDX', 'NASDAQ 100'], ['^N225', 'Nikkei 225']] },
  { title: 'Währungen und Rohstoffe', items: [['EURUSD=X', 'Euro in Dollar'], ['EURCHF=X', 'Euro in Franken'], ['BTC-EUR', 'Bitcoin'], ['GC=F', 'Gold'], ['CL=F', 'Öl (WTI)']] },
]
export const marketName = (symbol: string): string | undefined => MARKETS.flatMap(g => g.items).find(i => i[0] === symbol)?.[1]
/** Index, Wechselkurs oder Terminkontrakt: ansehen ja, buchen und beobachten nein */
export const viewOnly = (symbol: string): boolean => /^\^|=[FX]$/.test(symbol)
/** Indizes stehen in Punkten, auch wenn die Kursquelle eine Währung mitliefert. */
export const unitOf = (symbol: string, currency: string): string => (symbol.startsWith('^') ? 'Punkte' : currency)
