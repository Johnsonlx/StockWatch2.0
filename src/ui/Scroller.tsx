import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './basics'

/**
 * Waagerechte Reihe ohne sichtbare Scrollleiste: Ränder laufen weich aus, Pfeile blättern weiter,
 * mit der Maus lässt sich die Reihe ziehen. Auf Touchgeräten genügt Wischen, die Pfeile entfallen.
 */
export function Scroller({ children, active }: { children: ReactNode; /** ändert sich die Auswahl, rückt sie ins Bild */ active?: string | undefined }) {
  const ref = useRef<HTMLDivElement>(null), [more, setMore] = useState({ left: false, right: false })
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null)
  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth') as ScrollBehavior
  useEffect(() => {
    const e = ref.current!, look = () => { const left = e.scrollLeft > 2, right = e.scrollLeft + e.clientWidth < e.scrollWidth - 2; setMore(m => (m.left === left && m.right === right ? m : { left, right })) }
    look(); e.addEventListener('scroll', look, { passive: true })
    const o = new ResizeObserver(look); o.observe(e); for (const c of e.children) o.observe(c)
    return () => { e.removeEventListener('scroll', look); o.disconnect() }
  }, [children])
  useEffect(() => {
    const e = ref.current!, a = e.querySelector<HTMLElement>('[aria-current]'); if (!a) return
    const l = a.offsetLeft - 56, r = a.offsetLeft + a.offsetWidth + 56
    if (l < e.scrollLeft) e.scrollTo({ left: l, behavior: smooth() }); else if (r > e.scrollLeft + e.clientWidth) e.scrollTo({ left: r - e.clientWidth, behavior: smooth() })
  }, [active])
  const page = (d: 1 | -1) => ref.current!.scrollBy({ left: d * ref.current!.clientWidth * 0.75, behavior: smooth() })
  return (
    <div className="scroller" data-left={more.left || undefined} data-right={more.right || undefined}>
      <div ref={ref} className="scroller-row"
        onDragStart={e => e.preventDefault()}
        onPointerDown={e => { if (e.pointerType === 'mouse' && e.button === 0) drag.current = { x: e.clientX, from: ref.current!.scrollLeft, moved: false } }}
        onPointerMove={e => { const d = drag.current; if (!d) return; if (!e.buttons) { drag.current = null; return } if (Math.abs(e.clientX - d.x) > 5) d.moved = true; if (d.moved) ref.current!.scrollLeft = d.from - (e.clientX - d.x) }}
        onPointerLeave={() => { drag.current = null }}
        onClickCapture={e => { if (drag.current?.moved) { e.preventDefault(); e.stopPropagation() } drag.current = null }}>{children}</div>
      {/* Mit der Tastatur erreicht man alle Einträge direkt, die Pfeile sind nur für die Maus */}
      <button type="button" className="scroller-go left" tabIndex={-1} aria-hidden="true" onClick={() => page(-1)}><Icon name="left" /></button>
      <button type="button" className="scroller-go right" tabIndex={-1} aria-hidden="true" onClick={() => page(1)}><Icon name="right" /></button>
    </div>)
}
