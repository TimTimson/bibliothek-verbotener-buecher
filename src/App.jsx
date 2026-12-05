import { useEffect, useMemo, useState } from 'react'
import * as d3 from 'd3'
import { LineChart, BarList, Histogram, SegBar, useCount, n, pct } from './charts.jsx'
import { useData } from './data.js'

// Geschlecht: feste Slots (nicht nach Rang). Frauen = Slot 1, Männer = Slot 2, unbekannt = neutral.
const G = {
  weiblich: { label: 'Frauen', color: 'var(--series-1)' },
  männlich: { label: 'Männer', color: 'var(--series-2)' },
  unbekannt: { label: 'Unbekannt / ohne Autor', color: 'var(--neutral)' },
}
// Einordnung des Sterbeorts (aus der Pipeline: death_context). Feste Slots 1–3.
const CTX = {
  Heimat: { label: 'Heimat', long: 'im Geburtsland oder in Deutschland/Österreich', color: 'var(--series-1)' },
  'Exil/Ausland': { label: 'Exil / Ausland', long: 'außerhalb des Geburtslands und des deutschsprachigen Raums', color: 'var(--series-2)' },
  'Lager/Haft': { label: 'Lager / Haft / Ghetto', long: 'KZ, Vernichtungslager, Ghetto, Gefängnis (1933–1945)', color: 'var(--series-3)' },
}
const CTX_KEYS = Object.keys(CTX)
const YEARS = d3.range(1900, 1939)
const NS_ERA = [1933, 1946]

const useStable = (fn) => useMemo(() => fn, []) // eslint-disable-line react-hooks/exhaustive-deps

