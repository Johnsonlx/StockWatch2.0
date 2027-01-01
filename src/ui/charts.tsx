import { Scroll } from './Scroll'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { roundLevel, type AlertState } from '../core/alerts'
import { day, isPrivate, num } from '../core/format'

function useWidth() {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(0)
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.floor(e!.contentRect.width))); o.observe(ref.current!); return () => o.disconnect() }, [])
  return [ref, w] as const
}
/** runde Achsenwerte (1/2/2,5/5 × 10ⁿ) */
export function ticks(min: number, max: number, count = 4): number[] {
  const span = max - min || Math.abs(max) || 1, raw = span / count, p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw)!
  const out: number[] = []
  for (let v = Math.floor(min / step) * step; ; v += step) { out.push(Number(v.toPrecision(12))); if (v >= max && out.length > 1) return out } // ein einzelner Achsenwert ergäbe keine Skala
}
const axis = (v: number, all: number[]) => { const step = Math.abs((all[1] ?? 1) - (all[0] ?? 0)); return num(v, step < 1 ? 2 : step < 2.6 && step % 1 ? 1 : 0) }
/** Letzter Wert als Schild an der Achse: Depotwert in ganzen Euro, Kurse mit Cent */
const now = (v: number, sensitive?: boolean) => num(v, sensitive ? 0 : 2)
/** Mini-Kurve ohne Achsen, rein zur Orientierung; die Zahl darunter trägt die Aussage. */
export function Spark({ values, tone }: { values?: number[] | undefined; tone: 'pos' | 'neg' }) {
  if (!values || values.length < 2) return <svg className="spark" viewBox="0 0 100 30" aria-hidden="true" />
  const step = Math.max(1, Math.floor(values.length / 60)), v = values.filter((_, i) => i % step === 0 || i === values.length - 1)
  let lo = Infinity, hi = -Infinity
  for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x }
  const path = v.map((x, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * 100).toFixed(1)} ${(27 - ((x - lo) / (hi - lo || 1)) * 24).toFixed(1)}`).join('')
  return <svg className={`spark ${tone}`} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path className="fill" d={`${path}L100 30L0 30Z`} /><path className="stroke" d={path} /></svg>
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
const shortDay = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']

export interface LinePoint { date: string; value: number; base?: number }
export interface ChartLine { value: number; name: string; tone?: 'buy' | 'sell' | 'picked' | 'down' | 'up'; /** gespeicherter Alarm: reagiert auf Zeiger und Klick */ id?: string; state?: AlertState; on?: boolean; /** Zeilen beim Überfahren */ info?: string[] }
/** Stelle eines Klicks im Chart in Bildpunkten */
export interface Spot { x: number; y: number; width: number }
export interface Mark { date: string; kind: 'buy' | 'sell'; text: string }
/** Verlaufslinie; mit `base` wird die Fläche zwischen Wert und eingesetztem Kapital als Gewinn/Verlust getönt. */
export function LineChart({ points: given, format, label, valueName, baseName, marks = [], level, height = 280, zero, intraday, sensitive, second, formatDiff = format, lines = [], onPick, gain, reach, menu, past }: { points: LinePoint[]; format: (v: number) => string; label: string; valueName: string; baseName?: string; marks?: Mark[]; level?: { value: number; name: string } | null; height?: number; zero?: boolean; intraday?: boolean; /** Achse zeigt eigene Beträge und wird im Privatmodus leer */ sensitive?: boolean; /** `base` ist eine zweite Kurve statt des Kaufwerts */ second?: boolean; formatDiff?: (v: number) => string; /** Kursmarken wie Alarme; ändern die Skala nicht und entfallen außerhalb */ lines?: ChartLine[]; onPick?: ((v: number, at: Spot, id?: string) => void) | undefined; /** Werte, für die die Skala Platz lassen soll */ reach?: number[]; /** Auswahl, die über dem Chart liegt */ menu?: ReactNode; /** letzter Punkt ist nicht der aktuelle Kurs */ past?: boolean; /** Gewinnkurve: Fläche gegen die Nulllinie getönt, ohne zweiten Wert in Legende und Tabelle */ gain?: boolean }) {
  const [ref, w] = useWidth(), uid = useId().replace(/[^a-z0-9]/gi, ''), [hover, setHover] = useState<number | null>(null), [aim, setAim] = useState<{ value: number; id?: string | undefined } | null>(null)
  const points = useMemo(() => (gain ? given.map(p => ({ ...p, base: 0 })) : given), [given, gain])
  const g = useMemo(() => {
    if (!w || points.length < 2) return null
    const vals = points.flatMap(p => (p.base == null ? [p.value] : [p.value, p.base]))
    if (level) vals.push(level.value)
    if (reach) vals.push(...reach)
    const lo = zero ? 0 : Math.min(...vals), hi = Math.max(...vals), ys = ticks(lo, hi)
    const box = { l: 2, r: w - Math.max(...ys.map(v => axis(v, ys).length), (second ? '' : now(points.at(-1)!.value, sensitive)).length) * 7.4 - 14, t: 10, b: height - 24 }
    // Innerhalb eines Tages zählt die Reihenfolge, damit Nächte und Wochenenden keine Lücken reißen.
    const order = new Map(points.map((p, i) => [p.date, i]))
    const time = (d: string) => (intraday ? order.get(d)! : Date.parse(d))
    const t0 = time(points[0]!.date), t1 = time(points.at(-1)!.date)
    const x = (d: string) => box.l + ((time(d) - t0) / (t1 - t0 || 1)) * (box.r - box.l)
    const y = (v: number) => box.b - ((v - ys[0]!) / (ys.at(-1)! - ys[0]!)) * (box.b - box.t)
    const path = (f: (p: LinePoint) => number) => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)} ${y(f(p)).toFixed(1)}`).join('')
    // Kaufwert ändert sich sprunghaft an Buchungstagen
    const steps = points.map((p, i) => (i ? `H${x(p.date).toFixed(1)}V${y(p.base ?? 0).toFixed(1)}` : `M${x(p.date).toFixed(1)} ${y(p.base ?? 0).toFixed(1)}`)).join('')
    const days = (t1 - t0) / 86_400_000
    const xt: { x: number; text: string }[] = []
    if (intraday) {
      const starts = points.filter((p, i) => !i || shortDay(p.date) !== shortDay(points[i - 1]!.date))
      if (starts.length > 1) for (const p of starts) xt.push({ x: x(p.date), text: shortDay(p.date) })
      else { const n = Math.max(2, Math.min(5, Math.floor(w / 90))); for (let i = 0; i < n; i++) { const p = points[Math.floor((i * points.length) / n)]!; xt.push({ x: x(p.date), text: clock(p.date) }) } }
    } else if (days <= 70) { const n = Math.max(2, Math.min(5, Math.floor(w / 90))); for (let i = 0; i < n; i++) { const d = new Date(t0 + ((t1 - t0) * i) / n).toISOString(); xt.push({ x: x(d.slice(0, 10)), text: `${d.slice(8, 10)}.${d.slice(5, 7)}.` }) } }
    else {
      const every = [1, 2, 3, 6, 12, 24, 60].find(m => ((days / 30.4) / m) * 58 < box.r - box.l) ?? 120
      const d = new Date(t0)
      for (let yy = d.getUTCFullYear(), mm = d.getUTCMonth() + 1; ; mm++) { if (mm > 11) { mm = 0; yy++ } const at = Date.UTC(yy, mm, 1); if (at > t1) break; if ((yy * 12 + mm) % every === 0) xt.push({ x: x(new Date(at).toISOString().slice(0, 10)), text: mm === 0 || every >= 12 ? String(yy) : MONTHS[mm]! }) }
    }
    return { box, ys, x, y, xt, line: path(p => p.value), steps, other: second ? path(p => p.base ?? 0) : '' }
  }, [w, points, height, level, zero, intraday, second, sensitive, reach])
  const at = hover == null ? null : points[Math.min(hover, points.length - 1)]
  const move = (clientX: number) => {
    if (!g || !ref.current) return
    const px = clientX - ref.current.getBoundingClientRect().left
    let best = 0
    points.forEach((p, i) => { if (Math.abs(g.x(p.date) - px) < Math.abs(g.x(points[best]!.date) - px)) best = i })
    setHover(best)
  }
  const inside = g ? lines.filter(l => l.value >= g.ys[0]! && l.value <= g.ys.at(-1)!) : []
  /** Kursniveau unter dem Zeiger, gerechnet mit derselben Skala wie Kurve und Achse, und ein Alarm in Reichweite */
  const levelAt = (clientY: number, touch: boolean) => {
    if (!g || !ref.current) return null
    const top = g.ys.at(-1)!, low = g.ys[0]!, y = Math.min(g.box.b, Math.max(g.box.t, clientY - ref.current.getBoundingClientRect().top)), per = (top - low) / (g.box.b - g.box.t), v = low + (g.box.b - y) * per
    if (v <= 0) return null
    const near = inside.filter(l => l.id && Math.abs(g.y(l.value) - y) <= (touch ? 12 : 6)).sort((a, b) => Math.abs(g.y(a.value) - y) - Math.abs(g.y(b.value) - y))[0]
    return { value: roundLevel(v, per), id: near?.id }
  }
  // Klicks kommen vom Browser auf ganze Bildpunkte gerundet; gewählt wird, was beim Drücken angezeigt war.
  const down = useRef<ReturnType<typeof levelAt>>(null)
  const leave = () => { setHover(null); setAim(null) }
  // Beschriftungen stehen über der Linie, bei einem nahen Nachbarn darunter. Würden sie sich überdecken, rücken sie nach rechts; ist kein Platz mehr, bleibt nur die Linie.
  const tags: { l: ChartLine; x: number; y: number; end: number; text: string }[] = []
  if (g) for (const l of [...inside].sort((a, b) => Number(!!b.on || b.tone === 'picked') - Number(!!a.on || a.tone === 'picked') || b.value - a.value)) {
    const text = `${l.name} ${num(l.value, 2, 4)}${l.state === 'paused' ? ', pausiert' : l.state === 'triggered' ? ', ausgelöst' : l.state === 'off' ? ', aus' : ''}`, own = g.y(l.value), wide = text.length * 6.9, left = g.box.l + 4
    const free = (x: number, y: number) => !tags.some(o => Math.abs(o.y - y) < 14 && o.x < x + wide + 6 && o.end + 6 > x), crossed = (y: number) => inside.some(o => o !== l && g.y(o.value) > y - 11 && g.y(o.value) < y + 3)
    const above = own - 5, below = own + 14, rows = own < 22 ? [below] : own > g.box.b - 16 ? [above] : [above, below]
    const y = rows.find(r => free(left, r) && !crossed(r)) ?? rows[0]!
    let x = left
    for (let t; !free(x, y) && (t = tags.find(o => Math.abs(o.y - y) < 14 && o.x < x + wide + 6 && o.end + 6 > x)); ) x = t.end + 10
    if (x + wide <= g.box.r || x === left) tags.push({ l, x, y, end: x + wide, text })
  }
  const aimed = aim?.id ? inside.find(l => l.id === aim.id) : undefined
  const last = points.at(-1)!, hasBase = points.some(p => p.base != null), area = hasBase && !second, named = hasBase && !gain
  return (
    <figure className="chart">
      <div className="legend" aria-hidden="true"><span><i className="k-line" />{valueName}</span>{named && <span><i className={second ? 'k-second' : 'k-base'} />{baseName}</span>}{level && <span><i className="k-base" />{level.name}</span>}{marks.some(m => m.kind === 'buy') && <span><i className="k-buy" />Kauf</span>}{marks.some(m => m.kind === 'sell') && <span><i className="k-sell" />Verkauf</span>}</div>
      <div className="plot-wrap"><div ref={ref} className={onPick ? `plot pickable${aim?.id ? ' on-line' : ''}` : 'plot'} style={{ height }} role="img" aria-label={label} tabIndex={0}
        onPointerMove={e => { move(e.clientX); if (onPick) setAim(levelAt(e.clientY, e.pointerType === 'touch')) }} onPointerDown={e => { move(e.clientX); if (onPick) setAim(down.current = levelAt(e.clientY, e.pointerType === 'touch')) }} onPointerLeave={leave} onBlur={leave}
        onClick={onPick ? e => { const v = down.current ?? levelAt(e.clientY, false), b = e.currentTarget.getBoundingClientRect(); if (v) onPick(v.value, { x: e.clientX - b.left, y: e.clientY - b.top, width: b.width }, v.id) } : undefined}
        onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setHover(h => Math.max(0, Math.min(points.length - 1, (h ?? points.length - 1) + (e.key === 'ArrowLeft' ? -1 : 1)))) } }}>
        {g && <svg width={w} height={height} aria-hidden="true">
          {area && <defs>
            <clipPath id={uid + 'u'}><path d={`${g.steps}L${g.box.r} 0L${g.box.l} 0Z`} /></clipPath>
            <clipPath id={uid + 'd'}><path d={`${g.steps}L${g.box.r} ${height}L${g.box.l} ${height}Z`} /></clipPath></defs>}
          {g.ys.map(v => <g key={v}><line className="grid" x1={g.box.l} x2={g.box.r} y1={g.y(v)} y2={g.y(v)} />{(second || past || Math.abs(g.y(v) - g.y(last.value)) > 15 || (sensitive && isPrivate())) && <text className="tick" x={w - 4} y={g.y(v) + 4} textAnchor="end">{sensitive && isPrivate() ? '•••' : axis(v, g.ys)}</text>}</g>)}
          {g.xt.filter(t => t.x < g.box.r - 16).map(t => <text key={t.x} className="tick" x={t.x} y={height - 5}>{t.text}</text>)}
          {second && <path className="second-line" d={g.other} />}
          {area && <><path className="gain-area" clipPath={`url(#${uid}u)`} d={`${g.line}L${g.box.r} ${g.box.b}L${g.box.l} ${g.box.b}Z`} />
            <path className="loss-area" clipPath={`url(#${uid}d)`} d={`${g.line}L${g.box.r} 0L${g.box.l} 0Z`} /><path className="base-line" d={g.steps} /></>}
          {level && <line className="base-line" x1={g.box.l} x2={g.box.r} y1={g.y(level.value)} y2={g.y(level.value)} />}
          {!hasBase && <path className="value-area" d={`${g.line}L${g.box.r} ${g.box.b}L${g.box.l} ${g.box.b}Z`} />}
          <path className="value-line" d={g.line} />
          {inside.map((l, i) => <line key={l.id ?? `${l.name}${i}`} className={`price-line ${l.tone ?? ''} ${l.state ?? ''}${l.on ? ' on' : ''}`} x1={g.box.l} x2={g.box.r} y1={g.y(l.value)} y2={g.y(l.value)} />)}
          {tags.map((t, i) => <text key={t.l.id ?? `${t.l.name}${i}`} className={`price-tag ${t.l.tone ?? ''} ${t.l.state ?? ''}`} x={t.x} y={t.y}>{t.text}</text>)}
          {marks.map((m, i) => { const p = points.filter(q => q.date <= m.date).at(-1); if (!p) return null; const X = g.x(p.date), Y = g.y(p.value); return <path key={i} className={`mark ${m.kind}`} d={m.kind === 'buy' ? `M${X} ${Y - 7}l7 12h-14z` : `M${X} ${Y + 7}l7 -12h-14z`} /> })}
          {!at && !past && <circle className="dot" cx={g.x(last.date)} cy={g.y(last.value)} r={4} />}
          {!second && !past && !(sensitive && isPrivate()) && <g className="now"><rect x={g.box.r + 3} y={g.y(last.value) - 9} width={w - g.box.r - 3} height={18} rx={4} /><text x={w - 4} y={g.y(last.value) + 4} textAnchor="end">{now(last.value, sensitive)}</text></g>}
          {at && <><line className="cross" x1={g.x(at.date)} x2={g.x(at.date)} y1={g.box.t} y2={g.box.b} /><circle className="dot" cx={g.x(at.date)} cy={g.y(at.value)} r={4.5} /></>}
          {aim && aim.value <= g.ys.at(-1)! && aim.value >= g.ys[0]! && <g className="aim"><line x1={g.box.l} x2={g.box.r} y1={g.y(aim.value)} y2={g.y(aim.value)} /><rect x={g.box.r + 3} y={g.y(aim.value) - 9} width={w - g.box.r - 3} height={18} rx={4} /><text x={w - 4} y={g.y(aim.value) + 4} textAnchor="end">{num(aim.value, 2)}</text></g>}
        </svg>}
        {g && aimed?.info && <div className="tip" style={{ left: 12, ...(g.y(aimed.value) > height / 2 ? { top: 'auto', bottom: height - g.y(aimed.value) + 10 } : { top: g.y(aimed.value) + 10 }) }}><b>{aimed.info[0]}</b>{aimed.info.slice(1).map(t => <span key={t}>{t}</span>)}</div>}
        {g && at && !aimed?.info && <div className="tip" style={g.x(at.date) > w / 2 ? { right: w - g.x(at.date) + 12 } : { left: g.x(at.date) + 12 }}>
          <b>{intraday ? `${shortDay(at.date)} ${clock(at.date)} Uhr` : day(at.date)}</b><span>{valueName}: {format(at.value)}</span>{at.base != null && !gain && <><span>{baseName}: {format(at.base)}</span><span>Unterschied: {at.value > at.base ? '+' : ''}{formatDiff(at.value - at.base)}</span></>}
          {marks.filter(m => m.date === at.date).map((m, i) => <span key={i}>{m.text}</span>)}</div>}
      </div>{menu}</div>
      {!intraday && <AsTable head={['Datum', valueName, ...(named ? [baseName!] : [])]} rows={() => monthEnds(points).map(p => [day(p.date), format(p.value), ...(named ? [format(p.base ?? 0)] : [])])} note="Werte je Monatsende" />}
    </figure>)
}
const monthEnds = (p: LinePoint[]) => p.filter((x, i) => p[i + 1]?.date.slice(0, 7) !== x.date.slice(0, 7)).reverse()

