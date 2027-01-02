import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'

/**
 * Waagerechte Reihe mit eigener schlanker Leiste darunter. Sie erscheint nur, wenn nicht alles hineinpasst,
 * wird beim Überfahren kräftiger und lässt sich ziehen oder anklicken. Mit der Maus kann man auch die Reihe selbst ziehen.
 */
export function Scroller({ children, active }: { children: ReactNode; /** ändert sich die Auswahl, rückt sie ins Bild */ active?: string | undefined }) {
  const ref = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), thumb = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(true), [held, setHeld] = useState(false)
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null), grip = useRef(0)
  useEffect(() => {
    const e = ref.current!
    // Lage und Breite direkt setzen: beim Scrollen soll React nicht neu zeichnen
    const look = () => { const f = e.clientWidth / e.scrollWidth, t = thumb.current; setFits(e.scrollWidth - e.clientWidth < 2); if (t) { t.style.width = `${f * 100}%`; t.style.left = `${(e.scrollLeft / e.scrollWidth) * 100}%` } }
    look(); e.addEventListener('scroll', look, { passive: true })
    const o = new ResizeObserver(look); o.observe(e); for (const c of e.children) o.observe(c)
    return () => { e.removeEventListener('scroll', look); o.disconnect() }
  }, [children, fits])
  useEffect(() => {
    const e = ref.current!, a = e.querySelector<HTMLElement>('[aria-current]'); if (!a) return
    const behavior: ScrollBehavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', l = a.offsetLeft - 24, r = a.offsetLeft + a.offsetWidth + 24
    if (l < e.scrollLeft) e.scrollTo({ left: l, behavior }); else if (r > e.scrollLeft + e.clientWidth) e.scrollTo({ left: r - e.clientWidth, behavior })
  }, [active])
  const to = (x: number) => { const b = bar.current!.getBoundingClientRect(), e = ref.current!; e.scrollLeft = ((x - grip.current - b.left) / b.width) * e.scrollWidth }
  const grab = (e: PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault(); bar.current!.setPointerCapture(e.pointerId); setHeld(true)
    // Am Griff bleibt die Stelle unter dem Zeiger, ein Klick daneben setzt seine Mitte dorthin
    const t = thumb.current!.getBoundingClientRect(), on = e.clientX >= t.left && e.clientX <= t.right
    grip.current = on ? e.clientX - t.left : t.width / 2; if (!on) to(e.clientX)
  }
  return (
    <div className="scroller">
      <div ref={ref} className="scroller-row"
        onDragStart={e => e.preventDefault()}
        onPointerDown={e => { if (e.pointerType === 'mouse' && e.button === 0) drag.current = { x: e.clientX, from: ref.current!.scrollLeft, moved: false } }}
        onPointerMove={e => { const d = drag.current; if (!d) return; if (!e.buttons) { drag.current = null; return } if (Math.abs(e.clientX - d.x) > 5) d.moved = true; if (d.moved) ref.current!.scrollLeft = d.from - (e.clientX - d.x) }}
        /* Der Klick nach dem Ziehen kommt gleich nach dem Loslassen, aber nicht in jedem Browser. Bliebe die Merke stehen, ginge die nächste Auswahl verloren. */
        onPointerUp={() => { setTimeout(() => { drag.current = null }) }}
        onPointerLeave={() => { drag.current = null }}
        onClickCapture={e => { if (drag.current?.moved) { e.preventDefault(); e.stopPropagation() } drag.current = null }}>{children}</div>
      {/* Mit der Tastatur erreicht man alle Einträge direkt, die Leiste ist nur für Maus und Finger */}
      {!fits && <div ref={bar} className={`scroller-bar${held ? ' held' : ''}`} aria-hidden="true" onPointerDown={grab} onPointerMove={e => { if (held) to(e.clientX) }} onPointerUp={() => setHeld(false)} onPointerCancel={() => setHeld(false)}><div ref={thumb} className="scroller-thumb" /></div>}
    </div>)
}
