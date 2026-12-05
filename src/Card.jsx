// Karteikarte eines Eintrags (Dialog): Titel, Erstausgabe, Katalog, Schwarze Listen, Autor*in.

// Status auf den Schwarzen Listen 1933 (Grundlage der Bücherverbrennung)
export const BURN = {
  Titel: { label: 'Titel genannt', long: 'dieser Titel ist genannt' },
  Gesamtwerk: { label: 'Gesamtwerk der Person', long: 'das gesamte Werk der Person ist genannt' },
  Person: { label: 'Person genannt, anderer Titel', long: 'die Person ist mit anderen Titeln genannt' },
  ausgenommen: { label: 'ausdrücklich ausgenommen', long: 'ausdrücklich ausgenommen' },
}

export function Card({ b, onClose }) {
  const a = b.a
  return (
    <aside className="book-card" role="dialog" aria-label={b.title}>
      <button className="close" onClick={onClose} aria-label="Schließen">×</button>
      <p className="kicker">{b.ban_scope === 'Gesamtwerk' ? 'Verbot des Gesamtwerks' : b.ban_scope === 'Sämtliche Ausgaben' ? 'Verbot sämtlicher Ausgaben' : 'Verbotener Titel'}{b.camouflage ? ' · Tarnschrift' : ''}</p>
      <h2>{b.title}</h2>
      {b.title !== b.title_original && <p className="sub">In der Liste: {b.title_original}</p>}
      <dl>
        <dt>Autor*in</dt><dd>{[b.author_first, b.author_last].filter(Boolean).join(' ') || '–'}{b.contributor ? ` · ${b.contributor}` : ''}</dd>
        <dt>Erstausgabe</dt><dd>{[b.publisher, b.place, b.year_raw].filter(Boolean).join(', ') || '–'}</dd>
        {b.ban_note && <><dt>Einschränkung</dt><dd>{b.ban_note}</dd></>}
        {b.additional_infos && <><dt>Vermerk</dt><dd>{b.additional_infos}</dd></>}
        {b.extent && <><dt>Umfang</dt><dd>{b.extent}</dd></>}
        {b.sachgruppe && <><dt>Sachgruppe</dt><dd>{b.sachgruppe}</dd></>}
        {b.schlagwoerter?.length > 0 && <><dt>Schlagwörter</dt><dd>{b.schlagwoerter.join(' · ')}</dd></>}
        {b.gattung?.length > 0 && <><dt>Gattung</dt><dd>{b.gattung.join(' · ')}</dd></>}
        {(b.dnb_idn || b.k10_ppn) && <><dt>Katalog</dt><dd className="links">
          {b.dnb_idn && <a href={`https://d-nb.info/${b.dnb_idn}`} target="_blank" rel="noreferrer">DNB</a>}
          {b.k10_ppn && <a href={`https://opac.k10plus.de/DB=2.1/PPNSET?PPN=${b.k10_ppn}`} target="_blank" rel="noreferrer">K10plus</a>}
        </dd></>}
      </dl>
      {b.burn_list && b.burn_list !== 'ausgenommen' && (
        <p className="burn-note">
          <b>Schwarze Listen 1933</b> – {BURN[b.burn_list].long}{b.burn_category ? ` (Liste „${b.burn_category}“)` : ''}.
          Diese Listen waren die Grundlage der Bücherverbrennungen im Mai 1933.{' '}
          <a href="https://de.wikipedia.org/wiki/Liste_der_1933_verbrannten_B%C3%BCcher" target="_blank" rel="noreferrer">Quelle</a>
        </p>
      )}
      {b.burn_list === 'ausgenommen' && <p className="burn-note">Auf den Schwarzen Listen 1933 ausdrücklich <b>ausgenommen</b>, obwohl das übrige Werk der Person gelistet war.</p>}
      {b.description && <p className="desc">{b.description} <a className="src" href={`https://${b.description_source}`} target="_blank" rel="noreferrer">Wikipedia</a></p>}
      {a && (
        <div className="person">
          {a.image_thumb && (
            <figure>
              <img src={a.image_thumb} alt={`Porträt ${a.name_label ?? ''}`} />
              <figcaption>Bild: <a href={a.image_page} target="_blank" rel="noreferrer">{a.image_artist}</a>{a.image_license ? `, ${a.image_license}` : ''}</figcaption>
            </figure>
          )}
          <div>
            <h3>{a.name_label}</h3>
            <p className="sub">
              {[a.birth_year && `* ${a.birth_year}${a.birth_place ? ` ${a.birth_place}` : ''}`, a.death_year && `† ${a.death_year}${a.death_place ? ` ${a.death_place}` : ''}`].filter(Boolean).join(' · ')}
              {a.death_context && ` · ${a.death_context === 'Lager/Haft' ? 'gestorben in Lager/Haft' : a.death_context === 'Exil/Ausland' ? 'gestorben im Exil' : 'gestorben in der Heimat'}`}
            </p>
            {a.bio && <p className="desc">{a.bio}</p>}
            <p className="links">
              {a.wikidata_qid && <a href={`https://www.wikidata.org/wiki/${a.wikidata_qid}`} target="_blank" rel="noreferrer">Wikidata</a>}
              {a.gnd_id && <a href={`https://d-nb.info/gnd/${a.gnd_id}`} target="_blank" rel="noreferrer">GND</a>}
              {a.dewiki_title && <a href={`https://de.wikipedia.org/wiki/${encodeURIComponent(a.dewiki_title.replace(/ /g, '_'))}`} target="_blank" rel="noreferrer">Wikipedia</a>}
            </p>
          </div>
        </div>
      )}
    </aside>
  )
}
