import { useEffect, useRef } from 'react'
/** Reiter für Unterbereiche. Passen sie nicht nebeneinander, rückt der gewählte ins Bild. */
export function Subnav({ label, tabs, tab, base, small, wrap }: { label: string; tabs: readonly (readonly [string, string])[]; tab: string; base: string; /** nur auf kleinen Geräten, am PC steht beides in der Leiste */ small?: boolean; /** lieber umbrechen als wischen */ wrap?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { const n = ref.current!, a = n.querySelector<HTMLElement>('[aria-current]'); if (a) n.scrollLeft = a.offsetLeft - n.offsetLeft - (n.clientWidth - a.offsetWidth) / 2 }, [tab])
  return <nav ref={ref} className={`subnav${small ? ' small' : ''}${wrap ? ' wrap' : ''}`} aria-label={label}>{tabs.map(([k, l]) => <a key={k} href={`#/${base}${k && '/' + k}`} aria-current={tab === k ? 'page' : undefined}>{l}</a>)}</nav>
}
