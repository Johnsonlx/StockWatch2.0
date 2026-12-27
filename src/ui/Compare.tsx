import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { BENCHMARKS, compare, failed, totalReturn } from '../core/benchmark'
import { day, num, pctSigned, tone } from '../core/format'
import type { SeriesResult } from '../core/performance'
import type { Prefs } from '../core/types'
import { useExtras, useSave, useStore, type DepotState } from '../data/hooks'
import { Dialog } from './basics'
import { LineChart } from './charts'
import { SecuritySearch } from './SecuritySearch'

type Choice = NonNullable<Prefs['benchmark']>
/** Depot gegen Vergleichswert, beide ab demselben Tag bei 0 %. */
export function Compare({ d, series, from }: { d: DepotState; series: SeriesResult; from: string | null }) {
  const store = useStore(), extras = useExtras(), [picked, setPicked] = useState<Choice | null>(null), [search, setSearch] = useState(false)
  const save = useSave<Choice>((s, b) => s.savePrefs({ benchmark: b }), b => `Vergleich mit ${b.name} gespeichert`)
  const b: Choice = picked ?? extras.data?.prefs.benchmark ?? BENCHMARKS[0]!
  const choose = (x: Choice) => { setPicked(x); if (extras.data) save.mutate({ symbol: x.symbol, name: x.name }) }
  const q = useQuery({
    queryKey: ['benchmark', b.symbol, d.from], staleTime: 300_000, retry: 1,
    queryFn: async () => {
      const [h, now] = await Promise.all([store.history([b.symbol], d.from), store.quotes([b.symbol])]), hist = h.history[b.symbol]
      if (!hist) throw new Error('Keine Kurse')
      const fx = hist.currency === 'EUR' ? {} : (await store.fx([hist.currency], d.from)).rates
      return { line: totalReturn(hist, fx, now.quotes[b.symbol]), divs: hist.dividends !== undefined }
    },
  })
  const r = useMemo(() => (q.data ? compare(series.points, q.data.line, from) : null), [q.data, series, from])
  const known = BENCHMARKS.find(x => x.symbol === b.symbol)
  return (
    <>
      <div className="compare-head"><label htmlFor="bench">Vergleich mit</label>
        <select id="bench" value={b.symbol} onChange={e => { if (e.target.value === '?') setSearch(true); else choose(BENCHMARKS.find(x => x.symbol === e.target.value) ?? b) }}>
          {BENCHMARKS.map(x => <option key={x.symbol} value={x.symbol}>{x.name}</option>)}{!known && <option value={b.symbol}>{b.name}</option>}<option value="?">Andere suchen …</option></select>
        <span className="hint">{known?.detail ?? `${b.symbol}, Ausschüttungen wieder angelegt`}</span></div>
      {!r ? <p className={`placeholder${q.error ? "" : " loading"}`}>{q.error ? <>Für {b.name} sind gerade keine Kurse verfügbar. <button className="link" onClick={() => q.refetch()}>Erneut laden</button></> : 'Vergleichswert wird geladen …'}</p>
        : failed(r) ? <p className="placeholder">{r.problem}</p> : <>
          <dl className="versus"><div><dt>Dein Depot</dt><dd className={tone(r.portfolio)}>{pctSigned(r.portfolio)}</dd></div><div><dt>{b.name}</dt><dd className={tone(r.benchmark)}>{pctSigned(r.benchmark)}</dd></div>
            <div><dt>{r.diff >= 0 ? 'Besser als der Vergleich' : 'Schlechter als der Vergleich'}</dt><dd className={tone(r.diff)}>{r.diff > 0 ? '+' : ''}{num(r.diff)} Prozentpunkte</dd></div></dl>
          <LineChart second points={r.points} format={v => pctSigned(v)} formatDiff={v => `${num(v)} Prozentpunkte`} label={`Vergleich seit ${day(r.from)}: Depot ${pctSigned(r.portfolio)}, ${b.name} ${pctSigned(r.benchmark)}`} valueName="Dein Depot" baseName={b.name} />
          <p className="hint">Zeitgewichtete Rendite in Euro, beide ab Schlusskurs {day(r.from)}. Käufe, Verkäufe und Einzahlungen verzerren den Vergleich nicht, Dividenden zählen auf beiden Seiten.
            {r.shortened && ' Der Zeitraum ist kürzer als gewählt, weil deine erste Buchung später liegt.'}
            {r.idle > 0 && ` An ${r.idle} Handelstagen war nichts investiert; für das Depot zählen sie mit 0 %.`}
            {series.missing.length > 0 && ` Tage ohne Kurs für ${series.missing.join(', ')} fehlen im Vergleich.`}
            {!q.data!.divs && ' Der Kursdienst ist noch nicht aktualisiert. Ausschüttungen des Vergleichswerts fehlen deshalb.'}
            {extras.data === null && ' Die Auswahl gilt nur bis zum Neuladen, weil die Datenbank noch nicht erweitert ist.'}</p></>}
      {search && <Dialog title="Vergleichswert suchen" onClose={() => setSearch(false)}><div className="dialog-body tall"><SecuritySearch autoFocus onPick={s => { choose({ symbol: s.symbol, name: s.name }); setSearch(false) }} /></div></Dialog>}
    </>)
}
