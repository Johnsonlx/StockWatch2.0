import { MARKETS } from '../core/markets'

const INFO: [string, string][] = [['hilfe', 'Hilfe und häufige Fragen'], ['hinweise', 'Nutzungshinweise'], ['impressum', 'Impressum'], ['datenschutz', 'Datenschutz']]
const Col = ({ title, items }: { title: string; items: [string, string][] }) => <nav aria-label={title}><h2>{title}</h2><ul>{items.map(([path, label]) => <li key={path}><a href={`#/${path}`}>{label}</a></li>)}</ul></nav>

/** Fußbereich in der App. Die Demo hat keine echten Kurse und zeigt deshalb keine Märkte. */
export function Footer({ demo }: { demo: boolean }) {
  return <footer className="foot"><div>
    <div className={`foot-cols${demo ? ' one' : ''}`}>
      {!demo && MARKETS.map(g => <Col key={g.title} title={g.title} items={g.items.map(([s, l]) => [`charts/${encodeURIComponent(s)}`, l])} />)}
      <Col title="Informationen" items={INFO} />
    </div>
    <p>Kurse und News: Yahoo Finance, ersatzweise Finnhub. Umrechnung: Referenzkurse der EZB über Frankfurter. Kurse können je nach Börse etwa 15 Minuten verzögert sein. Alle Angaben ohne Gewähr, keine Anlage- oder Steuerberatung.</p>
    <p>StockWatch {__VERSION__}, ein privates Projekt im Testbetrieb.</p>
  </div></footer>
}
/** Kurze Fassung ohne Anmeldung */
export const PublicLinks = () => <footer className="foot-small"><nav aria-label="Informationen">{INFO.map(([path, label]) => <a key={path} href={`#/${path}`}>{label}</a>)}</nav></footer>
