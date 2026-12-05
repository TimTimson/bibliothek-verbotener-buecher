// Kleine, wiederverwendbare SVG-Charts (d3 nur für Skalen/Formen).
import { useMemo, useRef, useState, useLayoutEffect } from 'react'
import * as d3 from 'd3'

const fmt = new Intl.NumberFormat('de-DE')
export const n = (v) => fmt.format(v)
export const pct = (v) => `${(v * 100).toLocaleString('de-DE', { maximumFractionDigits: 0 })} %`

function useWidth() {
  const ref = useRef(null)
  const [w, setW] = useState(600)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

function Tooltip({ tip }) {
  if (!tip) return null
  return (
    <div className="tip" style={{ left: tip.x, top: tip.y }}>
      {tip.content}
    </div>
  )
}

/** Mehrere Linien über Jahre mit Crosshair-Tooltip. series: [{key,label,color,values:Map(year→n)}] */
export function LineChart({ series, years, height = 280, yLabel = 'Titel' }) {
  const [ref, width] = useWidth()
  const [hover, setHover] = useState(null)
  const m = { t: 16, r: 96, b: 28, l: 44 }
  const x = d3.scaleLinear().domain(d3.extent(years)).range([m.l, width - m.r])
  const ymax = d3.max(series, (s) => d3.max(years, (yr) => s.values.get(yr) ?? 0)) || 1
  const y = d3.scaleLinear().domain([0, ymax]).nice().range([height - m.b, m.t])
  const line = d3.line().x((d) => x(d[0])).y((d) => y(d[1])).curve(d3.curveMonotoneX)
  const xTicks = x.ticks(Math.min(10, Math.floor(width / 70))).filter(Number.isInteger)

  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const yr = Math.round(x.invert(e.clientX - r.left))
    if (yr < years[0] || yr > years[years.length - 1]) return setHover(null)
    setHover(yr)
  }
  const lastY = years[years.length - 1]
  return (
    <div ref={ref} className="chart">
      <svg width={width} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {y.ticks(5).map((t) => (
          <g key={t}>
            <line className="grid" x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} />
            <text className="tick" x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end">{n(t)}</text>
          </g>
        ))}
        <line className="axis" x1={m.l} x2={width - m.r} y1={y(0)} y2={y(0)} />
        {xTicks.map((t) => (
          <text key={t} className="tick" x={x(t)} y={height - 8} textAnchor="middle">{t}</text>
        ))}
        <text className="tick" x={m.l} y={10}>{yLabel}</text>
        {series.map((s) => (
          <path key={s.key} d={line(years.map((yr) => [yr, s.values.get(yr) ?? 0]))}
            fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {series.map((s) => (
          <g key={s.key + 'end'}>
            <circle cx={x(lastY)} cy={y(s.values.get(lastY) ?? 0)} r={4} fill={s.color} className="ring" />
          </g>
        ))}
        {/* Direktlabels am Ende, bei Kollision per Leader-Line versetzt */}
        {(() => {
          const ends = series.map((s) => ({ s, y0: y(s.values.get(lastY) ?? 0) })).sort((a, b) => a.y0 - b.y0)
          let prev = -Infinity
          return ends.map(({ s, y0 }) => {
            const ly = Math.max(y0, prev + 14); prev = ly
            return (
              <g key={s.key + 'lbl'}>
                {Math.abs(ly - y0) > 2 && <line className="leader" x1={x(lastY) + 6} x2={x(lastY) + 12} y1={y0} y2={ly} />}
                <text className="dlabel" x={x(lastY) + 14} y={ly} dy="0.32em">{s.label}</text>
              </g>
            )
          })
        })()}
        {hover != null && (
          <g>
            <line className="crosshair" x1={x(hover)} x2={x(hover)} y1={m.t} y2={height - m.b} />
            {series.map((s) => (
              <circle key={s.key} cx={x(hover)} cy={y(s.values.get(hover) ?? 0)} r={4} fill={s.color} className="ring" />
            ))}
          </g>
        )}
      </svg>
      <Tooltip tip={hover != null && {
        x: Math.min(x(hover) + 12, width - 170), y: m.t,
        content: (
          <>
            <div className="tip-title">{hover}</div>
            {series.map((s) => (
              <div key={s.key} className="tip-row">
                <span className="key" style={{ background: s.color }} />{s.label}<b>{n(s.values.get(hover) ?? 0)}</b>
              </div>
            ))}
          </>
        ),
      }} />
    </div>
  )
}

/** Horizontale Balkenliste. data: [{label, value, sub?}] */
export function BarList({ data, color = 'var(--series-1)', unit = '', max }) {
  const [tip, setTip] = useState(null)
  const vmax = max ?? d3.max(data, (d) => d.value) ?? 1
  return (
    <div className="barlist" onMouseLeave={() => setTip(null)}>
      {data.map((d) => (
        <div key={d.label} className="barrow"
          onMouseMove={(e) => {
            const r = e.currentTarget.parentElement.getBoundingClientRect()
            setTip({ x: Math.min(e.clientX - r.left + 12, r.width - 220), y: e.clientY - r.top + 12, d })
          }}>
          <div className="barlabel" title={d.label}>{d.label}</div>
          <div className="bartrack">
            <div className="bar" style={{ width: `${(d.value / vmax) * 100}%`, background: d.color ?? color }} />
            <span className="barval">{n(d.value)}{unit}</span>
          </div>
        </div>
      ))}
      <Tooltip tip={tip && {
        x: tip.x, y: tip.y,
        content: (<><div className="tip-title">{tip.d.label}</div><div className="tip-row">{n(tip.d.value)} {tip.d.unitLong ?? ''}</div>{tip.d.sub && <div className="tip-sub">{tip.d.sub}</div>}</>),
      }} />
    </div>
  )
}

/** Säulen-Histogramm über Jahre. bins: [{x0, x1, value}]; band: [from,to] hervorgehobener Zeitraum */
export function Histogram({ bins, height = 220, color = 'var(--series-1)', band, bandLabel, unitLong = 'Personen' }) {
  const [ref, width] = useWidth()
  const [hi, setHi] = useState(null)
  const m = { t: 16, r: 12, b: 28, l: 40 }
  const x = d3.scaleLinear().domain([bins[0].x0, bins[bins.length - 1].x1]).range([m.l, width - m.r])
  const y = d3.scaleLinear().domain([0, d3.max(bins, (b) => b.value) || 1]).nice().range([height - m.b, m.t])
  const bw = Math.max(1, Math.min(24, x(bins[0].x1) - x(bins[0].x0) - 2))
  const r = Math.min(4, bw / 2)
  const col = (b) => {
    const cx = (x(b.x0) + x(b.x1)) / 2, top = y(b.value), base = y(0)
    if (b.value === 0) return ''
    const h = base - top, rr = Math.min(r, h)
    return `M${cx - bw / 2},${base}V${top + rr}Q${cx - bw / 2},${top} ${cx - bw / 2 + rr},${top}H${cx + bw / 2 - rr}Q${cx + bw / 2},${top} ${cx + bw / 2},${top + rr}V${base}Z`
  }
  return (
    <div ref={ref} className="chart">
      <svg width={width} height={height} onMouseLeave={() => setHi(null)}>
        {band && (
          <g>
            <rect className="band" x={x(band[0])} width={x(band[1]) - x(band[0])} y={m.t} height={height - m.b - m.t} />
            <text className="tick" x={x(band[0]) + 4} y={m.t + 10}>{bandLabel}</text>
          </g>
        )}
        {y.ticks(4).map((t) => (
          <g key={t}>
            <line className="grid" x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} />
            <text className="tick" x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end">{n(t)}</text>
          </g>
        ))}
        {bins.map((b) => (
          <g key={b.x0} onMouseEnter={() => setHi(b)}>
            <rect x={x(b.x0)} width={x(b.x1) - x(b.x0)} y={m.t} height={height - m.b - m.t} fill="transparent" />
            <path d={col(b)} fill={color} opacity={hi && hi !== b ? 0.55 : 1} />
          </g>
        ))}
        <line className="axis" x1={m.l} x2={width - m.r} y1={y(0)} y2={y(0)} />
        {x.ticks(Math.min(10, Math.floor(width / 60))).filter(Number.isInteger).map((t) => (
          <text key={t} className="tick" x={x(t)} y={height - 8} textAnchor="middle">{t}</text>
        ))}
      </svg>
      <Tooltip tip={hi && {
        x: Math.min(x(hi.x1) + 8, width - 160), y: m.t,
        content: (<><div className="tip-title">{hi.x1 - hi.x0 === 1 ? hi.x0 : `${hi.x0}–${hi.x1 - 1}`}</div><div className="tip-row">{n(hi.value)} {unitLong}</div></>),
      }} />
    </div>
  )
}

/** Hoher Segmentbalken (ein Ganzes, aufgeteilt). parts: [{key,label,value,color,ink}] */
export function SegBar({ parts, unitLong }) {
  const [tip, setTip] = useState(null)
  const total = d3.sum(parts, (p) => p.value) || 1
  return (
    <div className="segwrap" onMouseLeave={() => setTip(null)}>
      <div className="segbar" role="img"
        aria-label={parts.map((p) => `${p.label}: ${n(p.value)} (${pct(p.value / total)})`).join(', ')}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <div key={p.key} className="seg" style={{ flex: p.value, background: p.color, color: p.ink ?? '#fff' }}
            onMouseMove={(e) => {
              const r = e.currentTarget.parentElement.getBoundingClientRect()
              setTip({ x: Math.min(e.clientX - r.left + 10, r.width - 200), y: 36, p })
            }}>
            {p.value / total > 0.07 && <span>{pct(p.value / total)}</span>}
          </div>
        ))}
      </div>
      <div className="legend">
        {parts.map((p) => (
          <span key={p.key}><span className="key" style={{ background: p.color }} />{p.label} · {n(p.value)}</span>
        ))}
      </div>
      <Tooltip tip={tip && {
        x: tip.x, y: tip.y,
        content: (<><div className="tip-title">{tip.p.label}</div><div className="tip-row">{n(tip.p.value)} {unitLong} · {pct(tip.p.value / total)}</div></>),
      }} />
    </div>
  )
}

export function useCount(arr, keyFn) {
  return useMemo(() => {
    const m = new Map()
    for (const d of arr) for (const k of [].concat(keyFn(d) ?? [])) if (k != null && k !== '') m.set(k, (m.get(k) ?? 0) + 1)
    return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
  }, [arr, keyFn])
}
