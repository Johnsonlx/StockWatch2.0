import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { toCsv } from '../core/csv'
import { check, decode, detect, FIELDS, fingerprint, KNOWN, oversold, readRows, readTable, type Checked, type FieldKey, type Mapping, type Options, type Row, type State, type Table } from '../core/csvImport'
import { amount, day, eur, money, parseNumber, qty, toInput } from '../core/format'
import { dec, eurValue } from '../core/ledger'
import type { ImportPayload, ImportResult } from '../core/transfer'
import type { Kind, SecurityDraft, Transaction } from '../core/types'
import { useDepot, useExtras, useSave, useStore } from '../data/hooks'
import { Confirm, Dialog, download, Loading, toast } from '../ui/basics'
import { useDepotView } from '../ui/depotView'
import { SecuritySearch } from '../ui/SecuritySearch'
import { Field, KINDS } from '../ui/TransactionForm'

const STATES: Record<State, string> = { ready: 'Bereit', problem: 'Bitte prüfen', duplicate: 'Vermutlich doppelt', imported: 'Schon importiert', ignored: 'Nicht übernommen' }
const KEY = 'stockwatch.csv.'
interface Loaded { file: string; table: Table; profile: string | null; mapping: Mapping; options: Options; hints: string[] }

export function Import() {
  const d = useDepot(), [data, setData] = useState<Loaded | null>(null)
  const open = async (f: File | undefined) => {
    if (!f) return
    try {
      if (f.size > 15_000_000) throw new Error('Die Datei ist größer als 15 MB.')
      const table = readTable(decode(await f.arrayBuffer())), found = detect(table)
      let saved: Pick<Loaded, 'mapping' | 'options'> | null = null
      try { saved = JSON.parse(localStorage.getItem(KEY + fingerprint(table.headers.join('|'))) ?? 'null') } catch { /* Merkhilfe, kein Muss */ }
      setData({ file: f.name, table, ...found, ...(saved && !found.profile ? { ...saved, profile: 'deine letzte Zuordnung', hints: [] } : {}) })
    } catch (e) { toast((e as Error).message, 'error') }
  }
  if (!d.depot.data) return <Loading d={d} />
  return (
    <>
      <a className="back" href="#/buchungen">Zurück zu den Buchungen</a>
      <h1>CSV-Import</h1>
      {!data ? <section><p>Übernimm Käufe, Verkäufe und Dividenden aus der Exportdatei deiner Bank oder deines Brokers. Vor dem Speichern siehst du jede Zeile und entscheidest, was übernommen wird. Vorhandene Buchungen werden nie verändert.</p>
        <p className="actions"><label className="button primary">CSV-Datei auswählen<input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" onChange={e => { void open(e.target.files?.[0]); e.target.value = '' }} /></label></p>
        <p className="hint">Automatisch erkannt werden die Exporte von Trade Republic, Scalable Capital, DEGIRO, Trading 212, Portfolio Performance und StockWatch. Bei allen anderen ordnest du die Spalten einmal selbst zu. Die Datei wird nur in deinem Browser gelesen.</p></section>
        : <Work key={data.file + data.table.rows.length} loaded={data} onReset={() => setData(null)} />}
    </>)
}

interface Group { key: string; name: string; isin: string; symbol: string; currency: string; count: number; /** Käufe und Verkäufe der Datei gleichen sich aus */ closed: boolean }
type Suggestion = { hit: SecurityDraft | null; sure: boolean }

