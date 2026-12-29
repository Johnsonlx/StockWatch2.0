import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Breite Tabelle auf schmalem Bildschirm: zeigt an, dass rechts noch Spalten folgen, und lässt sich dann auch mit der Tastatur verschieben. */
export function Scroll({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [wide, setWide] = useState(false), [more, setMore] = useState(false)
  useEffect(() => {
    const e = ref.current!, look = () => { setWide(e.scrollWidth > e.clientWidth + 2); setMore(e.scrollLeft + e.clientWidth < e.scrollWidth - 4) }, o = new ResizeObserver(look)
    look(); o.observe(e); if (e.firstElementChild) o.observe(e.firstElementChild); e.addEventListener('scroll', look, { passive: true })
    return () => { o.disconnect(); e.removeEventListener('scroll', look) }
  }, [])
  return <><div ref={ref} className={`scroll${more ? ' more-right' : ''}`} {...(wide ? { tabIndex: 0, role: 'region', 'aria-label': `${label}, seitlich verschiebbar` } : {})}>{children}</div>
    {wide && <p className="hint swipe">Seitlich wischen zeigt weitere Spalten.</p>}</>
}
