import { useState, type ReactNode } from 'react'
import type { Access } from '../core/access'
import { Dialog, Icon, type IconName } from './basics'
import { useOffline } from '../data/offline'
import { INFO_PAGES } from '../pages/infoPages'
import { DepotPicker } from './depotView'
import { Footer } from './Footer'
import { InboxLink } from './Inbox'
import { OfflineBar } from './Frame'
import { togglePrivate, usePrivate } from './privacy'
import { SMALL, useMedia } from './media'
import { usePageTitle } from './title'
import { LOOKS, setTheme, useLook } from './theme'
import { TransactionForm } from './TransactionForm'

type Item = { path: string; label: string; icon: IconName; /** ohne Angabe überall sichtbar; `bar`: am PC in der Leiste, auf kleinen Geräten unter „Mehr“; `more`: immer unter „Mehr“ */ at?: 'bar' | 'more'; /** nur für Admins sichtbar */ admin?: true }
/** Neue Bereiche werden nur hier eingetragen; Leiste oben, Reiter unten und „Mehr“ entstehen daraus. */
const NAV: { title?: string; items: Item[] }[] = [
  { items: [{ path: '', label: 'Dashboard', icon: 'home' }, { path: 'portfolio', label: 'Portfolio', icon: 'depot' }, { path: 'charts', label: 'Charts', icon: 'line' }] },
  { title: 'Beobachten', items: [{ path: 'watchlist', label: 'Watchlist', icon: 'star' }, { path: 'watchlist/alarme', label: 'Kursalarme', icon: 'bell', at: 'bar' }, { path: 'nachrichten', label: 'Nachrichten', icon: 'inbox', at: 'more' }] },
  { title: 'Auswerten', items: [{ path: 'auswertung/performance', label: 'Performance', icon: 'up', at: 'more' }, { path: 'auswertung', label: 'Trades', icon: 'chart', at: 'more' }, { path: 'auswertung/dividenden', label: 'Dividenden', icon: 'coins', at: 'more' }, { path: 'auswertung/freibetrag', label: 'Freibetrag', icon: 'percent', at: 'more' }, { path: 'auswertung/bericht', label: 'Jahresbericht', icon: 'report', at: 'more' }] },
  { title: 'Verwalten', items: [{ path: 'depots', label: 'Depots', icon: 'wallet', at: 'more' }, { path: 'sparplaene', label: 'Sparpläne', icon: 'repeat', at: 'more' }, { path: 'buchungen', label: 'Buchungen', icon: 'list', at: 'more' }, { path: 'import', label: 'CSV-Import', icon: 'import', at: 'more' }, { path: 'einstellungen', label: 'Einstellungen', icon: 'gear', at: 'more' }, { path: 'admin', label: 'Adminbereich', icon: 'admin', at: 'more', admin: true }] },
]
const ITEMS = NAV.flatMap(g => g.items)
function currentPath(page: string, id?: string) {
  if (page === 'aktie') return 'portfolio'
  const full = id ? `${page}/${id}` : page
  if (INFO_PAGES.includes(page)) return page
  return ITEMS.some(i => i.path === full) ? full : ITEMS.some(i => i.path === page) ? page : ''
}
/** Seiten, die sich nach dem gewählten Depot richten */
const BY_DEPOT = ['', 'portfolio', 'auswertung', 'auswertung/performance', 'auswertung/dividenden', 'auswertung/bericht', 'buchungen']
export const Logo = () => <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="var(--accent)" /><path d="M7 19l5-5 4 3 8-9" fill="none" stroke="var(--on-accent)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /><circle cx="24" cy="8" r="2.4" fill="var(--q2)" /></svg>

export function Shell({ page, id, children, leaveDemo, access = null }: { page: string; id?: string | undefined; children: ReactNode; leaveDemo?: (() => void) | undefined; access?: Access | null }) {
  const [form, setForm] = useState(false), [menu, setMenu] = useState(false), hidden = usePrivate(), look = useLook(), offline = useOffline() !== false, seen = (i: Item) => !i.admin || !!access?.admin, readonly = access?.status === 'readonly'
  // Aktienseite und öffentliche Seiten setzen ihren Titel selbst.
  usePageTitle(page === 'aktie' || (page === 'nachrichten' && id) || INFO_PAGES.includes(page) ? '' : ITEMS.find(i => i.path === currentPath(page, id))!.label)
  const demo = import.meta.env.VITE_DEMO === '1' || !!leaveDemo, here = currentPath(page, id)
  const now = ITEMS.find(i => i.path === here), small = useMedia(SMALL), inMore = now?.at === 'more' || (small && now?.at === 'bar') || page === 'hilfe'
  const link = (i: Item, onClick?: () => void) => <a key={i.path} className={i.at} href={`#/${i.path}`} aria-current={here === i.path ? 'page' : undefined} onClick={onClick}><Icon name={i.icon} /><span>{i.label}</span></a>
  return (
    <div className="app">
      <a className="skip" href="#inhalt" onClick={e => { e.preventDefault(); document.getElementById('inhalt')?.focus() }}>Zum Inhalt</a>
      <header className="top">
        <a className="brand" href="#/" aria-label="StockWatch, zur Startseite"><Logo /><span>StockWatch</span></a>
        <nav aria-label="Hauptnavigation">{ITEMS.filter(i => i.at !== 'more').map(i => link(i))}
          <button className="more-tab" aria-haspopup="dialog" aria-current={inMore ? 'true' : undefined} onClick={() => setMenu(true)}><Icon name="menu" /><span>Mehr</span></button></nav>
        <button className="primary add" aria-label="Buchung erfassen" disabled={offline || readonly} onClick={() => setForm(true)}><Icon name="plus" /><span>Buchung</span></button>
        <div className="tools">
          <div className="themes" role="radiogroup" aria-label="Design">{LOOKS.map(([k, l]) => <button key={k} className="icon" role="radio" aria-checked={look === k} aria-label={l} title={`Design: ${l}`} onClick={() => setTheme(k)}><Icon name={k} /></button>)}</div>
          <InboxLink here={page === 'nachrichten'} />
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
      {menu && <Dialog title="Weitere Bereiche" onClose={() => setMenu(false)}><div className="dialog-body"><nav className="menu" aria-label="Weitere Bereiche">{NAV.map(g => ({ ...g, items: g.items.filter(i => i.at && seen(i)) })).filter(g => g.items.length).map(g => <div key={g.title} role="group" aria-label={g.title}><h3 aria-hidden="true">{g.title}</h3>{g.items.map(i => link(i, () => setMenu(false)))}{g.title === 'Beobachten' && <a href="#/hilfe" aria-current={page === 'hilfe' ? 'page' : undefined} onClick={() => setMenu(false)}><Icon name="help" /><span>Hilfe</span></a>}</div>)}</nav></div></Dialog>}
      {form && <TransactionForm onClose={() => setForm(false)} />}
    </div>)
}