function Work({ loaded, onReset }: { loaded: Loaded; onReset: () => void }) {
  const d = useDepot(), store = useStore(), extras = useExtras()
  const [mapping, setMapping] = useState(loaded.mapping), [options, setOptions] = useState(loaded.options)
  const [edits, setEdits] = useState<Record<number, Partial<Row>>>({}), [picks, setPicks] = useState<Record<string, SecurityDraft | null>>({}), [maybe, setMaybe] = useState<Record<string, SecurityDraft>>({})
  const [chosen, setChosen] = useState<Record<number, boolean>>({}), [filter, setFilter] = useState<State | 'all'>('all'), [shown, setShown] = useState(100)
  const [editing, setEditing] = useState<Row | null>(null), [assign, setAssign] = useState<Group | null>(null), [sure, setSure] = useState(false), [result, setResult] = useState<{ r: ImportResult; left: Checked[] } | null>(null)

  const chosenDepot = useDepotView().depotId, [depot, setDepot] = useState(() => (d.active.some(x => x.id === chosenDepot) ? chosenDepot! : d.main))

  const raw = useMemo(() => readRows(loaded.table, mapping, options), [loaded, mapping, options])
  const rows = useMemo(() => raw.map(r => (edits[r.line] ? { ...r, problems: [], hints: ['Von dir korrigiert.'], ...edits[r.line] } : r)), [raw, edits])
  const groups = useMemo(() => {
    const m = new Map<string, Group>()
    for (const r of rows) if (!r.ignored && r.security) { const g = m.get(r.security); if (g) g.count++; else m.set(r.security, { key: r.security, name: r.name || r.symbol || r.isin, isin: r.isin, symbol: r.symbol, currency: r.currency, count: 1, closed: false }) }
    for (const g of m.values()) { const own = rows.filter(r => r.security === g.key && !r.ignored); g.closed = own.some(r => r.kind === 'sell') && !own.some(r => r.kind === 'split') && own.reduce((s, r) => (r.kind === 'buy' ? s.add(r.quantity || 0) : r.kind === 'sell' ? s.sub(r.quantity || 0) : s), dec(0)).isZero() }
    return [...m.values()]
  }, [rows])

  // Bekannte Papiere sofort zuordnen, den Rest über die Kursquelle suchen.
  const names = groups.map(g => g.key).join('|'), ready = !extras.isPending
  const lookup = useQuery({
    queryKey: ['csv-assign', names, ready], enabled: ready && groups.length > 0, staleTime: Infinity, retry: 0,
    queryFn: async () => {
      const out: Record<string, Suggestion> = {}, remembered = extras.data?.prefs.assigned ?? {}
      const queue = [...groups]
      const one = async (g: Group) => {
        const own = d.securities.find(s => s.symbol === (remembered[g.key]?.symbol ?? g.symbol))
        if (own) { out[g.key] = { hit: { symbol: own.symbol, name: own.name, currency: own.currency, exchange: own.exchange }, sure: true }; return }
        if (remembered[g.key]) { out[g.key] = { hit: remembered[g.key]!, sure: true }; return }
        const known = KNOWN[g.isin], find = (q: string) => store.search(q).catch(() => [])
        let hits = await find(known ?? (g.isin || g.symbol || g.name)), byName = !g.isin && !g.symbol
        // ISIN unbekannt, etwa nach Umbenennung: über den Namen suchen, aber nur als Vorschlag zum Bestätigen
        for (const q of [g.name, g.name.replace(/\s+[A-Z]$/, ''), g.name.split(/\s+/).slice(0, 2).join(' ')].filter((x, i, l) => x.length > 2 && l.indexOf(x) === i)) if (!hits.length && q !== g.key) { hits = await find(q); byName = true }
        const hit = hits.find(h => d.securities.some(s => s.symbol === h.symbol)) ?? (g.symbol && !g.isin ? hits.find(h => h.symbol === g.symbol) : undefined) ?? (g.currency === 'EUR' ? hits.find(h => h.symbol.endsWith('.DE')) : undefined) ?? hits[0]
        const quote = hit && (await store.quotes([hit.symbol]).then(x => x.quotes[hit.symbol], () => undefined))
        out[g.key] = { hit: hit && quote ? { symbol: hit.symbol, name: hit.name, exchange: hit.exchange, currency: quote.currency } : null, sure: !byName && (!!g.isin || hit?.symbol === g.symbol) }
      }
      await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await one(queue.shift()!) }))
      return out
    },
  })
  useEffect(() => {
    if (!lookup.data) return
    const found = Object.entries(lookup.data).filter(([, s]) => s.hit)
    setPicks(p => ({ ...Object.fromEntries(found.filter(([, s]) => s.sure).map(([k, s]) => [k, s.hit])), ...p }))
    setMaybe(Object.fromEntries(found.filter(([, s]) => !s.sure).map(([k, s]) => [k, s.hit!])))
  }, [lookup.data])

  const currencies = [...new Set(rows.filter(r => !r.ignored && r.kind !== 'split').map(r => r.currency))].filter(c => c !== 'EUR' && /^[A-Z]{3}$/.test(c)).sort(), first = rows.filter(r => r.date).map(r => r.date).sort()[0] ?? d.today
  const fx = useQuery({ queryKey: ['csv-fx', currencies.join(), first], queryFn: () => store.fx(currencies, first), enabled: currencies.length > 0, staleTime: 3_600_000 })
  const existing = useMemo(() => { const ids = new Map(d.securities.map(s => [s.symbol, s.id])); return { transactions: d.transactions, idOf: (s: string) => ids.get(s) } }, [d.securities, d.transactions])
  const checked = useMemo(() => check(rows, picks, existing, fx.data?.rates ?? {}, loaded.file, d.today, options.fees, d.extended ? depot : undefined), [rows, picks, existing, fx.data, loaded.file, d.today, options.fees, d.extended, depot])
  const isOn = (c: Checked) => !!c.tx && (chosen[c.row.line] ?? c.state === 'ready')
  const selected = checked.filter(isOn)
  const over = useMemo(() => oversold(checked.filter(c => c.tx && (chosen[c.row.line] ?? c.state === 'ready')).map(c => c.tx!), existing), [checked, chosen, existing])
  const count = (s: State) => checked.filter(c => c.state === s).length
  const loading = lookup.isFetching || fx.isFetching

  const save = useSave<ImportPayload>(async (s, p) => {
    const left = checked.filter(c => !isOn(c)), r = await s.importData(p)
    setResult({ r, left })
    try { localStorage.setItem(KEY + fingerprint(loaded.table.headers.join('|')), JSON.stringify({ mapping, options })) } catch { /* Merkhilfe */ }
    // Zuordnungen merken, damit der nächste Import sie kennt. Misslingt das, ist der Import trotzdem vollständig.
    if (extras.data) await s.savePrefs({ assigned: { ...extras.data.prefs.assigned, ...Object.fromEntries(groups.filter(g => picks[g.key]).map(g => [g.key, picks[g.key]!])) } }).catch(() => {})
  })
  const run = () => {
    const txs = selected.map(c => c.tx!)
    // Exporte beginnen oft mit der neuesten Buchung; bei gleichem Tag zählt die ältere zuerst.
    if (txs.length > 1 && txs[0]!.trade_date > txs.at(-1)!.trade_date) txs.reverse()
    const used = new Map(groups.map(g => picks[g.key]).filter(p => p && txs.some(t => t.symbol === p.symbol)).map(p => [p!.symbol, p!]))
    save.mutate({ securities: [...used.values()], transactions: txs }, { onSettled: () => setSure(false) })
  }
  const rejectedCsv = (left: Checked[]) => download('stockwatch-import-nicht-uebernommen.csv', toCsv([['Zeile', 'Grund', ...loaded.table.headers], ...left.map(c => [c.row.line, `${STATES[c.state]}: ${c.messages.join(' ')}`, ...(loaded.table.rows.find(r => r.line === c.row.line)?.cells ?? [])])]), 'text/csv;charset=utf-8')

  if (result) {
    const by = (s: State[]) => result.left.filter(c => s.includes(c.state)).length
    return <section className="result"><h2>Import abgeschlossen</h2><p className="big">{result.r.transactions}</p><p>{result.r.transactions === 1 ? 'Buchung' : 'Buchungen'} aus {loaded.file} übernommen{result.r.securities > 0 && `, dabei ${result.r.securities} ${result.r.securities === 1 ? 'Aktie' : 'Aktien'} neu angelegt`}.</p>
      <ul className="bullets">{result.r.skipped > 0 && <li>{result.r.skipped} waren schon vorhanden</li>}<li>{by(['imported', 'duplicate'])} als vorhanden oder doppelt ausgelassen</li><li>{by(['problem'])} mit Fehlern abgelehnt</li><li>{by(['ready'])} von dir abgewählt</li><li>{by(['ignored'])} keine Wertpapierbuchung</li></ul>
      <p className="actions"><a className="button primary" href={`#/buchungen/${encodeURIComponent(`Import ${loaded.file.slice(0, 120)}`)}`}>Importierte Buchungen ansehen</a>{result.left.length > 0 && <button onClick={() => rejectedCsv(result.left)}>Ausgelassene Zeilen als CSV</button>}<button onClick={onReset}>Weitere Datei</button></p>
      <p className="hint">Jede übernommene Buchung trägt den Dateinamen und die Zeilennummer in der Notiz.</p></section>
  }
  const column = (f: FieldKey) => <Field key={f} label={FIELDS[f]}>{p => <select {...p} value={mapping[f] ?? ''} onChange={e => { const v = e.target.value; setMapping(m => { const n = { ...m }; if (v === '') delete n[f]; else n[f] = Number(v); return n }); setEdits({}) }}><option value="">nicht vorhanden</option>{loaded.table.headers.map((h, i) => <option key={i} value={i}>{h || `Spalte ${i + 1}`}{loaded.table.rows[0]?.cells[i] ? `, z. B. ${loaded.table.rows[0].cells[i]!.slice(0, 24)}` : ''}</option>)}</select>}</Field>
  const opt = <K extends keyof Options>(k: K, label: string, list: [Options[K], string][]) => <Field label={label}>{p => <select {...p} value={options[k]} onChange={e => { setOptions({ ...options, [k]: e.target.value }); setEdits({}) }}>{list.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</Field>
  const view = checked.filter(c => filter === 'all' || c.state === filter), open = groups.filter(g => !picks[g.key])
  return (
    <>
      <p><b>{loaded.file}</b>, {loaded.table.rows.length} Zeilen{loaded.profile && <>, erkannt: <b>{loaded.profile}</b></>}. <button className="link" onClick={onReset}>Andere Datei</button></p>
      {d.active.length > 1 && <Field label="In welches Depot?" hint="gilt für die ganze Datei">{p => <select {...p} value={depot} onChange={e => setDepot(e.target.value)}>{d.active.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</Field>}
      {loaded.hints.map(h => <p key={h} className="notice">{h}</p>)}
      <section><details open={!loaded.profile || loaded.hints.length > 0}><summary><b>1. Spalten zuordnen</b></summary>
        <div className="cols map">{(Object.keys(FIELDS) as FieldKey[]).map(column)}</div>
        <div className="cols map">{opt('numbers', 'Zahlenformat', [['de', '1.234,56'], ['en', '1,234.56']])}{opt('dates', 'Reihenfolge im Datum', [['dmy', 'Tag, Monat, Jahr'], ['mdy', 'Monat, Tag, Jahr']])}{opt('dividends', 'Betrag bei Dividenden ist', [['gross', 'brutto'], ['net', 'netto, nach Steuern']])}{opt('fees', 'Gebühren und Steuern stehen in', [['row', 'der Währung der Zeile'], ['eur', 'Euro']])}
          <Field label="Währung, falls keine Spalte">{p => <input {...p} maxLength={3} value={options.currency} onChange={e => setOptions({ ...options, currency: e.target.value.toUpperCase() })} />}</Field></div></details></section>
      <section aria-labelledby="papiere"><h2 id="papiere">2. Aktien prüfen</h2><p className="hint">Der Broker nennt meist nur die ISIN. Prüfe bitte, ob Name und Börse stimmen.{lookup.isFetching && ' Suche läuft …'}</p>
        <ul className="entries">{groups.map(g => { const p = picks[g.key], m = maybe[g.key]; return <li key={g.key}><div><b>{g.name}</b> <span className="quiet">{(g.isin || g.symbol) && `${g.isin || g.symbol}, `}{g.count} {g.count === 1 ? 'Zeile' : 'Zeilen'}</span>
          <p>{p ? <>→ {p.name} <span className="quiet">({p.symbol}{p.exchange && `, ${p.exchange}`})</span></> : m ? <>Vorschlag: {m.name} <span className="quiet">({m.symbol}, {m.exchange})</span></> : lookup.isFetching ? <span className="quiet">wird gesucht …</span> : <span className="error">Nicht gefunden. Bitte zuordnen.</span>}</p>
          {!p && m && <p className="hint">Über den Namen gefunden, die Kursquelle kennt die ISIN nicht. Bitte prüfen, ob es dieselbe Aktie und Gattung ist, etwa A oder C.</p>}
          {p && p.symbol === g.isin && <p className="hint">Ohne Kurs. Gewinn und Dividenden zählen, im Verlauf fehlen aber die Tage, an denen du das Papier hattest.</p>}
          {!p && !lookup.isFetching && g.closed && g.isin && <p className="hint">Verkauft und bei der Kursquelle nicht mehr zu finden? Du kannst die Buchungen ohne Kurs übernehmen.</p>}
          {p && p.currency !== g.currency && <p className="hint">Diese Börse handelt in {p.currency}, die Datei nennt {g.currency}. Der Wert stimmt trotzdem, für Euro-Kurse eine deutsche Börse wählen (Symbol mit .DE).</p>}</div>
          <div className="row-actions">{!p && m && <button className="link" onClick={() => setPicks({ ...picks, [g.key]: m })}>Vorschlag übernehmen</button>}{!p && !lookup.isFetching && g.closed && g.isin && <button className="link" onClick={() => setPicks({ ...picks, [g.key]: { symbol: g.isin, name: g.name, currency: g.currency, exchange: '' } })}>Ohne Kurs übernehmen</button>}<button className="link" onClick={() => setAssign(g)}>{p ? 'Ändern' : 'Aktie zuordnen'}</button></div></li> })}</ul></section>
      <section aria-labelledby="zeilen"><div className="bar-head"><h2 id="zeilen">3. Buchungen prüfen</h2><select aria-label="Zeilen anzeigen" value={filter} onChange={e => { setFilter(e.target.value as State | 'all'); setShown(100) }}><option value="all">Alle Zeilen ({checked.length})</option>{(Object.keys(STATES) as State[]).filter(count).map(s => <option key={s} value={s}>{STATES[s]} ({count(s)})</option>)}</select></div>
        <ul className="entries rows">{view.slice(0, shown).map(c => { const r = c.row, t = c.tx; return <li key={r.line} className={c.state}>
          <div><label className="check"><input type="checkbox" checked={isOn(c)} disabled={!t} onChange={e => setChosen({ ...chosen, [r.line]: e.target.checked })} /><span><b>{r.kind ? KINDS[r.kind] : 'Ohne Art'}</b> {picks[r.security]?.name ?? (r.name || r.security)} <span className="quiet">{r.date && day(r.date)}, Zeile {r.line}</span></span></label>
            {!r.ignored && <p className="detail">{r.kind === 'dividend' ? amount(r.amount || null, r.currency) : r.kind === 'split' ? `1 zu ${r.ratio.replace('.', ',')}` : <>{qty(r.quantity || null)} × {money(r.price || null, r.currency)}</>}{Number(r.fee) > 0 && `, Gebühr ${amount(r.fee, options.fees === 'eur' ? 'EUR' : r.currency)}`}{Number(r.tax) > 0 && r.kind !== 'buy' && `, Steuer ${amount(r.tax, options.fees === 'eur' ? 'EUR' : r.currency)}`}</p>}
            {c.messages.map(m => <p key={m} className={`hint${c.state === 'problem' ? ' error' : ''} detail`}>{m}</p>)}</div>
          <div className="r">{t && t.kind !== 'split' && <b>{eur(eurValue(t as unknown as Transaction))}</b>}<p><em className={`tag${c.state === 'problem' || c.state === 'duplicate' ? ' warn' : c.state === 'ready' ? '' : ' mute'}`}>{STATES[c.state]}</em></p></div>
          {c.state !== 'ignored' && c.state !== 'imported' && <div className="row-actions detail"><button className="link" onClick={() => setEditing(r)}>Korrigieren</button></div>}</li> })}</ul>
        {view.length > shown && <p className="center"><button onClick={() => setShown(shown + 300)}>Weitere anzeigen</button></p>}</section>
      {[...over].map(([symbol, e]) => <p key={symbol} className="notice" role="alert"><b>{symbol}:</b> Am {day(e.tx.trade_date)} würden {qty(e.wanted)} Stück verkauft, im Depot wären {qty(e.available)}. Es fehlt ein früherer Kauf. Ergänze ihn oder wähle den Verkauf ab.</p>)}
      <div className="sticky-foot"><p>{selected.length} von {checked.length} Zeilen ausgewählt{open.length > 0 && `, ${open.length} ${open.length === 1 ? 'Aktie' : 'Aktien'} noch ohne Zuordnung`}</p><button className="primary" disabled={!selected.length || over.size > 0 || loading || save.isPending} onClick={() => setSure(true)}>{loading ? 'Wird geprüft …' : `${selected.length} ${selected.length === 1 ? 'Buchung' : 'Buchungen'} importieren`}</button></div>
      {assign && <Dialog title={`${assign.name} zuordnen`} onClose={() => setAssign(null)}><div className="dialog-body tall">{assign.isin && <p className="hint">ISIN {assign.isin}</p>}<SecuritySearch autoFocus onPick={s => { setPicks({ ...picks, [assign.key]: { ...s, currency: s.currency || assign.currency } }); setAssign(null) }} /></div></Dialog>}
      {editing && <EditRow row={editing} onClose={() => setEditing(null)} onSave={p => { setEdits({ ...edits, [editing.line]: p }); setEditing(null) }} />}
      {sure && <Confirm title="Import bestätigen" action="Jetzt importieren" busy={save.isPending} onClose={() => setSure(false)} onYes={run} text={<>{(Object.keys(KINDS) as Kind[]).map(k => [k, selected.filter(c => c.tx!.kind === k).length] as const).filter(x => x[1]).map(([k, n]) => `${n} × ${KINDS[k]}`).join(', ')} aus {loaded.file}{d.active.length > 1 && ` in ${d.active.find(x => x.id === depot)?.name}`}. Es werden nur neue Buchungen angelegt, vorhandene bleiben unverändert.</>} />}
    </>)
}
function EditRow({ row, onClose, onSave }: { row: Row; onClose: () => void; onSave: (p: Partial<Row>) => void }) {
  const [f, setF] = useState({ kind: row.kind ?? '', date: row.date, quantity: toInput(row.quantity || null), price: toInput(row.price || null), amount: toInput(row.amount || null), ratio: toInput(row.ratio || null), currency: row.currency, fx: toInput(row.fx || null), fee: row.fee === '0' ? '' : toInput(row.fee), tax: row.tax === '0' ? '' : toInput(row.tax) }), [tried, setTried] = useState(false)
  const err: Record<string, string> = {}, read = (k: 'quantity' | 'price' | 'amount' | 'ratio' | 'fx' | 'fee' | 'tax', empty: string) => { if (!f[k].trim()) return empty; const n = parseNumber(f[k]); if ('error' in n) { err[k] = n.error; return empty } return n.value }
  const v = { quantity: read('quantity', ''), price: read('price', ''), amount: read('amount', ''), ratio: read('ratio', ''), fx: read('fx', ''), fee: read('fee', '0'), tax: read('tax', '0') }
  const input = (k: keyof typeof v, label: string, hint?: string) => <Field label={label} hint={hint} error={tried ? err[k] : undefined}>{p => <input {...p} className={k === 'price' || k === 'fx' || k === 'ratio' ? '' : 'secret'} inputMode="decimal" value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} />}</Field>
  return <Dialog title={`Zeile ${row.line} korrigieren`} onClose={onClose}><form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!Object.keys(err).length && f.kind && f.date) onSave({ ...v, kind: f.kind as Kind, date: f.date, currency: f.currency, ignored: null }) }}><div className="dialog-body">
    <p><b>{row.name || row.security}</b></p>{row.problems.map(p => <p key={p} className="hint error">{p}</p>)}
    <div className="cols"><Field label="Art" error={tried && !f.kind ? 'Bitte wählen.' : undefined}>{p => <select {...p} value={f.kind} onChange={e => setF({ ...f, kind: e.target.value as Kind })}><option value="">Bitte wählen</option>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</Field><Field label="Datum" error={tried && !f.date ? 'Bitte ein Datum wählen.' : undefined}>{p => <input {...p} type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} />}</Field></div>
    {(f.kind === 'buy' || f.kind === 'sell' || !f.kind) && <div className="cols">{input('quantity', 'Stück')}{input('price', 'Kurs je Stück')}</div>}{f.kind === 'dividend' && input('amount', 'Bruttobetrag')}{f.kind === 'split' && input('ratio', 'Neue Stücke je altem Stück')}
    {f.kind !== 'split' && <><div className="cols"><Field label="Währung">{p => <input {...p} maxLength={3} value={f.currency} onChange={e => setF({ ...f, currency: e.target.value.toUpperCase() })} />}</Field>{f.currency !== 'EUR' && input('fx', `1 EUR in ${f.currency}`, 'leer lassen für den EZB-Kurs')}</div><div className="cols">{input('fee', 'Gebühren')}{f.kind !== 'buy' && input('tax', 'Steuern')}</div></>}</div>
    <footer className="dialog-foot"><button type="button" onClick={onClose}>Abbrechen</button><button className="primary">Übernehmen</button></footer></form></Dialog>
}
