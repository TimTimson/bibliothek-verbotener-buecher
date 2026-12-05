// Raster aller Einträge: jedes Buch ein kleines Rechteck im DIN-A-Format (1 : √2), gefärbt nach
// Schlagwort-Cluster. Filter links blenden nicht passende Einträge ab (Positionen bleiben stabil).
// Darunter die Liste der gefilterten Bücher.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useData } from './data.js'
import { Card } from './Card.jsx'
import { ALL_CLUSTERS, inkVar } from './clusters.js'
import { prepareBooks, GROUPINGS, groupingsFor, onBurnList, LABEL, COLOR, ORDER } from './groupings.js'

const nf = new Intl.NumberFormat('de-DE')
const YMIN = 1900, YMAX = 1938
const PAGE = 100
const DIN = Math.SQRT2 // Höhe : Breite

const INFOS = [
  ['desc', 'Beschreibung (Wikipedia)', (b) => !!b.description],
  ['portrait', 'Porträt der Autor*in', (b) => !!b.a?.image_thumb],
  ['pages', 'Seitenzahl', (b) => !!b.pages],
]
const SRC = { ges: 'Gesamtwerk', manual: 'händisch', katalog: 'automatisch: weitere Kataloge', hinweis: 'automatisch: Titel/Autor*in/Verlag' }
const author = (b) => [b.author_first, b.author_last].filter(Boolean).join(' ') || 'ohne Autor*in'

