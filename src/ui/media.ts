import { useSyncExternalStore } from 'react'
const known = new Map<string, MediaQueryList>()
const list = (q: string) => { let m = known.get(q); if (!m) known.set(q, (m = matchMedia(q))); return m }
/** Passt die Bildschirmbreite gerade zu dieser Bedingung? */
export const useMedia = (query: string) => useSyncExternalStore(f => { const m = list(query); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, () => list(query).matches)
/** Hier stehen die Reiter unten statt oben, gleich wie in styles.css */
export const SMALL = '(max-width: 64rem)'
