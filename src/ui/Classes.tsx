import { useState } from 'react'
import { ASSETS, COUNTRIES, countryName, MIXED, SECTORS, suggestion } from '../core/classify'
import { TAX_KINDS, taxKind } from '../core/tax'
import type { Security } from '../core/types'
import { useClasses, useSave, type DepotState } from '../data/hooks'
import { NOT_EXTENDED, type SecurityPatch } from '../data/store'
import { Field } from './TransactionForm'

const sorted = (o: Record<string, string>) => Object.entries(o).sort((a, b) => a[1].localeCompare(b[1], 'de'))
const LANDS = [[MIXED, countryName(MIXED)], ...COUNTRIES.map(c => [c, countryName(c)]).sort((a, b) => a[1]!.localeCompare(b[1]!, 'de')), ['other', countryName('other')]] as [string, string][]
/** Branche, Land und Anlageklasse einer Aktie. Leer heißt: Der Vorschlag gilt. */
export function ClassForm({ s, d }: { s: Security; d: Pick<DepotState, 'classified' | 'taxed' | 'securities'> }) {
  const c = useClasses(d.securities), profile = c.profiles[s.symbol]
  const [sector, setSector] = useState(s.sector ?? ''), [country, setCountry] = useState(s.country ?? ''), [asset, setAsset] = useState(s.asset_class ?? ''), [tax, setTax] = useState(s.tax_class ?? '')
  const save = useSave<SecurityPatch>((x, v) => x.updateSecurity(s.id, v), 'Einordnung gespeichert')
  const hint = suggestion(profile, asset || null), auto = suggestion(profile).asset
  const first = (name: string | null) => (name ? `Vorschlag: ${name}` : c.loading ? 'Vorschlag wird geladen …' : 'kein Vorschlag, bitte wählen')
  return <section aria-labelledby="einordnung"><h2 id="einordnung">Einordnung</h2>
    {!d.classified ? <p className="placeholder">{NOT_EXTENDED}</p> : <form className="notes" onSubmit={e => { e.preventDefault(); save.mutate({ sector: sector || null, country: country || null, asset_class: asset || null, ...(d.taxed ? { tax_class: tax || null } : {}) }) }}>
      <p className="hint">Für die Aufteilung im Portfolio. Was du hier wählst, bleibt bestehen und wird nie durch einen Vorschlag ersetzt.</p>
      <div className="cols">
        <Field label="Branche">{p => <select {...p} value={sector} onChange={e => setSector(e.target.value)}><option value="">{first(hint.sector && SECTORS[hint.sector]!)}</option>{sorted(SECTORS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</Field>
        <Field label="Land">{p => <select {...p} value={country} onChange={e => setCountry(e.target.value)}><option value="">{first(hint.country && countryName(hint.country))}</option>{LANDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</Field>
        <Field label="Anlageklasse">{p => <select {...p} value={asset} onChange={e => setAsset(e.target.value)}><option value="">{first(auto && ASSETS[auto]!)}</option>{Object.entries(ASSETS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</Field>
        {d.taxed && <Field label="Für die Steuer">{p => <select {...p} value={tax} onChange={e => setTax(e.target.value)}><option value="">{`Vorgabe: ${TAX_KINDS[taxKind({ asset_class: asset || null, tax_class: null }, profile)]}`}</option>{Object.entries(TAX_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</Field>}</div>
      {d.taxed && <p className="hint">„Für die Steuer“ gilt nur für die Orientierung unter <a href="#/auswertung/freibetrag">Freibetrag</a>. Welche Fondsart dein ETF ist, steht im Datenblatt des Anbieters unter Teilfreistellung.</p>}
      <SuggestionNote c={c} />
      <button disabled={save.isPending}>Einordnung speichern</button></form>}</section>
}
export function SuggestionNote({ c }: { c: ReturnType<typeof useClasses> }) {
  if (c.loading || c.ready) return null
  return <p className="hint">{c.failed ? 'Die Quelle für Vorschläge ist gerade nicht erreichbar.' : 'Vorschläge erscheinen, sobald der Betreiber den Kursdienst „market“ aktualisiert hat.'} Eigene Angaben gelten trotzdem.</p>
}
