/** Fehlerprotokoll: Aus einer Fehlermeldung wird alles entfernt, was über das Depot etwas verraten könnte. */
export interface ErrorReport { version: string; page: string; message: string; place: string; browser: string }
export interface ErrorEntry extends ErrorReport { id: number; at: string }

/** Namen, Symbole, Texte in Anführungszeichen, Adressen und alle Zahlen werden ersetzt. `names` sind Aktien, Symbole und Depots des Nutzers. */
export function scrub(message: string, names: readonly string[] = []): string {
  let m = message.replace(/https?:\/\/\S+/g, '[Adresse]').replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, '[Mail]')
  for (const n of [...names].filter(x => x.trim().length > 1).sort((a, b) => b.length - a.length)) m = m.split(n).join('[Name]')
  return m.replace(/"[^"]*"|„[^“]*“|“[^”]*”|'[^']*'|`[^`]*`/g, '[Text]').replace(/\d+(?:[.,]\d+)*/g, '#').replace(/\s+/g, ' ').trim().slice(0, 200)
}
/** nur Programmdatei, Zeile und Spalte, sonst nichts */
export const place = (stack: string | undefined): string => [...(stack ?? '').matchAll(/([\w.-]+\.js):(\d+):(\d+)/g)].slice(0, 6).map(m => `${m[1]}:${m[2]}:${m[3]}`).join(' < ')
/** Bereich ohne Kennung oder Symbol dahinter */
export const area = (hash: string): string => { const [a = '', b = ''] = hash.replace(/^#\//, '').split('/'), full = ['auswertung', 'watchlist'].includes(a) && /^[a-z]+$/.test(b) ? `${a}/${b}` : a; return /^[a-z/]{0,40}$/.test(full) ? full : '' }
export function browser(agent: string): string {
  const name = /Firefox\/(\d+)/.exec(agent) ? ['Firefox', RegExp.$1] : /Edg\/(\d+)/.exec(agent) ? ['Edge', RegExp.$1] : /(?:Chrome|CriOS)\/(\d+)/.exec(agent) ? ['Chrome', RegExp.$1] : /Version\/(\d+).*Safari/.exec(agent) ? ['Safari', RegExp.$1] : ['Browser', '']
  return `${name.join(' ').trim()}, ${/iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'macOS' : 'Linux'}`
}