export default function Raster() {
  const data = useData()
  const [years, setYears] = useState([YMIN, YMAX])
  const [noYear, setNoYear] = useState(true)
  const [themes, setThemes] = useState(new Set())
  const [burn, setBurn] = useState('alle')
  const [infos, setInfos] = useState(new Set())
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [sel, setSel] = useState(null)
  const [sort, setSort] = useState('year')
  const [focus, setFocus] = useState(null) // Cluster unter dem Mauszeiger in der Legende
  const [groupBy, setGroupBy] = useState('theme')

  // Alle Bücher, sortiert nach Cluster (Legendenreihenfolge), dann Erscheinungsjahr
  const B = useMemo(() => (data ? prepareBooks(data) : []), [data])

  const counts = useMemo(() => {
    const m = new Map()
    for (const b of B) m.set(b.cl, (m.get(b.cl) ?? 0) + 1)
    return m
  }, [B])

  const match = useMemo(() => {
    const ql = q.trim().toLowerCase()
    const full = years[0] === YMIN && years[1] === YMAX
    return (b) => {
      // Jahre außerhalb 1900–1938 zählen nur mit, solange der volle Zeitraum gewählt ist
      const yearOk = b.pub_year == null ? noYear
        : (b.pub_year >= years[0] && b.pub_year <= years[1]) || (full && (b.pub_year < YMIN || b.pub_year > YMAX))
      if (!yearOk) return false
      if (themes.size && !themes.has(b.cl)) return false
      if (burn === 'ja' && !onBurnList(b)) return false
      if (burn === 'nein' && onBurnList(b)) return false
      for (const [k, , test] of INFOS) if (infos.has(k) && !test(b)) return false
      if (ql.length >= 2 && !`${b.title} ${b.author_first ?? ''} ${b.author_last ?? ''} ${b.publisher ?? ''} ${(b.schlagwoerter ?? []).join(' ')}`.toLowerCase().includes(ql)) return false
      return true
    }
  }, [years, noYear, themes, burn, infos, q])
  const filtered = useMemo(() => B.filter(match), [B, match])
  const groups = useMemo(() => GROUPINGS[groupBy][1](B).filter((g) => g.books.length), [B, groupBy])
  const active = filtered.length < B.length

  const SORTS = {
    year: (a, b) => (a.pub_year ?? 9999) - (b.pub_year ?? 9999) || (a.author_last ?? '~').localeCompare(b.author_last ?? '~', 'de'),
    author: (a, b) => (a.author_last ?? '~').localeCompare(b.author_last ?? '~', 'de') || a.title.localeCompare(b.title, 'de'),
    title: (a, b) => a.title.localeCompare(b.title, 'de'),
    cluster: (a, b) => ORDER.get(a.cl) - ORDER.get(b.cl) || SORTS.year(a, b),
    burn: (a, b) => onBurnList(b) - onBurnList(a) || SORTS.year(a, b),
  }
  const list = useMemo(() => filtered.slice().sort(SORTS[sort]), [filtered, sort]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setShown(PAGE), [list])

  if (!data) return <div className="loading">Daten werden geladen …</div>
  const toggle = (set, setter, k) => { const s = new Set(set); s.has(k) ? s.delete(k) : s.add(k); setter(s) }
  const reset = () => { setYears([YMIN, YMAX]); setNoYear(true); setThemes(new Set()); setBurn('alle'); setInfos(new Set()); setQ('') }

  return (
    <div className="mapview">
      <aside className="filters">
        <section>
          <h4>Erscheinungsjahr(e)</h4>
          <div className="years"><span>{years[0]}</span>–<span>{years[1]}</span></div>
          <div className="range2">
            <input type="range" min={YMIN} max={YMAX} value={years[0]} aria-label="Erscheinungsjahr von"
              onChange={(e) => setYears([Math.min(+e.target.value, years[1]), years[1]])} />
            <input type="range" min={YMIN} max={YMAX} value={years[1]} aria-label="Erscheinungsjahr bis"
              onChange={(e) => setYears([years[0], Math.max(+e.target.value, years[0])])} />
          </div>
          <label className="check"><input type="checkbox" checked={noYear} onChange={(e) => setNoYear(e.target.checked)} /> ohne Jahresangabe einschließen</label>
        </section>

        <section>
          <h4>Themen (Schlagwort-Cluster)</h4>
          {ALL_CLUSTERS.map(([k, label]) => (
            <label key={k} className="check theme" onMouseEnter={() => setFocus(k)} onMouseLeave={() => setFocus(null)}>
              <input type="checkbox" checked={themes.has(k)} onChange={() => toggle(themes, setThemes, k)} />
              <Swatch k={k} />
              <span className="grow">{label}</span><span className="count">{nf.format(counts.get(k) ?? 0)}</span>
            </label>
          ))}
          <p className="hint">Gruppiert aus den Schlagwörtern der Bibliothekskataloge (DNB/K10plus), ergänzt um weitere Kataloge, automatische Hinweise und händische Zuordnungen. Siehe METHODIK 3.13.</p>
          <p className="hint"><a href="#zuordnen">Werke ohne Thema händisch zuordnen →</a> ({nf.format(B.filter((b) => !b.manual && b.cl === 'rest').length)} offen)</p>
        </section>

        <section>
          <h4>Verbrennung</h4>
          {[['alle', 'alle Einträge'], ['ja', 'auf den Schwarzen Listen 1933'], ['nein', 'nicht auf den Listen']].map(([k, label]) => (
            <label key={k} className="check"><input type="radio" name="burn" checked={burn === k} onChange={() => setBurn(k)} /> {label}</label>
          ))}
        </section>

        <section>
          <h4>Infos enthalten</h4>
          {INFOS.map(([k, label]) => (
            <label key={k} className="check"><input type="checkbox" checked={infos.has(k)} onChange={() => toggle(infos, setInfos, k)} /> {label}</label>
          ))}
        </section>

        <section>
          <h4>Suche</h4>
          <input className="search" placeholder="Titel, Autor*in, Schlagwort …" value={q} onChange={(e) => setQ(e.target.value)} />
        </section>
        <button className="linkbtn" onClick={reset}>Alle Filter zurücksetzen</button>
      </aside>

      <main className="mapmain">
        <div className="groupby" role="radiogroup" aria-label="Rechtecke gruppieren nach">
          <span>Gruppieren nach</span>
          {groupingsFor('raster').map(([k, [label]]) => (
            <button key={k} role="radio" aria-checked={groupBy === k} className={groupBy === k ? 'on' : ''} onClick={() => setGroupBy(k)}>{label}</button>
          ))}
        </div>
        <Grid groups={groups} match={active ? match : null} focus={focus} onPick={setSel} />
        <p className="map-note">
          Jedes Rechteck ist ein Eintrag der Verbotsliste (Format DIN A hochkant), innerhalb jeder Gruppe geordnet nach Thema und Erscheinungsjahr.
          {' '}<span className="key-dot" /> = auf den Schwarzen Listen 1933.
          {active && ` ${nf.format(filtered.length)} von ${nf.format(B.length)} Einträgen entsprechen den Filtern.`}
          {' '}Klick auf ein Rechteck öffnet die Karteikarte.
        </p>

        <div className="list-head">
          <b>{nf.format(list.length)} {list.length === 1 ? 'Buch' : 'Bücher'}</b>
          <label className="sortby">Sortieren nach
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="year">Erscheinungsjahr</option>
              <option value="cluster">Thema</option>
              <option value="author">Autor*in</option>
              <option value="title">Titel</option>
              <option value="burn">Bücherverbrennung zuerst</option>
            </select>
          </label>
        </div>
        <div className="list-cols"><span>Thema · Autor*in</span><span>Teil der Bücherverbrennungen · Titel</span></div>
        {list.length === 0 && <p className="empty">Keine Bücher mit den gewählten Filtern.</p>}
        <ol className="booklist">
          {list.slice(0, shown).map((b) => (
            <li key={b.id}>
              <button className="bookrow" style={{ '--tc': COLOR.get(b.cl) }} onClick={() => setSel(b.id)}>
                <span className="who">
                  <b>{author(b)}</b>
                  <small>{LABEL.get(b.cl)} · {[b.place_name ?? b.place, b.year_raw].filter(Boolean).join(' · ') || '–'}</small>
                </span>
                <span className="what">
                  {onBurnList(b) && <span className="burn-dot" title="Auf den Schwarzen Listen 1933 (Bücherverbrennung)" aria-label="Teil der Bücherverbrennungen" />}
                  <b>{b.title}</b>
                </span>
              </button>
            </li>
          ))}
        </ol>
        {shown < list.length && <button className="more" onClick={() => setShown(shown + PAGE)}>Weitere {nf.format(Math.min(PAGE, list.length - shown))} anzeigen</button>}
      </main>

      {sel != null && <Card b={B.find((b) => b.id === sel)} onClose={() => setSel(null)} />}
    </div>
  )
}