export default function App() {
  const [books, setBooks] = useState(null)
  const [authors, setAuthors] = useState(null)
  const [minConf, setMinConf] = useState('mittel')
  const [split, setSplit] = useState(true)
  const [q, setQ] = useState('')

  const data = useData()
  useEffect(() => { if (data) { setBooks(data.books); setAuthors(data.authors) } }, [data])

  // Nur Zuordnungen ab gewählter Sicherheit gelten als "bekannt"
  const okConf = useMemo(() => (minConf === 'hoch' ? ['hoch'] : minConf === 'mittel' ? ['hoch', 'mittel'] : ['hoch', 'mittel', 'niedrig']), [minConf])
  const A = useMemo(() => (authors ?? []).map((a) => okConf.includes(a.match_confidence) ? a : {
    ...a, gender: null, birth_year: null, death_year: null, birth_place: null, death_place: null,
    cause_of_death: [], manner_of_death: [], occupations: [], citizenship: [], bio: null, age_at_death: null, matched: false,
    image_thumb: null, death_context: null,
  }).map((a) => ({ ...a, matched: a.matched ?? true })), [authors, okConf])
  const aByKey = useMemo(() => new Map(A.map((a) => [a.author_key, a])), [A])
  const B = useMemo(() => (books ?? []).map((b) => ({ ...b, a: aByKey.get(b.author_key), g: aByKey.get(b.author_key)?.gender ?? 'unbekannt' })), [books, aByKey])
  // Eine Person je person_id – Pseudonyme und Schreibvarianten werden zusammengeführt
  const persons = useMemo(() => {
    const m = new Map()
    for (const a of A) { const id = a.matched ? a.person_id : `name:${a.author_key}`; if (!m.has(id)) m.set(id, a) }
    return [...m.values()]
  }, [A])
  const matched = useMemo(() => persons.filter((a) => a.matched && a.match_confidence), [persons])
  // Titelbezogene Auswertungen ohne Gesamtwerk-Verbote („Sämtliche Schriften“ sind keine Bücher)
  const T = useMemo(() => B.filter((b) => b.ban_scope !== 'Gesamtwerk'), [B])

  const occFn = useStable((a) => a.occupations)
  const deathPlaceFn = useStable((a) => a.death_place)
  const birthPlaceFn = useStable((a) => a.birth_place)
  const placeFn = useStable((b) => b.place && b.place !== 'o. O.' ? b.place : null)
  const pubFn = useStable((b) => b.publisher)
  const mannerFn = useStable((a) => [...a.manner_of_death, ...a.cause_of_death])
  const occupations = useCount(matched, occFn)
  const exileCountryFn = useStable((a) => (a.death_context === 'Exil/Ausland' ? a.death_country_today : null))
  const campFn = useStable((a) => (a.death_context === 'Lager/Haft' ? a.death_place : null))
  const exileCountries = useCount(matched, exileCountryFn)
  const campPlaces = useCount(matched, campFn)
  // Sterbeorte, eingefärbt nach überwiegender Kategorie
  const deathPlaces = useMemo(() => {
    const m = new Map()
    for (const a of matched) {
      if (!a.death_place) continue
      const e = m.get(a.death_place) ?? { label: a.death_place, value: 0, ctx: {} }
      e.value++
      const k = a.death_context ?? 'unbekannt'
      e.ctx[k] = (e.ctx[k] ?? 0) + 1
      m.set(a.death_place, e)
    }
    return [...m.values()].sort((a, b) => b.value - a.value).map((e) => {
      const top = Object.entries(e.ctx).sort((a, b) => b[1] - a[1])[0][0]
      return {
        ...e, color: CTX[top]?.color ?? 'var(--neutral)', unitLong: 'Autor*innen',
        sub: Object.entries(e.ctx).map(([k, v]) => `${CTX[k]?.label ?? 'nicht einzuordnen'}: ${v}`).join(' · '),
      }
    })
  }, [matched])
  const birthPlaces = useCount(matched, birthPlaceFn)
  const places = useCount(T, placeFn)
  const publishers = useCount(T, pubFn)
  const manners = useCount(matched, mannerFn)
  const sgFn = useStable((b) => b.sachgruppe)
  // allgemeine Form-/Sprachschlagwörter aus Schlagwortketten ausblenden (bleiben in den Daten)
  const GENERIC = new Set(['Literatur', 'Prosa', 'Deutsch', 'Deutschland', 'Geschichte', 'Lyrik', 'Drama'])
  const subjFn = useStable((b) => b.schlagwoerter?.filter((x) => !GENERIC.has(x)))
  const sachgruppen = useCount(T, sgFn)
  const subjects = useCount(T, subjFn)

  if (!books) return <div className="loading">Daten werden geladen …</div>

  // Kennzahlen
  const withAuthor = B.filter((b) => b.author_key)
  const gAuthors = d3.rollup(persons, (v) => v.length, (a) => a.gender ?? 'unbekannt')
  const gBooks = d3.rollup(T, (v) => v.length, (b) => b.g)
  const scope = d3.rollup(B, (v) => v.length, (b) => b.ban_scope)
  const known = (gAuthors.get('weiblich') ?? 0) + (gAuthors.get('männlich') ?? 0)

  // Linienchart: Titel je Erscheinungsjahr
  const series = split
    ? ['weiblich', 'männlich', 'unbekannt'].map((k) => ({
      key: k, label: G[k].label.split(' ')[0], color: G[k].color,
      values: d3.rollup(T.filter((b) => b.g === k), (v) => v.length, (b) => b.pub_year),
    }))
    : [{ key: 'all', label: 'Alle Titel', color: 'var(--series-1)', values: d3.rollup(T, (v) => v.length, (b) => b.pub_year) }]
  const outside = T.filter((b) => !b.pub_year || b.pub_year < YEARS[0] || b.pub_year > YEARS.at(-1)).length

  // Frauenanteil je Jahr (nur bekanntes Geschlecht)
  const shareW = new Map(YEARS.map((yr) => {
    const v = T.filter((b) => b.pub_year === yr && (b.g === 'weiblich' || b.g === 'männlich'))
    return [yr, v.length >= 10 ? Math.round((v.filter((b) => b.g === 'weiblich').length / v.length) * 1000) / 10 : 0]
  }))

  const bins = (vals, from, to, step = 1) =>
    d3.range(from, to, step).map((x0) => ({ x0, x1: x0 + step, value: vals.filter((v) => v >= x0 && v < x0 + step).length }))
  const birthYears = matched.map((a) => a.birth_year).filter(Boolean)
  const deathYears = matched.map((a) => a.death_year).filter(Boolean)
  const diedInEra = deathYears.filter((y) => y >= 1933 && y <= 1945).length

  const ql = q.trim().toLowerCase()
  const rows = (ql ? B.filter((b) => `${b.title} ${b.title_original} ${b.author_first ?? ''} ${b.author_last ?? ''} ${b.publisher ?? ''}`.toLowerCase().includes(ql)) : B.filter((b) => b.description))
    .slice(0, 60)

  return (
    <div className="page">
      <header>
        <p className="kicker">Exploration · Open Data Berlin</p>
        <h1>Verbannte Bücher</h1>
        <p className="lede">
          Die „Liste der schädlichen und unerwünschten Schriften“ (1938) im Datensatz von daten.berlin.de –
          angereichert mit Wikidata, der Gemeinsamen Normdatei (GND) und der deutschen Wikipedia.
        </p>
        <div className="controls">
          <label>Zuordnungs­sicherheit mindestens
            <select value={minConf} onChange={(e) => setMinConf(e.target.value)}>
              <option value="hoch">hoch</option>
              <option value="mittel">mittel</option>
              <option value="niedrig">niedrig (alle Treffer)</option>
            </select>
          </label>
        </div>
      </header>

      <section className="tiles">
        <Tile label="Einträge" value={n(B.length)} sub={`${n(scope.get('Einzeltitel') ?? 0)} Einzeltitel · ${n(scope.get('Gesamtwerk') ?? 0)} Gesamtwerk-Verbote · ${n(withAuthor.length)} mit Autor*in`} />
        <Tile label="Autor*innen" value={n(persons.length)} sub={`${n(matched.length)} in Wikidata/GND gefunden (${pct(matched.length / persons.length)}) · ${n(A.length)} Namensschreibungen`} />
        <Tile label="Frauenanteil" value={known ? pct((gAuthors.get('weiblich') ?? 0) / known) : '–'} sub={`unter ${n(known)} Autor*innen mit bekanntem Geschlecht`} />
        <Tile label="Gestorben 1933–1945" value={n(diedInEra)} sub={`von ${n(deathYears.length)} mit bekanntem Sterbejahr`} />
      </section>

      <section className="card wide">
        <h2>Was wurde verboten?</h2>
        <p className="sub">Umfang des Verbots je Eintrag der Liste. „Gesamtwerk“ steht für alle Schriften einer Person („Sämtliche Schriften“) – diese Einträge sind keine einzelnen Bücher und fehlen in den titelbezogenen Charts. {n(B.filter((b) => b.camouflage).length)} Einträge sind als Tarnschrift vermerkt.</p>
        <SegBar unitLong="Einträge" parts={[
          { key: 'e', label: 'Einzeltitel (diese Ausgabe)', value: scope.get('Einzeltitel') ?? 0, color: 'var(--series-1)' },
          { key: 's', label: 'Einzeltitel, sämtliche Ausgaben', value: scope.get('Sämtliche Ausgaben') ?? 0, color: 'var(--series-2)' },
          { key: 'g', label: 'Gesamtwerk einer Person', value: scope.get('Gesamtwerk') ?? 0, color: 'var(--series-3)' },
        ]} />
      </section>

      <section className="card wide">
        <div className="card-head">
          <div>
            <h2>Erscheinungsjahre</h2>
            <p className="sub">Anzahl verbannter Einzeltitel je Jahr der Erstausgabe, 1900–1938. {n(outside)} Titel ohne Jahr oder außerhalb des Zeitraums.</p>
          </div>
          <label className="toggle"><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} /> nach Geschlecht</label>
        </div>
        {split && <div className="legend">{series.map((s) => <span key={s.key}><span className="key line" style={{ background: s.color }} />{G[s.key].label}</span>)}</div>}
        <LineChart series={series} years={YEARS} />
      </section>

      <section className="grid2">
        <div className="card">
          <h2>Frauen und Männer</h2>
          <p className="sub">Autor*innen nach Geschlecht (Wikidata P21 bzw. GND)</p>
          <SegBar unitLong="Autor*innen" parts={['weiblich', 'männlich', 'unbekannt'].map((k) => ({ key: k, label: G[k].label.replace(' / ohne Autor', ''), value: gAuthors.get(k) ?? 0, color: G[k].color, ink: k === 'unbekannt' ? 'var(--text-primary)' : '#fff' }))} />
          <p className="sub" style={{ marginTop: 20 }}>Titel nach Geschlecht der Autor*in</p>
          <SegBar unitLong="Titel" parts={['weiblich', 'männlich', 'unbekannt'].map((k) => ({ key: k, label: G[k].label, value: gBooks.get(k) ?? 0, color: G[k].color, ink: k === 'unbekannt' ? 'var(--text-primary)' : '#fff' }))} />
        </div>
        <div className="card">
          <h2>Frauenanteil je Jahr</h2>
          <p className="sub">Anteil Titel von Frauen in % (nur Jahre mit ≥ 10 Titeln bekannten Geschlechts)</p>
          <LineChart years={YEARS.filter((y) => y >= 1918)} height={240} yLabel="%" series={[{ key: 'w', label: 'Frauen', color: 'var(--series-1)', values: shareW }]} />
        </div>
      </section>

      <section className="grid2">
        <div className="card">
          <h2>Geburtsjahre</h2>
          <p className="sub">{n(birthYears.length)} Autor*innen mit bekanntem Geburtsjahr, in 5-Jahres-Schritten</p>
          <Histogram bins={bins(birthYears, 1790, 1925, 5)} unitLong="Autor*innen" />
        </div>
        <div className="card">
          <h2>Sterbejahre</h2>
          <p className="sub">{n(deathYears.length)} Autor*innen mit bekanntem Sterbejahr; markiert: NS-Zeit</p>
          <Histogram bins={bins(deathYears, 1900, 2010, 2)} band={NS_ERA} bandLabel="1933–1945" unitLong="Autor*innen" color="var(--series-2)" />
        </div>
      </section>

      <section className="card wide">
        <h2>Wo sind sie gestorben? Heimat, Exil, Lager</h2>
        <p className="sub">
          Sterbeort eingeordnet über Wikidata (heutiger Staat und Ortstyp von Geburts- und Sterbeort).
          {' '}{n(matched.filter((a) => a.death_context).length)} von {n(matched.filter((a) => a.death_place).length)} Autor*innen mit bekanntem Sterbeort lassen sich einordnen.
        </p>
        <div className="legend">
          {CTX_KEYS.map((k) => <span key={k}><span className="key" style={{ background: CTX[k].color }} />{CTX[k].label} – {CTX[k].long}</span>)}
        </div>
        <div className="grid3 inner">
          <div>
            <h3>Alle Sterbejahre</h3>
            <SegBar unitLong="Autor*innen" parts={CTX_KEYS.map((k) => ({ key: k, label: CTX[k].label, value: matched.filter((a) => a.death_context === k).length, color: CTX[k].color }))} />
            <h3 style={{ marginTop: 20 }}>Gestorben 1933–1945</h3>
            <SegBar unitLong="Autor*innen" parts={CTX_KEYS.map((k) => ({ key: k, label: CTX[k].label, value: matched.filter((a) => a.death_context === k && a.death_year >= 1933 && a.death_year <= 1945).length, color: CTX[k].color }))} />
          </div>
          <div>
            <h3>Häufigste Sterbeorte</h3>
            <BarList data={deathPlaces.slice(0, 15)} />
          </div>
          <div>
            <h3>Exilländer</h3>
            <BarList data={exileCountries.slice(0, 8)} color={CTX['Exil/Ausland'].color} />
            <h3 style={{ marginTop: 20 }}>Lager & Haftorte</h3>
            <BarList data={campPlaces.slice(0, 8)} color={CTX['Lager/Haft'].color} />
          </div>
        </div>
      </section>

      <section className="grid2">
        <div className="card">
          <h2>Todesart & -ursache</h2>
          <p className="sub">Wikidata P1196 / P509 – nur für einen Teil erfasst</p>
          <BarList data={manners.slice(0, 12)} unit="" />
        </div>
        <div className="card">
          <h2>Geburtsorte</h2>
          <p className="sub">Häufigste Geburtsorte</p>
          <BarList data={birthPlaces.slice(0, 15)} />
        </div>
      </section>

      <section className="card wide">
        <h2>Bücherverbrennung 1933</h2>
        <p className="sub">
          Abgleich mit den „Schwarzen Listen“ von Wolfgang Herrmann, der Grundlage der Bücherverbrennungen im Mai 1933
          (Quelle: <a className="src" style={{ marginLeft: 0 }} href="https://de.wikipedia.org/wiki/Liste_der_1933_verbrannten_B%C3%BCcher" target="_blank" rel="noreferrer">Wikipedia</a>).
          Welche Bücher wo tatsächlich verbrannt wurden, ist nicht titelgenau überliefert.
        </p>
        <div className="grid2 inner">
          <div>
            <h3>Einträge der Verbotsliste nach Status auf den Schwarzen Listen</h3>
            <SegBar unitLong="Einträge" parts={[
              { key: 't', label: 'Titel genannt', value: B.filter((b) => b.burn_list === 'Titel').length, color: 'var(--series-1)' },
              { key: 'g', label: 'Gesamtwerk der Person gelistet', value: B.filter((b) => b.burn_list === 'Gesamtwerk').length, color: 'var(--series-2)' },
              { key: 'p', label: 'Person gelistet, anderer Titel', value: B.filter((b) => b.burn_list === 'Person').length, color: 'var(--series-3)' },
              { key: 'n', label: 'nicht auf den Listen', value: B.filter((b) => !b.burn_list || b.burn_list === 'ausgenommen').length, color: 'var(--neutral)', ink: 'var(--text-primary)' },
            ]} />
          </div>
          <div>
            <h3>Gelistet nach Erscheinungsjahr</h3>
            <LineChart years={YEARS.filter((y) => y >= 1910)} height={200} yLabel="Titel" series={[
              { key: 'b', label: 'auf den Listen', color: 'var(--series-2)', values: d3.rollup(T.filter((b) => b.burn_list && b.burn_list !== 'ausgenommen'), (v) => v.length, (b) => b.pub_year) },
              { key: 'n', label: 'nicht gelistet', color: 'var(--neutral)', values: d3.rollup(T.filter((b) => !b.burn_list || b.burn_list === 'ausgenommen'), (v) => v.length, (b) => b.pub_year) },
            ]} />
          </div>
        </div>
      </section>

      <section className="grid3">
        <div className="card">
          <h2>Sachgruppen</h2>
          <p className="sub">Einzeltitel, Hauptklasse der Basisklassifikation (K10plus) bzw. DNB-Sachgruppe. {n(T.filter((b) => b.sachgruppe).length)} von {n(T.length)} ermittelt.</p>
          <BarList data={sachgruppen.slice(0, 15)} />
        </div>
        <div className="card">
          <h2>Schlagwörter</h2>
          <p className="sub">GND-Schlagwörter aus DNB und K10plus, ohne allgemeine Formschlagwörter (Literatur, Prosa, Deutsch …). {n(T.filter((b) => b.schlagwoerter?.length).length)} Titel erschlossen.</p>
          <BarList data={subjects.slice(0, 15)} />
        </div>
        <div className="card">
          <h2>Umfang</h2>
          <p className="sub">Seitenzahl der Erstausgabe (DNB/K10plus), {n(T.filter((b) => b.pages).length)} Titel. Median {T.filter((b) => b.pages).length ? d3.median(T.filter((b) => b.pages), (b) => b.pages) : '–'} Seiten; Titel über 800 Seiten im letzten Balken.</p>
          <Histogram bins={bins(T.map((b) => b.pages).filter(Boolean).map((p) => Math.min(p, 799)), 0, 800, 25)} unitLong="Titel" />
        </div>
      </section>

      <section className="grid3">
        <div className="card">
          <h2>Berufe</h2>
          <p className="sub">Mehrfachnennungen möglich</p>
          <BarList data={occupations.slice(0, 15)} />
        </div>
        <div className="card">
          <h2>Verlagsorte</h2>
          <p className="sub">Erstausgabe, Titel je Ort</p>
          <BarList data={places.slice(0, 15)} />
        </div>
        <div className="card">
          <h2>Verlage</h2>
          <p className="sub">Erstausgabe, Titel je Verlag</p>
          <BarList data={publishers.slice(0, 15)} />
        </div>
      </section>

      <section className="card wide">
        <div className="card-head">
          <div>
            <h2>Titel durchsuchen</h2>
            <p className="sub">{ql ? 'Treffer (max. 60)' : `Ohne Suche: Titel mit Wikipedia-Beschreibung (${n(B.filter((b) => b.description).length)})`}</p>
          </div>
          <input className="search" placeholder="Titel, Autor*in, Verlag …" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Titel</th><th>Autor*in</th><th>Jahr</th><th>Ort</th><th>Lebensdaten</th><th>Beschreibung</th></tr></thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td className="t">
                    <span title={b.title !== b.title_original ? `Originalschreibweise: ${b.title_original}` : undefined}>{b.title}</span>
                    {b.ban_scope !== 'Einzeltitel' && <span className="badge">{b.ban_scope === 'Gesamtwerk' ? 'Gesamtwerk' : 'sämtliche Ausgaben'}</span>}
                    {b.camouflage && <span className="badge">Tarnschrift</span>}
                    {b.contributor && <div className="credit">{b.contributor}</div>}
                  </td>
                  <td className="author"><div className="author-cell">
                    {b.a?.image_thumb && (
                      <img className="portrait" src={b.a.image_thumb} loading="lazy"
                        alt={`Porträt ${b.a.name_label ?? ''}`} />
                    )}
                    <div>
                      {[b.author_first, b.author_last].filter(Boolean).join(' ') || '–'}
                      {b.a?.wikidata_qid && b.a.matched && <a className="src" href={`https://www.wikidata.org/wiki/${b.a.wikidata_qid}`} target="_blank" rel="noreferrer">WD</a>}
                      {b.a?.gnd_id && b.a.matched && <a className="src" href={`https://d-nb.info/gnd/${b.a.gnd_id}`} target="_blank" rel="noreferrer">GND</a>}
                      {b.a?.image_thumb && (
                        <div className="credit">
                          Bild: <a href={b.a.image_page} target="_blank" rel="noreferrer">{b.a.image_artist}</a>
                          {b.a.image_license && <>, {b.a.image_license_url
                            ? <a href={b.a.image_license_url} target="_blank" rel="noreferrer">{b.a.image_license}</a>
                            : b.a.image_license}</>}
                        </div>
                      )}
                    </div>
                  </div></td>
                  <td className="num">{b.year_raw ?? '–'}</td>
                  <td>{b.place ?? '–'}</td>
                  <td className="life">{b.a?.matched && (b.a.birth_year || b.a.death_year)
                    ? <>{b.a.birth_year ?? '?'}{b.a.birth_place ? ` ${b.a.birth_place}` : ''} – {b.a.death_year ?? '?'}{b.a.death_place ? ` ${b.a.death_place}` : ''}</>
                    : '–'}</td>
                  <td className="desc">{b.description
                    ? <>{b.description.slice(0, 260)}{b.description.length > 260 ? ' …' : ''} <a className="src" href={`https://${b.description_source}`} target="_blank" rel="noreferrer">Wikipedia</a></>
                    : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <footer>
        Quellen: Liste der verbannten Bücher (daten.berlin.de, CC BY) · Wikidata (CC0) · GND der Deutschen Nationalbibliothek via lobid.org (CC0) · Wikipedia (CC BY-SA).
        Personen wurden automatisch über Namen abgeglichen und plausibilisiert – Zuordnungen können fehlerhaft sein.
      </footer>
    </div>
  )
}

function Tile({ label, value, sub }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      <div className="tile-sub">{sub}</div>
    </div>
  )
}
