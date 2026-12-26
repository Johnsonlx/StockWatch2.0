import { useState, type ReactNode } from 'react'
import { Icon } from './basics'
import { togglePrivate, usePrivate } from './privacy'
import { TransactionForm } from './TransactionForm'

const TABS = [['', 'Depot', 'depot'], ['charts', 'Charts', 'line'], ['auswertung', 'Auswertung', 'chart'], ['watchlist', 'Watchlist', 'star'], ['buchungen', 'Buchungen', 'list']] as const
export function Shell({ page, children, leaveDemo }: { page: string; children: ReactNode; leaveDemo?: () => void }) {
  const [form, setForm] = useState(false), hidden = usePrivate()
  const demo = import.meta.env.VITE_DEMO === '1' || !!leaveDemo
  return (
    <>
      <a className="skip" href="#inhalt" onClick={e => { e.preventDefault(); document.getElementById('inhalt')?.focus() }}>Zum Inhalt</a>
      <header className="top">
        <a className="brand" href="#/">StockWatch</a>
        <nav aria-label="Hauptnavigation">{TABS.map(([p, label, icon]) => <a key={p} href={`#/${p}`} aria-current={page === p || (p === '' && page === 'aktie') || (p === 'buchungen' && page === 'import') ? 'page' : undefined}><Icon name={icon} /><span>{label}</span></a>)}</nav>
        <button className="icon" aria-pressed={hidden} aria-label="Beträge ausblenden" title={hidden ? 'Beträge wieder anzeigen' : 'Beträge ausblenden'} onClick={togglePrivate}><Icon name={hidden ? 'hide' : 'eye'} /></button>
        <a className="icon" href="#/einstellungen" aria-label="Einstellungen" aria-current={page === 'einstellungen' ? 'page' : undefined}><Icon name="gear" /></a>
        <button className="primary add" aria-label="Buchung erfassen" onClick={() => setForm(true)}><Icon name="plus" /><span>Buchung erfassen</span></button>
      </header>
      {demo && <p className="demo-bar">Demobetrieb: Firmen, Kurse und Buchungen sind erfunden, nichts wird gespeichert.{leaveDemo && <> <button className="link" onClick={leaveDemo}>Demo beenden</button></>}</p>}
      <main id="inhalt" tabIndex={-1}>{children}</main>
      {form && <TransactionForm onClose={() => setForm(false)} />}
    </>)
}
