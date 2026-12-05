// Händische Themen-Zuordnung: alle Werke, die über ihre Schlagwörter keinem Thema zugeordnet werden
// konnten, einzeln durchgehen. Tastatur: Ziffern = Thema, letzte Ziffer = Sonstige, Enter Vorschlag übernehmen,
// → / Leertaste überspringen, ← zurück, A „für alle Werke der Autor*in“, Z rückgängig.
// Gespeichert wird im Dev-Server nach public/data/themen_manuell.json (POST /api/themen),
// zusätzlich als Sicherung im Browser.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./zuordnen.css";
import { useData, updateManual } from "./data.js";
import { OK } from "./groupings.js";
import {
  CLUSTERS,
  REST,
  clusterOf,
  isGesamtwerk,
  themeSource,
} from "./clusters.js";

const nf = new Intl.NumberFormat("de-DE");
const CHOICES = [
  ...CLUSTERS.map(([k, l, c]) => [k, l, c]),
  [REST[0], "Sonstige", REST[2]],
];
const LABEL = new Map(CHOICES.map(([k, l]) => [k, l]));
const COLOR = new Map(CHOICES.map(([k, , c]) => [k, c]));
const BACKUP = "themen_manuell_backup";
const SRC = {
  ges: "Gesamtwerk",
  manual: "händisch",
  schlagwort: "Schlagwörter",
  katalog: "Katalog",
  hinweis: "Hinweis im Katalog",
};
const author = (b) =>
  [b.author_first, b.author_last].filter(Boolean).join(" ") || "ohne Autor*in";

// Sachgruppe des Katalogs → Thema (nur als Vorschlag)
const SG = [
  [/Belletristik|Kinder- und Jugendliteratur|Literaturwissenschaft/, "lit"],
  [/Theologie|Religion|Andere Religionen/, "culture"],
  [/Medizin|Psychologie/, "sex"],
  [
    /Philosophie|Kunst|Künste|Musik|Theater|Naturwiss|Physik|Technik|Biologie|Astronomie/,
    "culture",
  ],
];