function Swatch({ k }) {
  const c = COLOR.get(k)
  return <span className="swatch" style={{ background: c, borderColor: c }} />
}

// ---------------------------------------------------------------------------------------------
// Raster (Canvas). Rechteckgröße so gewählt, dass alle Einträge in den sichtbaren Bereich passen.
// ---------------------------------------------------------------------------------------------
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
const resolve = (c) => (c.startsWith('var(') ? cssVar(c.slice(4, -1)) : c)

// Layout: jede Gruppe ein Band (Beschriftung links, Rechtecke rechts, zeilenweise umbrochen).
// Gesucht ist die größte Rechteckbreite, bei der alle Gruppen in W × Hmax passen.
const GAP_GROUP = 10, LINE = 16
function fitGroups(sizes, W, Hmax) {
  const labelled = sizes.length > 1
  const LW = labelled ? (W < 640 ? 0 : Math.min(220, Math.round(W * 0.2))) : 0
  const stacked = labelled && LW === 0 // schmal: Beschriftung über der Gruppe
  const Wc = W - LW
  const layout = (w) => {
    const g = Math.max(1, Math.round(w * 0.22)), h = w * DIN, cols = Math.max(1, Math.floor((Wc + g) / (w + g)))
    let y = 0
    const bands = sizes.map((n) => {
      const rows = Math.ceil(n / cols), gridH = rows * (h + g) - g
      const top = y, gy = y + (stacked ? LINE + 2 : 0)
      const bh = stacked ? LINE + 2 + gridH : Math.max(labelled ? LINE * 2 : 0, gridH)
      y += bh + GAP_GROUP
      return { top, gy, rows, bh }
    })
    return { w, h, g, cols, LW, stacked, bands, H: Math.ceil(y - GAP_GROUP) }
  }
  // Mindestgröße, damit Rechtecke bei vielen Gruppen erkennbar bleiben (dann wird das Raster länger)
  const minW = labelled ? 6 : 3
  for (let w = 24; w > minW; w -= 0.25) { const L = layout(w); if (L.H <= Hmax) return L }
  return layout(minW)
}

