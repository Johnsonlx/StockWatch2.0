import { useState, type ReactNode } from 'react'
import type { Access } from '../core/access'
import { Dialog, Icon, type IconName } from './basics'
import { useOffline } from '../data/offline'
import { INFO_PAGES } from '../pages/infoPages'
import { DepotPicker } from './depotView'
import { Footer } from './Footer'
import { OfflineBar } from './Frame'
import { togglePrivate, usePrivate } from './privacy'
import { usePageTitle } from './title'
import { LOOKS, setTheme, useLook } from './theme'
import { TransactionForm } from './TransactionForm'

type Item = { path: string; label: string; icon: IconName; /** auf kleinen Geräten unter „Mehr“ */ extra?: true; /** nur für Admins sichtbar */ admin?: true }
/** Neue Bereiche werden nur hier eingetragen; Leiste, Reiter und „Mehr“ entstehen daraus. */
const NAV: { title?: string; items: Item[] }[] = [
  { items: [{ path: '', label: 'Dashboard', icon: 'home' }, { path: 'portfolio', label: 'Portfolio', icon: 'depot' }, { path: 'charts', label: 'Charts', icon: 'line' }] },
  { title: 'Beobachten', items: [{ path: 'watchlist', label: 'Watchlist', icon: 'star' }, { path: 'watchlist/alarme', label: 'Kursalarme', icon: 'bell', extra: true }] },
  { title: 'Auswerten', items: [{ path: 'auswertung', label: 'Trades', icon: 'chart', extra: true }, { path: 'auswertung/dividenden', label: 'Dividenden', icon: 'coins', extra: true }, { path: 'auswertung/freibetrag', label: 'Freibetrag', icon: 'percent', extra: true }, { path: 'auswertung/bericht', label: 'Jahresbericht', icon: 'report', extra: true }] },
  { title: 'Verwalten', items: [{ path: 'depots', label: 'Depots', icon: 'wallet', extra: true }, { path: 'sparplaene', label: 'Sparpläne', icon: 'repeat', extra: true }, { path: 'buchungen', label: 'Buchungen', icon: 'list', extra: true }, { path: 'import', label: 'CSV-Import', icon: 'import', extra: true }, { path: 'einstellungen', label: 'Einstellungen', icon: 'gear', extra: true }, { path: 'admin', label: 'Adminbereich', icon: 'admin', extra: true, admin: true }] },
]
const ITEMS = NAV.flatMap(g => g.items)
function currentPath(page: string, id?: string) {
  if (page === 'aktie') return 'portfolio'
  const full = id ? `${page}/${id}` : page
  if (INFO_PAGES.includes(page)) return page
  return ITEMS.some(i => i.path === full) ? full : ITEMS.some(i => i.path === page) ? page : ''
}
/** Seiten, die sich nach dem gewählten Depot richten */
const BY_DEPOT = ['', 'portfolio', 'auswertung', 'auswertung/dividenden', 'auswertung/bericht', 'buchungen']
export const Logo = () => <svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" fill="#0d1c42" /><path d="M10 45 24 32l10 7 20-23v31H10z" fill="#9cd5ff" opacity=".25" /><path d="M10 45 24 32l10 7 20-23" fill="none" stroke="#9cd5ff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></svg>

export function Shell({ page, id, children, leaveDemo, access = null }: { page: string; id?: string | undefined; children: ReactNode; leaveDemo?: (() => void) | undefined; access?: Access | null }) {
  const [form, setForm] = useState(false), [menu, setMenu] = useState(false), hidden = usePrivate(), look = useLook(), offline = useOffline() !== false, seen = (i: Item) => !i.admin || !!access?.admin, readonly = access?.status === 'readonly'
  // Aktienseite und öffentliche Seiten setzen ihren Titel selbst.
  usePageTitle(page === 'aktie' || INFO_PAGES.includes(page) ? '' : ITEMS.find(i => i.path === currentPath(page, id))!.label)
  const demo = import.meta.env.VITE_DEMO === '1' || !!leaveDemo, here = currentPath(page, id)
  // Auf kleinen Geräten steht „Kursalarme“ als Unterreiter unter „Watchlist“; der Reiter bleibt dort markiert.
  const inMore = ITEMS.find(i => i.path === here)?.extra
  const link = (i: Item, onClick?: () => void) => <a key={i.path} className={i.extra ? 'extra' : undefined} href={`#/${i.path}`} aria-current={here === i.path ? 'page' : undefined} onClick={onClick}><Icon name={i.icon} /><span>{i.label}</span></a>
  return (
    <div className="app">
      <a className="skip" href="#inhalt" onClick={e => { e.preventDefault(); document.getElementById('inhalt')?.focus() }}>Zum Inhalt</a>
      <header className="top">
        <a className="brand" href="#/" aria-label="StockWatch, zur Startseite"><Logo /><span>StockWatch</span></a>
        <button className="primary add" aria-label="Buchung erfassen" disabled={offline || readonly} onClick={() => setForm(true)}><Icon name="plus" /><span>Buchung erfassen</span></button>
        <nav aria-label="Hauptnavigation">{NAV.map((g, n) => <div key={n} className="nav-group" role={g.title ? 'group' : undefined} aria-label={g.title}>{g.title && <span aria-hidden="true">{g.title}</span>}{g.items.filter(seen).map(i => link(i))}</div>)}
          <button className="more-tab" aria-haspopup="dialog" aria-current={inMore ? 'true' : undefined} onClick={() => setMenu(true)}>Mehr</button></nav>
        <div className="tools">
          <div className="themes" role="radiogroup" aria-label="Design">{LOOKS.map(([k, l]) => <button key={k} className="icon" role="radio" aria-checked={look === k} aria-label={l} title={`Design: ${l}`} onClick={() => setTheme(k)}><Icon name={k} /></button>)}</div>
          <a className="icon help" href="#/hilfe" aria-label="Hilfe" title="Hilfe und häufige Fragen" aria-current={page === 'hilfe' ? 'page' : undefined}><Icon name="help" /></a>
          <button className="icon" aria-pressed={hidden} aria-label="Beträge ausblenden" title={hidden ? 'Beträge wieder anzeigen' : 'Beträge ausblenden'} onClick={togglePrivate}><Icon name={hidden ? 'hide' : 'eye'} /></button>
        </div>
      </header>
      <div className="page">
        <div className="bars" role="region" aria-label="Mitteilungen">
        <OfflineBar />
        {access?.notice && <p className="demo-bar" role="status">{access.notice}</p>}
        {readonly && <p className="demo-bar">Dein Konto darf Daten ansehen, aber nicht ändern.</p>}
        {demo && <p className="demo-bar">Demobetrieb: Firmen, Kurse und Buchungen sind erfunden, nichts wird gespeichert.{leaveDemo && <> <button className="link" onClick={leaveDemo}>Demo beenden</button></>}</p>}
        </div>
        <main id="inhalt" tabIndex={-1}>{BY_DEPOT.includes(here) && page !== 'aktie' && <DepotPicker />}{children}</main>
        <Footer demo={demo} />
      </div>
      {menu && <Dialog title="Weitere Bereiche" onClose={() => setMenu(false)}><div className="dialog-body"><nav className="menu" aria-label="Weitere Bereiche">{ITEMS.filter(i => i.extra && seen(i)).map(i => link(i, () => setMenu(false)))}<a href="#/hilfe" aria-current={page === 'hilfe' ? 'page' : undefined} onClick={() => setMenu(false)}><Icon name="help" /><span>Hilfe</span></a></nav></div></Dialog>}
      {form && <TransactionForm onClose={() => setForm(false)} />}
    </div>)
}
