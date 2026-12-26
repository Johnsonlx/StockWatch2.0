import { useSyncExternalStore } from 'react'
const sub = (f: () => void) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }
export function useRoute(): string[] {
  const h = useSyncExternalStore(sub, () => location.hash)
  // Anmeldelinks von Supabase enthalten Token im Hash; das ist keine Seite.
  return h.startsWith('#/') ? h.slice(2).split('/').map(decodeURIComponent) : ['']
}
export const go = (path: string) => { location.hash = '#/' + path }
