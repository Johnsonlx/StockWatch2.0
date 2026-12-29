import { useEffect, useState } from 'react'
import { searchFaq, type Question, type Topic } from '../core/faq'

/** So viele Themen stehen am PC in der linken Spalte. */
const LEFT = 3
/** **fett** und [Text](pfad) aus src/core/faq.ts */
const rich = (t: string) => t.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/).map((p, i) => { const link = /^\[(.+)\]\((.+)\)$/.exec(p); return link ? <a key={i} href={`#/${link[2]}`}>{link[1]}</a> : p.startsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : p })

function Entry({ i, start }: { i: Question; start: boolean }) {
  const [open, setOpen] = useState(start)
  return <details id={`frage-${i.id}`} open={open} onToggle={e => setOpen(e.currentTarget.open)}><summary><span>{i.q}</span></summary><div className="answer">{i.a.map((p, n) => <p key={n}>{rich(p)}</p>)}</div></details>
}
export function Help({ id = '' }: { id?: string | undefined }) {
  const [text, setText] = useState(''), found = searchFaq(text), n = found.reduce((s, t) => s + t.items.length, 0), searching = text.trim() !== ''
  const topic = (t: Topic) => <section key={t.title} className="faq" aria-label={t.title}><h2>{t.title}</h2>{t.items.map(i => <Entry key={i.id + (searching && n <= 3)} i={i} start={i.id === id || (searching && n <= 3)} />)}</section>
  useEffect(() => { if (id) document.getElementById(`frage-${id}`)?.scrollIntoView({ block: 'center' }) }, [id])
  return <><h1>Hilfe und häufige Fragen</h1>
    <div className="faq-search" role="search"><label htmlFor="faq">Wobei brauchst du Hilfe?</label><input id="faq" type="search" autoComplete="off" placeholder="zum Beispiel Split oder Passwort" value={text} onChange={e => setText(e.target.value)} />
      <p className="hint" role="status">{!searching ? '' : n === 0 ? 'Keine passende Antwort gefunden. Versuche ein anderes Wort oder schreibe dem Betreiber.' : n === 1 ? '1 passende Antwort' : `${n} passende Antworten`}</p></div>
    <div className="half">{found.slice(0, LEFT).map(topic)}</div>
    <div className="half">{found.slice(LEFT).map(topic)}
      {(!searching || n === 0) && <section><h2>Deine Frage ist nicht dabei?</h2><p>Schreibe dem Betreiber eine E-Mail. Die Adresse steht im <a href="#/impressum">Impressum</a>. Am schnellsten geht es, wenn du beschreibst, was du getan hast und was du stattdessen erwartet hast. Schicke nie dein Passwort oder einen Code mit.</p></section>}</div></>
}