export default function Zuordnen() {
  const data = useData();
  const [manual, setManual] = useState(null);
  const [mode, setMode] = useState("beide"); // none | rest | beide | auto
  const [pos, setPos] = useState(0);
  const [allOfAuthor, setAllOfAuthor] = useState(false);
  const [history, setHistory] = useState([]); // [{ ids, prev: {id: value|undefined} }]
  const [status, setStatus] = useState("");
  // von Claude als vermutlich falsch eingeordnet markierte Werke: { id: { t: Vorschlag, why: Begründung } }
  const [checks, setChecks] = useState({});
  useEffect(() => {
    const load = (url) =>
      fetch(url)
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}));
    load("/data/themen_pruefen.json").then((pruefen) => setChecks({ pruefen }));
  }, []);
  const isCheck = mode === "pruefen";
  const check = isCheck ? checks[mode] : null;

  // Startzustand: Datei aus dem Projekt; neuere Browser-Sicherung nur, wenn die Datei leer ist
  useEffect(() => {
    if (!data || manual) return;
    let m = { ...(data.manual ?? {}) };
    try {
      const bak = JSON.parse(localStorage.getItem(BACKUP) ?? "null");
      if (bak && Object.keys(bak).length > Object.keys(m).length) m = bak;
    } catch {
      /* keine Sicherung */
    }
    setManual(m);
  }, [data, manual]);

  const authors = useMemo(
    () =>
      new Map(
        (data?.authors ?? [])
          .filter((a) => OK.has(a.match_confidence))
          .map((a) => [a.author_key, a]),
      ),
    [data],
  );
  const byAuthor = useMemo(() => {
    const m = new Map();
    for (const b of data?.books ?? [])
      if (b.author_key)
        (m.get(b.author_key) ?? m.set(b.author_key, []).get(b.author_key)).push(
          b,
        );
    return m;
  }, [data]);

  // Warteschlange: alle Werke ohne Thema aus den Schlagwörtern (außer Gesamtwerk), nach Autor*in und Titel (feste Reihenfolge)
  const queue = useMemo(() => {
    if (!data) return [];
    if (isCheck)
      return data.books
        .filter((b) => check?.[b.id])
        .sort(
          (x, y) =>
            themeSource(x, null, data.auto)[0].localeCompare(
              themeSource(y, null, data.auto)[0],
            ) || (x.author_last ?? "").localeCompare(y.author_last ?? "", "de"),
        );
    return (
      data.books
        .filter((b) => !isGesamtwerk(b))
        .map((b) => ({
          b,
          auto: clusterOf(b),
          sure: !!data.auto?.[b.id]?.sure,
        }))
        .filter(({ auto }) => auto === "none" || auto === "rest")
        // automatisch sicher zugeordnete Werke nur im Modus „automatisch zugeordnet“ (zum Prüfen)
        .filter(({ auto, sure }) =>
          mode === "auto" ? sure : !sure && (mode === "beide" || auto === mode),
        )
        // ohne Autor*in ans Ende, sonst nach Nachname, Vorname, Titel
        .sort(
          (x, y) =>
            !x.b.author_last - !y.b.author_last ||
            (x.b.author_last ?? "").localeCompare(
              y.b.author_last ?? "",
              "de",
            ) ||
            (x.b.author_first ?? "").localeCompare(
              y.b.author_first ?? "",
              "de",
            ) ||
            x.b.title.localeCompare(y.b.title, "de"),
        )
        .map(({ b }) => b)
    );
  }, [data, mode, check, isCheck]);

  // beim Start / Moduswechsel zum ersten offenen Werk springen
  const started = useRef(null);
  useEffect(() => {
    if (!manual || started.current === mode || (isCheck && !check)) return;
    started.current = mode;
    const i = queue.findIndex((b) => !manual[b.id]);
    setPos(i < 0 ? 0 : i);
  }, [queue, manual, mode, isCheck, check]);

  // Speichern (verzögert): Datei im Projekt + Sicherung im Browser
  const first = useRef(true);
  useEffect(() => {
    if (!manual) return;
    if (first.current) {
      first.current = false;
      return;
    }
    try {
      localStorage.setItem(BACKUP, JSON.stringify(manual));
    } catch {
      /* privat */
    }
    updateManual(manual); // andere Ansichten sehen die Zuordnung sofort
    setStatus("speichert …");
    const t = setTimeout(() => {
      fetch("/api/themen", { method: "POST", body: JSON.stringify(manual) })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
        .then((r) =>
          setStatus(
            `gespeichert · ${nf.format(r.n)} Zuordnungen in public/data/themen_manuell.json`,
          ),
        )
        .catch(() =>
          setStatus(
            "Nur im Browser gesichert (kein Dev-Server). Bitte „Exportieren“ nutzen.",
          ),
        );
    }, 400);
    return () => clearTimeout(t);
  }, [manual]);

  const b = queue[pos];
  const a = b && authors.get(b.author_key);
  const openSame = useMemo(
    () =>
      b?.author_key
        ? queue.filter(
            (x) =>
              x.author_key === b.author_key && x.id !== b.id && !manual?.[x.id],
          )
        : [],
    [b, queue, manual],
  );

  // Vorschläge: andere Werke der Autor*in (Schlagwörter oder händisch), Sachgruppe, Katalog-Belletristik
  const hints = useMemo(() => {
    if (!b || !manual) return { suggestion: null, others: [] };
    const cnt = new Map();
    for (const x of byAuthor.get(b.author_key) ?? []) {
      if (x.id === b.id) continue;
      const k = manual[x.id] ?? clusterOf(x);
      if (k !== "none" && k !== "rest") cnt.set(k, (cnt.get(k) ?? 0) + 1);
    }
    const others = [...cnt].sort((p, q) => q[1] - p[1]);
    const sg = b.sachgruppe && SG.find(([re]) => re.test(b.sachgruppe))?.[1];
    const ai = data?.auto?.[b.id];
    const [cur, curSrc] = themeSource(b, null, data?.auto);
    if (isCheck && check?.[b.id])
      return {
        suggestion: check[b.id].t,
        why: `Claude: ${check[b.id].why}`,
        others,
        ai,
        cur,
        curSrc,
      };
    const suggestion =
      ai?.t ?? others[0]?.[0] ?? sg ?? (b.belletristik === true ? "lit" : null);
    const why = ai
      ? `automatisch${ai.sure ? "" : ", unsicher"}`
      : others[0]
        ? "häufigstes Thema der anderen Werke"
        : sg
          ? `Sachgruppe „${b.sachgruppe}“`
          : suggestion
            ? "Katalog: Belletristik"
            : null;
    return { suggestion, why, others, ai, cur, curSrc };
  }, [b, manual, byAuthor, data, check, isCheck]);

  const nextOpen = useCallback(
    (from, m) => {
      for (let i = from + 1; i < queue.length; i++)
        if (!m[queue[i].id]) return i;
      return Math.min(from + 1, queue.length - 1);
    },
    [queue],
  );

  const assign = useCallback(
    (k) => {
      if (!b || !manual) return;
      const ids = [b.id, ...(allOfAuthor ? openSame.map((x) => x.id) : [])];
      const prev = Object.fromEntries(ids.map((id) => [id, manual[id]]));
      const m = { ...manual };
      for (const id of ids) m[id] = k;
      setHistory((h) => [...h.slice(-199), { ids, prev, pos }]);
      setManual(m);
      setAllOfAuthor(false);
      setPos(nextOpen(pos, m));
    },
    [b, manual, allOfAuthor, openSame, pos, nextOpen],
  );

  const undo = useCallback(() => {
    const last = history.at(-1);
    if (!last) return;
    const m = { ...manual };
    for (const id of last.ids) {
      if (last.prev[id] === undefined) delete m[id];
      else m[id] = last.prev[id];
    }
    setManual(m);
    setHistory(history.slice(0, -1));
    setPos(last.pos);
  }, [history, manual]);

  const clear = () => {
    if (!b) return;
    const m = { ...manual };
    delete m[b.id];
    setManual(m);
  };

  useEffect(() => {
    const on = (e) => {
      if (
        e.target.closest("input, select, textarea") ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      const n = Number(e.key);
      if (n >= 1 && n <= CHOICES.length) {
        e.preventDefault();
        assign(CHOICES[n - 1][0]);
      } else if (e.key === "Enter" && hints.suggestion) {
        e.preventDefault();
        assign(hints.suggestion);
      } else if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        setPos((p) => Math.min(p + 1, queue.length - 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setPos((p) => Math.max(p - 1, 0));
      } else if (e.key.toLowerCase() === "a" && openSame.length) {
        e.preventDefault();
        setAllOfAuthor((v) => !v);
      } else if (e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [assign, undo, hints, queue.length, openSame.length]);

  if (!data || !manual)
    return <div className="loading">Daten werden geladen …</div>;
  const done = queue.filter((x) => manual[x.id]).length;
  const exportJson = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(manual, null, 1)], { type: "application/json" }),
    );
    Object.assign(document.createElement("a"), {
      href: url,
      download: "themen_manuell.json",
    }).click();
    URL.revokeObjectURL(url);
  };
  const q = b ? encodeURIComponent(`${b.title} ${b.author_last ?? ""}`) : "";

  return (
    <div className="assign">
      <header className="assign-head">
        <div>
          <h2>
            {isCheck
              ? "Themen-Zuordnungen prüfen"
              : "Werke ohne Thema zuordnen"}
          </h2>
          <div
            className="progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={queue.length}
            aria-valuenow={done}
          >
            <span
              style={{ width: `${(100 * done) / Math.max(1, queue.length)}%` }}
            />
          </div>
          <p className="muted">
            {nf.format(done)} von {nf.format(queue.length)} zugeordnet · Werk{" "}
            {nf.format(pos + 1)}
          </p>
          <p className="muted small">
            Tastatur: <kbd>1</kbd>–<kbd>{CHOICES.length}</kbd> zuordnen ·{" "}
            <kbd>Enter</kbd> Vorschlag · <kbd>→</kbd> überspringen ·{" "}
            <kbd>←</kbd> zurück · <kbd>A</kbd> alle Werke der Autor*in ·{" "}
            <kbd>Z</kbd> rückgängig
          </p>
        </div>
        <div className="assign-opts">
          <label className="sortby">
            Werke
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="beide">ohne Thema (alle)</option>
              <option value="none">ohne Schlagwörter</option>
              <option value="rest">mit sonstigen Schlagwörtern</option>
              <option value="auto">automatisch zugeordnet (prüfen)</option>
              <option value="pruefen">
                von Claude als falsch markiert (
                {nf.format(Object.keys(checks.pruefen ?? {}).length)})
              </option>
            </select>
          </label>
          <button className="linkbtn" onClick={exportJson}>
            Exportieren
          </button>
          <span className="muted small">{status}</span>
        </div>
      </header>

      {!b ? (
        <p className="empty">Keine Werke in dieser Auswahl.</p>
      ) : (
        <div className="assign-main">
          <article className="assign-card">
            <div className="muted small">
              {b.ban_scope}
              {b.burn_list && b.burn_list !== "ausgenommen"
                ? " · auf den Schwarzen Listen 1933"
                : ""}
              {manual[b.id] && (
                <>
                  {" "}
                  · <b>zugeordnet: {LABEL.get(manual[b.id])}</b>{" "}
                  <button className="linkbtn" onClick={clear}>
                    entfernen
                  </button>
                </>
              )}
            </div>
            <h3>{b.title}</h3>
            {b.title_original && b.title_original !== b.title && (
              <p className="muted small">Originaleintrag: {b.title_original}</p>
            )}
            <p className="assign-author">
              <b>{author(b)}</b>
              {a && (
                <span className="muted">
                  {" "}
                  ({a.birth_year ?? "?"}–{a.death_year ?? ""})
                  {a.description ? ` · ${a.description}` : ""}
                </span>
              )}
            </p>
            <dl>
              <dt>Erstausgabe</dt>
              <dd>
                {[b.publisher, b.place_name ?? b.place, b.year_raw]
                  .filter(Boolean)
                  .join(", ") || "–"}
              </dd>
              {b.extent && (
                <>
                  <dt>Umfang</dt>
                  <dd>{b.extent}</dd>
                </>
              )}
              {b.sachgruppe && (
                <>
                  <dt>Sachgruppe</dt>
                  <dd>{b.sachgruppe}</dd>
                </>
              )}
              {b.gattung?.length > 0 && (
                <>
                  <dt>Gattung</dt>
                  <dd>{[].concat(b.gattung).join(", ")}</dd>
                </>
              )}
              {b.schlagwoerter?.length > 0 && (
                <>
                  <dt>Schlagwörter</dt>
                  <dd>{b.schlagwoerter.join(" · ")}</dd>
                </>
              )}
              {b.series && (
                <>
                  <dt>Reihe</dt>
                  <dd>{b.series}</dd>
                </>
              )}
              {b.additional_infos && (
                <>
                  <dt>Hinweis</dt>
                  <dd>{b.additional_infos}</dd>
                </>
              )}
              {a?.occupations?.length > 0 && (
                <>
                  <dt>Berufe</dt>
                  <dd>{a.occupations.slice(0, 6).join(", ")}</dd>
                </>
              )}
              {isCheck && (
                <>
                  <dt>Bisher</dt>
                  <dd>
                    <b>{LABEL.get(hints.cur) ?? hints.cur}</b>
                    {hints.curSrc
                      ? ` (${SRC[hints.curSrc] ?? hints.curSrc})`
                      : " (kein Thema)"}
                  </dd>
                </>
              )}
              {isCheck && check?.[b.id] && (
                <>
                  <dt>Vorschlag</dt>
                  <dd>
                    <b>{LABEL.get(check[b.id].t)}</b> – {check[b.id].why}
                  </dd>
                </>
              )}
              {hints.ai && (
                <>
                  <dt>Automatisch</dt>
                  <dd>
                    {LABEL.get(hints.ai.t)}
                    {hints.ai.sure ? "" : " (unsicher)"} – {hints.ai.why}
                  </dd>
                </>
              )}
              {hints.others.length > 0 && (
                <>
                  <dt>Andere Werke</dt>
                  <dd>
                    {hints.others
                      .map(([k, n]) => `${n}× ${LABEL.get(k)}`)
                      .join(" · ")}
                  </dd>
                </>
              )}
            </dl>
            {b.description && <p className="assign-desc">{b.description}</p>}
            <p className="assign-links small">
              Nachschlagen:{" "}
              <a
                href={`https://portal.dnb.de/opac/simpleSearch?query=${q}`}
                target="_blank"
                rel="noreferrer"
              >
                DNB
              </a>
              {" · "}
              <a
                href={`https://www.google.com/search?q=${q}`}
                target="_blank"
                rel="noreferrer"
              >
                Google
              </a>
              {a?.dewiki_title && (
                <>
                  {" · "}
                  <a
                    href={`https://de.wikipedia.org/wiki/${encodeURIComponent(a.dewiki_title)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Wikipedia (Autor*in)
                  </a>
                </>
              )}
            </p>
          </article>

          <aside className="assign-choices">
            {hints.suggestion && (
              <p className="muted small">
                Vorschlag ({hints.why}) – <kbd>Enter</kbd>
              </p>
            )}
            {CHOICES.map(([k, label, c], i) => (
              <button
                key={k}
                className={`choice${hints.suggestion === k ? " sugg" : ""}${manual[b.id] === k ? " on" : ""}`}
                onClick={() => assign(k)}
              >
                <kbd>{i + 1}</kbd>
                <span
                  className="swatch"
                  style={{ background: c, borderColor: c }}
                />
                {label}
                {isCheck && hints.cur === k && (
                  <span className="muted small"> · bisher</span>
                )}
              </button>
            ))}
            {openSame.length > 0 && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={allOfAuthor}
                  onChange={(e) => setAllOfAuthor(e.target.checked)}
                />
                auch für die {nf.format(openSame.length)} weiteren offenen Werke
                von {author(b)} <kbd>A</kbd>
              </label>
            )}
            <div className="assign-nav">
              <button onClick={() => setPos(Math.max(pos - 1, 0))}>
                <kbd>←</kbd> zurück
              </button>
              <button
                onClick={() => setPos(Math.min(pos + 1, queue.length - 1))}
              >
                überspringen <kbd>→</kbd>
              </button>
              <button onClick={undo} disabled={!history.length}>
                rückgängig <kbd>Z</kbd>
              </button>
            </div>
          </aside>

          <section className="assign-next">
            <h4>Als Nächstes</h4>
            <ol>
              {queue.slice(pos + 1, pos + 9).map((x, i) => (
                <li key={x.id}>
                  <button
                    className="linkbtn"
                    onClick={() => setPos(pos + 1 + i)}
                  >
                    {manual[x.id] && (
                      <span
                        className="dot"
                        style={{ background: COLOR.get(manual[x.id]) }}
                      />
                    )}
                    <b>{author(x)}</b> – {x.title}
                  </button>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </div>
  );
}
