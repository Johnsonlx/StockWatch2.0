import { useMemo, useState } from 'react'
import { amount, qty, todayIso } from '../core/format'
import { analyseLegacy, checkLegacy, finishLegacy, readLegacy, type LegacyChoice, type LegacyDump } from '../core/legacy'
import type { ImportPayload } from '../core/transfer'
import { useSave, useStore } from '../data/hooks'
import { explain } from '../data/store'
import { Dialog, download, toast } from '../ui/basics'

/** Schrittweise Übernahme: Quelle wählen, Bestände prüfen, dann erst schreiben. */
export function LegacyImport() {
  const store = useStore(), [dump, setDump] = useState<LegacyDump | null>(null), [busy, setBusy] = useState(false)
  const inBrowser = (() => { try { return !!localStorage.getItem('sw_p') || !!localStorage.getItem('sw_trades') } catch { return false } })()
  const open = (raw: unknown) => { try { setDump(readLegacy(raw)) } catch (e) { toast((e as Error).message, 'error') } }
  const file = async (f: File | undefined) => { if (!f) return; try { open(JSON.parse(await f.text())) } catch { toast('Die Datei ist beschädigt oder kein JSON.', 'error') } }
  const local = () => { const raw = { sw_p: localStorage.getItem('sw_p') ?? '[]', sw_trades: localStorage.getItem('sw_trades') ?? '[]', sw_wl: localStorage.getItem('sw_wl') ?? '[]' }; download(`stockwatch-altdaten-${todayIso()}.json`, JSON.stringify(raw), 'application/json'); open(raw) }
  const cloud = async () => { setBusy(true); try { const c = await store.loadLegacyCloud(); if (c) setDump(c); else toast('In diesem Supabase-Projekt liegen keine Altdaten für dein Konto.', 'error') } catch (e) { toast(explain(e), 'error') } finally { setBusy(false) } }
  return (
    <section><h2>Altdaten übernehmen</h2><p>Übernimmt Käufe, Verkäufe, Zielkurse und Watchlist aus StockWatch 1 bis 3. Die alten Daten bleiben unverändert. Vor dem Speichern siehst du einen Abgleich je Aktie.</p>
      <p className="actions"><label className="button">Datei auswählen<input type="file" accept=".json,application/json" onChange={e => { void file(e.target.files?.[0]); e.target.value = '' }} /></label>{!store.demo && <button disabled={busy} onClick={cloud}>Aus der alten Cloud laden</button>}{inBrowser && <button onClick={local}>Aus diesem Browser laden</button>}</p>
      {dump && <Review dump={dump} onClose={() => setDump(null)} />}</section>)
}
function Review({ dump, onClose }: { dump: LegacyDump; onClose: () => void }) {
  const store = useStore(), list = useMemo(() => analyseLegacy(dump), [dump])
  const [fallback, setFallback] = useState('')
  const checks = useMemo(() => new Map(list.map(s => [s.symbol, checkLegacy(s, fallback || '1970-01-01')])), [list, fallback])
  const [choice, setChoice] = useState<Record<string, LegacyChoice>>(() => Object.fromEntries(list.map(s => [s.symbol, { include: !checkLegacy(s, '1970-01-01').error, currency: s.currency }])))
  const undated = list.filter(s => choice[s.symbol]?.include).reduce((n, s) => n + s.undated, 0)
  const save = useSave<ImportPayload>(async (s, p) => { const r = await s.importData(p); toast(`${r.transactions} Buchungen übernommen, ${r.skipped} waren schon vorhanden`); return r })
  const [working, setWorking] = useState(false)
  const chosen = list.filter(s => choice[s.symbol]?.include), ready = chosen.length > 0 && chosen.every(s => /^[A-Z]{3}$/.test(choice[s.symbol]!.currency)) && (!undated || !!fallback)
  async function run() {
    setWorking(true)
    try {
      const currencies = [...new Set(chosen.filter(s => s.raw.length).map(s => choice[s.symbol]!.currency))].filter(c => c !== 'EUR')
      const dates = chosen.flatMap(s => s.raw.map(t => t.trade_date ?? fallback)).sort()
      const fx = currencies.length ? await store.fx(currencies, dates[0]!) : { rates: {}, errors: {} }
      await save.mutateAsync(finishLegacy(list, choice, fx.rates, fallback))
      onClose()
    } catch (e) { if (!save.isError) toast(explain(e).replace(/^Fehler: /, ''), 'error') } finally { setWorking(false) }
  }
  return (
    <Dialog title="Altdaten prüfen" onClose={onClose}><div className="dialog-body">
      {!dump.tradesIncluded && <p className="notice">Diese Quelle enthält nur das aktuelle Portfolio. Ergebnisse vollständig verkaufter Aktien fehlen darin. Dafür die Komplettsicherung aus <b>altdaten-sichern.html</b> verwenden.</p>}
      <p>Bitte die Stückzahlen mit deinem Broker vergleichen. Ein Fehler der alten Version konnte Bestände beim Löschen von Verkäufen erhöhen.</p>
      {undated > 0 && <div className="field"><label htmlFor="fb">Datum für {undated} Buchungen ohne Datum</label><input id="fb" type="date" max={todayIso()} value={fallback} onChange={e => setFallback(e.target.value)} /></div>}
      {list.length === 0 && <p>In dieser Quelle sind keine Aktien enthalten.</p>}
      <ul className="review">{list.map(s => { const c = checks.get(s.symbol)!, ch = choice[s.symbol]!; return <li key={s.symbol}>
        <label className="check"><input type="checkbox" checked={ch.include} disabled={!!c.error} onChange={e => setChoice({ ...choice, [s.symbol]: { ...ch, include: e.target.checked } })} /><span><b>{s.symbol}</b> {s.name !== s.symbol && s.name}</span></label>
        {s.raw.length > 0 ? <p>Bestand <b>{qty(c.quantity)} Stück</b>, {s.raw.length} Buchungen{s.reconstructed > 0 && `, davon ${s.reconstructed} ${s.reconstructed === 1 ? 'Kauf' : 'Käufe'} rekonstruiert`}</p> : <p>Nur Watchlist</p>}
        {s.raw.length > 0 && <div className="field inline"><label htmlFor={'c' + s.symbol}>Preise wurden eingegeben in</label><input id={'c' + s.symbol} size={4} maxLength={3} value={ch.currency} onChange={e => setChoice({ ...choice, [s.symbol]: { ...ch, currency: e.target.value.toUpperCase() } })} /></div>}
        {ch.currency !== 'EUR' && s.raw.length > 0 && !s.symbol.includes('.') && <p className="hint">Die alte Version hat hier immer USD angenommen. Hast du über einen deutschen Broker in Euro gekauft, trage EUR ein.</p>}
        {c.error && <p className="hint error">Nicht übernehmbar: {c.error}</p>}
        {!c.error && !c.quantityMatches && <p className="hint error">Die alte Anzeige nannte {qty(s.oldQuantity)} Stück.</p>}
        {!c.error && !c.realizedMatches && <p className="hint">Realisiert nach FIFO {amount(c.realized, s.currency)} statt bisher {amount(s.oldRealized, s.minor ? 'Pence' : s.currency)}.</p>}
        {s.problems.map(x => <p key={x} className="hint error">{x}</p>)}</li> })}</ul></div>
      <footer className="dialog-foot"><button onClick={onClose}>Abbrechen</button><button className="primary" disabled={!ready || working} onClick={run}>{working ? 'Wird übernommen …' : `${chosen.length} ${chosen.length === 1 ? 'Aktie' : 'Aktien'} übernehmen`}</button></footer></Dialog>)
}