function Grid({ groups, match, focus, onPick }) {
  const wrap = useRef(null), cv = useRef(null)
  const [size, setSize] = useState(null)
  const [theme, setTheme] = useState(0)
  const [hover, setHover] = useState(null) // { gi, i, x, y }

  useEffect(() => {
    const measure = () => setSize({ W: wrap.current.clientWidth, Hmax: Math.max(320, Math.min(720, window.innerHeight - 260)) })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(wrap.current)
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onTheme = () => setTheme((t) => t + 1)
    mq.addEventListener('change', onTheme)
    import.meta.hot?.on('vite:afterUpdate', onTheme) // Dev: Farben nach Änderung der CSS neu lesen
    return () => { ro.disconnect(); mq.removeEventListener('change', onTheme); import.meta.hot?.off?.('vite:afterUpdate', onTheme) }
  }, [])
  useEffect(() => setHover(null), [groups])

  // innerhalb jeder Gruppe nach Thema, dann Jahr (die Bücher kommen bereits so sortiert)
  const L = useMemo(() => (size ? fitGroups(groups.map((g) => g.books.length), size.W, size.Hmax) : null), [groups, size])
  const posOf = (gi, i) => ({ x: L.LW + (i % L.cols) * (L.w + L.g), y: L.bands[gi].gy + Math.floor(i / L.cols) * (L.h + L.g) })

  useEffect(() => {
    if (!L || !cv.current) return
    const dpr = window.devicePixelRatio || 1, c = cv.current, ctx = c.getContext('2d')
    const Wpx = size.W
    c.width = Wpx * dpr; c.height = L.H * dpr
    c.style.width = Wpx + 'px'; c.style.height = L.H + 'px'
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, Wpx, L.H)
    const colors = new Map([...COLOR].map(([k, v]) => [k, resolve(v)]))
    const inks = new Map([...COLOR].map(([k]) => [k, resolve(inkVar(k))]))
    const ink = cssVar('--text-primary'), ink2 = cssVar('--text-secondary'), surface = cssVar('--surface-1'), rule = cssVar('--border')
    const r = Math.max(1, L.w * 0.2)
    const font = getComputedStyle(document.body).fontFamily
    groups.forEach((grp, gi) => {
      const band = L.bands[gi]
      if (grp.label) {
        // Beschriftung: Name + Anzahl (bei Filter: passende / alle)
        const hits = match ? grp.books.filter(match).length : null
        const count = hits == null ? nf.format(grp.books.length) : `${nf.format(hits)} von ${nf.format(grp.books.length)}`
        ctx.textBaseline = 'top'; ctx.globalAlpha = 1
        if (gi > 0) { ctx.fillStyle = rule; ctx.fillRect(0, band.top - GAP_GROUP / 2, Wpx, 1) }
        const maxW = L.stacked ? Wpx : L.LW - 12
        ctx.font = `600 12.5px ${font}`; ctx.fillStyle = ink
        let label = grp.label
        while (ctx.measureText(label).width > maxW && label.length > 4) label = label.slice(0, -2) + '…'
        if (L.stacked) {
          ctx.fillText(label, 0, band.top)
          ctx.font = `12px ${font}`; ctx.fillStyle = ink2
          ctx.fillText(count, ctx.measureText(label).width + 8, band.top)
        } else {
          ctx.fillText(label, 0, band.top)
          ctx.font = `12px ${font}`; ctx.fillStyle = ink2
          ctx.fillText(count, 0, band.top + LINE)
        }
      }
      grp.books.forEach((b, i) => {
        const { x, y } = posOf(gi, i)
        const dim = (match && !match(b)) || (focus && focus !== b.cl)
        ctx.globalAlpha = dim ? 0.12 : 1
        ctx.fillStyle = colors.get(b.cl); ctx.fillRect(x, y, L.w, L.h)
        if (onBurnList(b)) {
          ctx.fillStyle = inks.get(b.cl)
          ctx.beginPath(); ctx.arc(x + L.w / 2, y + L.h / 2, r, 0, Math.PI * 2); ctx.fill()
        }
      })
    })
    ctx.globalAlpha = 1
    if (hover) {
      const { x, y } = posOf(hover.gi, hover.i)
      ctx.strokeStyle = surface; ctx.lineWidth = 3; ctx.strokeRect(x - 1.5, y - 1.5, L.w + 3, L.h + 3)
      ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.strokeRect(x - 1.5, y - 1.5, L.w + 3, L.h + 3)
    }
  }, [groups, L, size, match, focus, hover, theme]) // eslint-disable-line react-hooks/exhaustive-deps

  const hit = (e) => {
    const rect = cv.current.getBoundingClientRect(), mx = e.clientX - rect.left, my = e.clientY - rect.top
    const gi = L.bands.findIndex((b) => my >= b.gy && my < b.gy + b.rows * (L.h + L.g))
    if (gi < 0) return null
    const col = Math.floor((mx - L.LW) / (L.w + L.g)), row = Math.floor((my - L.bands[gi].gy) / (L.h + L.g))
    const i = row * L.cols + col
    return col >= 0 && col < L.cols && i < groups[gi].books.length ? { gi, i, x: mx, y: my } : null
  }
  const hb = hover && groups[hover.gi]?.books[hover.i]

  return (
    <div ref={wrap} className="raster">
      {L && (
        <canvas ref={cv} role="img" aria-label={`Raster aller Einträge in ${groups.length} Gruppen, gefärbt nach Schlagwort-Cluster`}
          onMouseMove={(e) => setHover(hit(e))} onMouseLeave={() => setHover(null)}
          onClick={(e) => { const h = hit(e); if (h) onPick(groups[h.gi].books[h.i].id) }}
          style={{ cursor: hover ? 'pointer' : 'default' }} />
      )}
      {hb && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, size.W - 250), top: hover.y + 14 }}>
          <div className="tip-title">{hb.title}</div>
          <div className="tip-row">{author(hb)}{hb.pub_year ? ` · ${hb.pub_year}` : ''}</div>
          <div className="tip-row"><Swatch k={hb.cl} /> {LABEL.get(hb.cl)}{SRC[hb.src] ? ` (${SRC[hb.src]})` : ''}</div>
          {groups[hover.gi].label && <div className="tip-sub">Gruppe: {groups[hover.gi].label}</div>}
          {hb.schlagwoerter?.length > 0 && <div className="tip-sub">{hb.schlagwoerter.slice(0, 8).join(' · ')}</div>}
          {onBurnList(hb) && <div className="tip-sub"><b>Auf den Schwarzen Listen 1933</b></div>}
        </div>
      )}
    </div>
  )
}
