import { useMemo, useState } from 'react'
import { day, num } from '../core/format'
import { unbookedSplits } from '../core/performance'
import type { History, Security } from '../core/types'
import { useExtras, useSave, type DepotState } from '../data/hooks'
import { TransactionForm } from './TransactionForm'

export interface MissingSplit { security: Security; date: string; ratio: number }
export const ratioText = (r: number) => (r >= 1 ? `1 zu ${num(r, 0, 4)}` : `${num(1 / r, 0, 4)} zu 1`)
const mark = (s: MissingSplit) => `${s.security.symbol}|${s.date}`

/** Splits laut Kursquelle, die im Bestand noch nicht berücksichtigt sind, je Aktie nach Datum. */
export function useMissingSplits(d: DepotState, history: Record<string, History> | undefined): Map<string, MissingSplit[]> {
  const found = useMemo(() => d.positions.flatMap(p => unbookedSplits(d.every.filter(t => t.security_id === p.security.id), history?.[p.security.symbol]).map(([date, ratio]): MissingSplit => ({ security: p.security, date, ratio }))), [d.positions, d.every, history])
  // Bestätigungen nur laden, wenn es überhaupt etwas zu melden gibt
  const ok = useExtras(found.length > 0).data?.prefs.splitsOk
  return useMemo(() => {
    const m = new Map<string, MissingSplit[]>()
    for (const s of found) if (!ok?.includes(mark(s))) m.set(s.security.id, [...(m.get(s.security.id) ?? []), s])
    return m
  }, [found, ok])
}
export function SplitNotice({ missing, single }: { missing: MissingSplit[]; single?: boolean }) {
  const extras = useExtras(missing.length > 0), [form, setForm] = useState<MissingSplit | null>(null)
  const accept = useSave<MissingSplit>((s, x) => s.savePrefs({ splitsOk: [...(extras.data?.prefs.splitsOk ?? []), mark(x)] }), 'Hinweis ausgeblendet')
  if (!missing.length && !form) return null
  return <>
    {missing.length > 0 && <div className="notice splits" role="alert"><p><b>{missing.length === 1 ? 'Ein Aktiensplit ist' : `${missing.length} Aktiensplits sind`} noch nicht berücksichtigt.</b> Bestand, Wert und Ergebnis stimmen erst danach. Ein angezeigter Verlust ist womöglich keiner.</p>
      <ul>{missing.map(x => <li key={mark(x)}><span>{!single && <><a href={`#/aktie/${x.security.id}`}>{x.security.name}</a>: </>}Aktiensplit {ratioText(x.ratio)} am {day(x.date)}</span><span className="split-actions"><button onClick={() => setForm(x)}>Split buchen</button>
        {extras.data && <button className="link" disabled={accept.isPending} onClick={() => accept.mutate(x)}>Ist schon eingerechnet</button>}</span></li>)}</ul>
      <p className="hint">„Ist schon eingerechnet“ passt nur, wenn du Stückzahl und Kurs schon nach dem Split eingetragen hast.</p></div>}
    {form && <TransactionForm preset={{ security: form.security, kind: 'split', date: form.date, ratio: String(form.ratio) }} onClose={() => setForm(null)} />}
  </>
}