function AsTable({ head, rows, note }: { head: string[]; rows: () => string[][]; note?: string }) {
  const [open, setOpen] = useState(false)
  return <details className="as-table" onToggle={e => setOpen(e.currentTarget.open)}><summary>Als Tabelle</summary>{open && <Scroll label="Werte als Tabelle"><table><caption>{note}</caption><thead><tr>{head.map((h, i) => <th key={h} className={i ? 'r' : ''}>{h}</th>)}</tr></thead><tbody>{rows().map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? 'r' : ''}>{c}</td>)}</tr>)}</tbody></table></Scroll>}</details>
}

export interface Bar { key: string; label: string; value: number; detail: ReactNode; row: string[] }
export function BarChart({ bars, label, head, height = 220, sensitive }: { bars: Bar[]; label: string; head: string[]; height?: number; sensitive?: boolean }) {
  const [ref, w] = useWidth(), [hover, setHover] = useState<number | null>(null)
  const ys = ticks(Math.min(0, ...bars.map(b => b.value)), Math.max(0, ...bars.map(b => b.value)), 4)
  const r = w - Math.max(...ys.map(v => axis(v, ys).length)) * 7.2 - 10, b = height - 24
  const y = (v: number) => b - ((v - ys[0]!) / (ys.at(-1)! - ys[0]!)) * (b - 8)
  const slot = r / bars.length, bw = Math.min(28, Math.max(2, slot - Math.max(2, slot * 0.3))), every = Math.ceil(46 / slot)
  return (
    <figure className="chart">
      <div ref={ref} className="plot" style={{ height }} role="img" aria-label={label} tabIndex={0} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)}
        onPointerMove={e => setHover(Math.max(0, Math.min(bars.length - 1, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / slot))))}
        onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setHover(h => Math.max(0, Math.min(bars.length - 1, (h ?? bars.length) + (e.key === 'ArrowLeft' ? -1 : 1)))) } }}>
        {w > 0 && <svg width={w} height={height} aria-hidden="true">
          {ys.map(v => <g key={v}><line className={v === 0 ? 'zero' : 'grid'} x1={0} x2={r} y1={y(v)} y2={y(v)} /><text className="tick" x={w - 2} y={y(v) + 4} textAnchor="end">{sensitive && isPrivate() ? '•••' : axis(v, ys)}</text></g>)}
          {bars.map((d, i) => {
            const x = i * slot + (slot - bw) / 2, h = Math.abs(y(d.value) - y(0)), k = Math.min(4, h, bw / 2), up = d.value >= 0
            return <g key={d.key}>{h > 0 && <path className={`bar ${up ? 'pos' : 'neg'}${hover === i ? ' on' : ''}`} d={up ? `M${x} ${y(0)}v${-h + k}q0 ${-k} ${k} ${-k}h${bw - 2 * k}q${k} 0 ${k} ${k}v${h - k}z` : `M${x} ${y(0)}v${h - k}q0 ${k} ${k} ${k}h${bw - 2 * k}q${k} 0 ${k} ${-k}v${-h + k}z`} />}
              {(bars.length - 1 - i) % every === 0 && <text className="tick" x={Math.max(i * slot + slot / 2, 18)} y={height - 5} textAnchor="middle">{d.label}</text>}</g>
          })}</svg>}
        {hover != null && bars[hover] && <div className="tip" style={hover * slot > w / 2 ? { right: w - hover * slot + 6 } : { left: (hover + 1) * slot + 6 }}>{bars[hover]!.detail}</div>}
      </div>
      <AsTable head={head} rows={() => bars.map(x => x.row).reverse()} />
    </figure>)
}
