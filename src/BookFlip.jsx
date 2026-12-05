// Aufgeklapptes Buch: Klick auf ein Cover in der Nahansicht hebt das Buch aus dem Regal, vergrößert es zur
// Bildmitte und dreht es auf die Rückseite. Rückseite (nur Jost): Text zur Autor*in und/oder zum Werk und eine
// Karte mit Geburts-, Sterbe- und Erscheinungsort. Ohne Biografie ein Satz aus Namen, Jahren und Orten. Farben wie die Vorderseite.
// Technik: Das Buch steht in Endgröße in der Mitte und wird per transform auf die Lage des Covers im Regal
// verkleinert (FLIP); die Vorderseite ist dadurch pixelgleich mit dem Cover im Regal.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { geoMercator, geoPath } from "d3";
import { mesh, merge } from "topojson-client";
import countries110 from "world-atlas/countries-110m.json";
import { CoverFace, textureOf, NEAR } from "./ShelfStage.jsx";
import { cityOf } from "./places.js";

// Ländergrenzen und Küsten als Linien (Natural Earth 1:110m)
const BORDERS = mesh(countries110, countries110.objects.countries);
// Landfläche (alle Länder verschmolzen): wird in Cover-Farbe gefüllt, der Rest der Karte ist Meer
const LAND = merge(countries110, countries110.objects.countries.geometries);
const DIN = Math.SQRT2;
const MS = 620;

/** Zielgröße des aufgeklappten Buchs */
function targetRect() {
  const vw = window.innerWidth,
    vh = window.innerHeight;
  const h = Math.min(vh * 0.88, (vw - 32) * DIN, 900),
    w = h / DIN;
  return { left: (vw - w) / 2, top: (vh - h) / 2, w, h };
}

// ---------------------------------------------------------------------------------------------
// Karte: Geburts-, Sterbe- und Erscheinungsort (ohne Beschriftung), Ausschnitt passt sich den Orten an
// (nicht zu nah: Nachbarländer bleiben erkennbar). Auch ohne Orte der Autor*in, sobald der Erscheinungsort bekannt ist.
// ---------------------------------------------------------------------------------------------
// Symbole: public/img/birth.svg, death.svg, book.svg – als Alpha-Maske über einer Fläche in Hintergrundfarbe,
// damit sie die Farbe des Covers annehmen
const ICON = import.meta.env.BASE_URL + "img/";
const placesOf = (a) =>
  !a
    ? []
    : [
        a.birth_lat != null && {
          kind: "birth",
          icon: "birth.svg",
          lon: a.birth_lon,
          lat: a.birth_lat,
          name: cityOf(a.birth_place),
        },
        a.death_lat != null && {
          kind: "death",
          icon: "death.svg",
          lon: a.death_lon,
          lat: a.death_lat,
          name: cityOf(a.death_place),
        },
      ].filter(Boolean);
const pubOf = (b) =>
  b.place_lat != null
    ? {
        kind: "pub",
        icon: "book.svg",
        lon: b.place_lon,
        lat: b.place_lat,
        name: cityOf(b.place_name ?? b.place),
      }
    : null;
const LABEL_FS = 9; // Schriftgröße der Ortsnamen in Kartenpixeln
const labelW = (t) => t.length * LABEL_FS * 0.56; // grobe Textbreite (Jost)
const IC = 11; // Symbolgröße in Kartenpixeln

function PlacesMap({ a, b }) {
  const pts = [...placesOf(a), pubOf(b)].filter(Boolean);
  const W = 320,
    H = 189,
    R = 7.5; // 10 % flacher als früher (210), damit mehr Text Platz hat
  const geo = useMemo(() => {
    if (!pts.length) return null;
    const lons = pts.map((p) => p.lon),
      lats = pts.map((p) => p.lat);
    const cx = (Math.min(...lons) + Math.max(...lons)) / 2,
      cy = (Math.min(...lats) + Math.max(...lats)) / 2;
    // mindestens ca. 28° × 16,5°, sonst Abstand der Orte mit Rand
    const dx = Math.max(28, (Math.max(...lons) - Math.min(...lons)) * 1.45) / 2;
    const dy =
      Math.max(16.5, (Math.max(...lats) - Math.min(...lats)) * 1.45) / 2;
    // Eckpunkte statt Polygon: ein Polygon mit falscher Umlaufrichtung wäre für d3 die ganze Erde ohne diesen Bereich
    const box = {
      type: "MultiPoint",
      coordinates: [
        [cx - dx, Math.max(-75, cy - dy)],
        [cx + dx, Math.max(-75, cy - dy)],
        [cx + dx, Math.min(80, cy + dy)],
        [cx - dx, Math.min(80, cy + dy)],
      ],
    };
    const proj = geoMercator().fitExtent(
      [
        [2, 2],
        [W - 2, H - 2],
      ],
      box,
    );
    const xy = pts.map((p) => proj([p.lon, p.lat]));
    // Orte, die gleich sind oder sich überdecken: Symbole nebeneinander in einer gemeinsamen Form (Pille)
    const STEP = R * 2 - 2;
    const groups = [];
    xy.forEach((q, i) => {
      const g = groups.find((g) =>
        g.some((j) => Math.hypot(xy[j][0] - q[0], xy[j][1] - q[1]) < R * 2.2),
      );
      if (g) g.push(i);
      else groups.push([i]);
    });
    const at = xy.slice();
    const shapes = groups.map((g) => {
      const mx = g.reduce((s, j) => s + xy[j][0], 0) / g.length,
        my = g.reduce((s, j) => s + xy[j][1], 0) / g.length;
      g.forEach((j, k) => {
        at[j] = [mx + (k - (g.length - 1) / 2) * STEP, my];
      });
      const w = (g.length - 1) * STEP + 2 * R;
      // Ortsname rechts neben der Pille, am rechten Rand links davon; gleiche Namen nur einmal
      const label = [
        ...new Set(g.map((j) => pts[j].name).filter(Boolean)),
      ].join(" / ");
      const right = mx + w / 2 + 3 + labelW(label) <= W - 4;
      return {
        key: g.map((j) => pts[j].kind).join("-"),
        x: mx - w / 2,
        y: my - R,
        w,
        label,
        lx: right ? mx + w / 2 + 3 : mx - w / 2 - 3,
        ly: my,
        anchor: right ? "start" : "end",
      };
    });
    const path = geoPath(proj);
    return { d: path(BORDERS), land: path(LAND), xy, at, shapes };
  }, [a, b]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!geo) return null;
  return (
    <svg
      className="fb-map"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={[a && lifeSentence(a), workSentence(b)]
        .filter(Boolean)
        .join(" ")}
    >
      <defs>
        <clipPath id="fb-clip">
          <rect width={W} height={H} />
        </clipPath>
        {pts.map((p, i) => (
          <mask
            key={p.kind}
            id={`fb-ic-${p.kind}`}
            maskUnits="userSpaceOnUse"
            style={{ maskType: "alpha" }}
            x={geo.at[i][0] - IC / 2}
            y={geo.at[i][1] - IC / 2}
            width={IC}
            height={IC}
          >
            <image
              href={ICON + p.icon}
              x={geo.at[i][0] - IC / 2}
              y={geo.at[i][1] - IC / 2}
              width={IC}
              height={IC}
            />
          </mask>
        ))}
      </defs>
      <rect className="sea" width={W} height={H} />
      <path className="land" d={geo.land} clipPath="url(#fb-clip)" />
      <path className="borders" d={geo.d} clipPath="url(#fb-clip)" />
      <rect
        className="frame"
        x=".35"
        y=".35"
        width={W - 0.7}
        height={H - 0.7}
      />
      <g className="place">
        {geo.shapes.map((f) => (
          <rect key={f.key} x={f.x} y={f.y} width={f.w} height={2 * R} rx={2} />
        ))}
        {pts.map((p, i) => (
          <rect
            key={p.kind}
            className="sym"
            x={geo.at[i][0] - IC / 2}
            y={geo.at[i][1] - IC / 2}
            width={IC}
            height={IC}
            mask={`url(#fb-ic-${p.kind})`}
          />
        ))}
        {/* Ortsnamen zuletzt: liegen sie auf einem Symbol, verdecken sie es */}
        {geo.shapes.map(
          (f) =>
            f.label && (
              <text
                key={"l" + f.key}
                className="lab"
                x={f.lx}
                y={f.ly}
                textAnchor={f.anchor}
                dominantBaseline="central"
                fontSize={LABEL_FS}
              >
                {f.label}
              </text>
            ),
        )}
      </g>
    </svg>
  );
}

// ---------------------------------------------------------------------------------------------
// Rückseite
// ---------------------------------------------------------------------------------------------
/** „[Name] wurde [Jahr] in [Ort] geboren und verstarb [Jahr] in [Ort].“ – nur mit den bekannten Teilen */
function lifeSentence(a, fallbackName) {
  const name = a.name_label ?? fallbackName;
  const part = (year, place) =>
    [year && String(year), place && `in ${place}`].filter(Boolean).join(" ");
  const born =
    (a.birth_year || a.birth_place) &&
    `wurde ${part(a.birth_year, cityOf(a.birth_place))} geboren`;
  const died =
    (a.death_year || a.death_place) &&
    `verstarb ${part(a.death_year, cityOf(a.death_place))}`;
  if (!born && !died) return "";
  return `${name} ${[born, died].filter(Boolean).join(" und ")}.`;
}

// Wikipedia-Einleitung ohne Klammer mit Lebensdaten („(* 1872 in Bremen; † 1942 …)“) – die stehen auf der Karte;
// Listen-Artikel (Fehlzuordnung) werden nicht gezeigt
const LIFE =
  /\s*\((?=(?:[^()]|\([^()]*\))*(?:[*†]|\bgeb\.|\bgeboren\b|\bgest\.|\bgestorben\b))(?:[^()]|\([^()]*\))*\)/;
function cleanBio(t) {
  if (!t || /^(Die )?Liste\b/.test(t)) return null;
  const m = t.match(LIFE);
  return (
    m && m.index < 160
      ? t.slice(0, m.index) + t.slice(m.index + m[0].length)
      : t
  ).replace(/\s{2,}/g, " ");
}

// Wikipedia-Einleitung ohne den Namen am Anfang: „Henry Havelock Ellis war …“ → „Er war …“ (Name und Lebensdaten
// stehen schon im Satz davor). Nur wenn das Subjekt vor dem ersten Verb steht und kein Satzende enthält.
const SUBJECT =
  /^(.{1,180}?)\s(war|ist|wurde|gilt|galt|lebte|gehörte|arbeitete|zählt|zählte)\s/;
function withPronoun(bio, gender) {
  const p = gender === "männlich" ? "Er" : gender === "weiblich" ? "Sie" : null;
  const m = p && bio.match(SUBJECT);
  // Satzende im Subjekt? Abkürzungen („geb.“, „bzw.“, „verh.“ …) zählen nicht
  const subj =
    m &&
    m[1].replace(/\b(geb|bzw|verh|wiss|eigtl|gest|gen|evtl|ca|Dr|Prof)\./g, "");
  if (!m || /[a-zäöüß]{3}[.!?]\s+\p{Lu}/u.test(subj)) return bio;
  return `${p} ${bio.slice(m[1].length + 1)}`;
}

/** „[Werk] erschien [Jahr] beim Verlag [Verlag] in [Ort].“ – Werk und Verlag kursiv (rich = JSX, sonst Text für
 *  aria-label); für Bücher ohne Werktext; nur mit den bekannten Teilen */
function workSentence(b, rich = false) {
  const it = (t) => (rich ? <i>{t}</i> : t);
  if (b.ban_scope === "Gesamtwerk" || !b.title) return null;
  // Verlagsnamen sind ausgeschrieben (scripts/publishers.mjs), immer als „beim Verlag …“
  const name = (b.publisher ?? "").trim();
  const pub = name ? ["beim Verlag ", it(name)] : "";
  const place = b.place_name ?? b.place;
  const parts = [
    b.pub_year && String(b.pub_year),
    pub,
    place && `in ${place}`,
  ].filter(Boolean);
  if (!parts.length) return null;
  const out = [
    it(b.title),
    " erschien",
    ...parts.flatMap((p) => [" ", ...(Array.isArray(p) ? p : [p])]),
    ".",
  ];
  return rich ? out.map((p, i) => <span key={i}>{p}</span>) : out.join("");
}

// Text in Sätze teilen; Punkte nach Zahlen, Einzelbuchstaben und gängigen Abkürzungen beenden keinen Satz
const ABBR =
  /(?:^|[\s(/])(?:\d+|\p{L}|[IVXLC]+|Kr|Th|eigentl|Ing|geb|bzw|Dr|Prof|St|ca|vgl|usw|etc|Nr|Jh|Chr|evtl|sog|gest|verh|eigtl|Mio|Mrd|Hrsg|Bd|ehem|insb|ggf|spät|frz|engl|russ|lat)\.$/u;
function sentences(t) {
  if (!t) return [];
  const out = [];
  for (const p of t.split(/(?<=[.!?])\s+(?=[„»"\p{Lu}\d])/u)) {
    if (out.length && ABBR.test(out[out.length - 1]))
      out[out.length - 1] += " " + p;
    else out.push(p);
  }
  return out;
}

function Back({ b }) {
  const a = b.a;
  const places = placesOf(a).length > 0 || !!pubOf(b);
  const wiki =
    a?.dewiki_title &&
    `https://de.wikipedia.org/wiki/${encodeURIComponent(a.dewiki_title.replace(/ /g, "_"))}`;
  const bio = cleanBio(a?.bio);
  const name = [b.author_first, b.author_last].filter(Boolean).join(" ");
  // Wikipedia-Texte satzweise kürzen, bis alles ohne Scrollen auf die Rückseite passt: erst den längeren Text
  // (bis auf einen Satz), dann die Kurzbiografie ganz; reicht das nicht, darf der Text doch scrollen
  const bioS = useMemo(
    () => sentences(bio && a ? withPronoun(bio, a.gender) : null),
    [bio, a],
  );
  const descS = useMemo(() => sentences(b.description), [b.description]);
  const [keep, setKeep] = useState({
    bio: bioS.length,
    desc: descS.length,
    scroll: false,
  });
  const text = useRef(null);
  useLayoutEffect(() => {
    const el = text.current;
    if (!el || keep.scroll || el.scrollHeight <= el.clientHeight + 1) return;
    setKeep((k) => {
      if (k.desc > 1 && (k.desc >= k.bio || k.bio <= 1))
        return { ...k, desc: k.desc - 1 };
      if (k.bio > 1) return { ...k, bio: k.bio - 1 };
      if (k.bio === 1) return { ...k, bio: 0 };
      return { ...k, scroll: true };
    });
  }, [keep]);
  const bioText = bioS.slice(0, keep.bio).join(" ");
  const descText = descS.slice(0, keep.desc).join(" ");
  // Lebensdaten immer vorweg, die Wikipedia-Einleitung (falls vorhanden) mit „Er“/„Sie“ danach
  const author =
    a && [lifeSentence(a, name), bioText].filter(Boolean).join(" ");
  const work = !b.description && workSentence(b, true);
  // ohne jede Angabe: wenigstens sagen, was verboten wurde
  const fallback =
    !work &&
    !author &&
    !b.description &&
    (b.ban_scope === "Gesamtwerk" ? (
      `Verboten wurde das Gesamtwerk von ${a?.name_label ?? (name || "unbekannter Autor*in")}.`
    ) : (
      <>
        Zu <i>{b.title}</i> sind weder Verlag noch Erscheinungsjahr oder Ort
        bekannt.
      </>
    ));
  return (
    <div className="fb-scroll">
      <div ref={text} className={`fb-text${keep.scroll ? " scroll" : ""}`}>
        {work && <p>{work}</p>}
        {fallback && <p>{fallback}</p>}
        {author && (
          <p>
            {author}
            {bio && wiki && (
              <>
                {" "}
                <a
                  className="fb-src"
                  href={wiki}
                  target="_blank"
                  rel="noreferrer"
                >
                  Wikipedia
                </a>
              </>
            )}
          </p>
        )}
        {descText && (
          <p>
            {descText}{" "}
            <a
              className="fb-src"
              href={`https://${b.description_source}`}
              target="_blank"
              rel="noreferrer"
            >
              Wikipedia
            </a>
          </p>
        )}
      </div>
      {places && <PlacesMap a={a} b={b} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Aufklappen / Zuklappen
// ---------------------------------------------------------------------------------------------
/** close = true: von außen zuklappen (z. B. Scrollytelling ist zum nächsten Schritt weitergegangen) */
export function BookFlip({
  b,
  rect,
  colors,
  close: closeNow = false,
  onClose,
}) {
  const [phase, setPhase] = useState("start"); // start → open → closing
  const [T] = useState(targetRect);
  const closeBtn = useRef(null);
  // Transform, die das Buch in Endgröße auf die Lage des Covers im Regal bringt
  const fromT = rect
    ? `translate(${rect.left - T.left}px, ${rect.top - T.top}px) scale(${rect.width / T.w})`
    : "scale(.6)";
  useEffect(() => {
    const r = requestAnimationFrame(() =>
      requestAnimationFrame(() => setPhase("open")),
    );
    return () => cancelAnimationFrame(r);
  }, []);
  useEffect(() => {
    if (phase === "open") closeBtn.current?.focus({ preventScroll: true });
  }, [phase]);
  const close = () => {
    if (phase === "closing") return;
    setPhase("closing");
    setTimeout(onClose, MS + 40);
  };
  useEffect(() => {
    if (closeNow) close();
  }, [closeNow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  });
  const open = phase === "open";
  const fill = colors.fill.get(b.cl),
    ink = colors.ink.get(b.cl);
  return (
    <div
      className={`flip-wrap${open ? " open" : ""}`}
      onClick={close}
      role="dialog"
      aria-modal="true"
      aria-label={`${b.title} – Rückseite`}
    >
      <div
        className="flip"
        onClick={(e) => e.stopPropagation()}
        style={{
          left: T.left,
          top: T.top,
          width: T.w,
          height: T.h,
          transform: open ? "none" : fromT,
          "--ms": `${MS}ms`,
        }}
      >
        <button
          ref={closeBtn}
          className="fb-close"
          onClick={close}
          aria-label="Buch schließen"
        >
          <span className="ms" aria-hidden="true">
            close
          </span>
        </button>
        <div
          className="flip-inner"
          style={{ transform: open ? "rotateY(180deg)" : "none" }}
        >
          <div
            className={`flip-face front cover${b.a?.image_thumb ? " has-img" : ""}`}
            style={{ background: fill, color: ink, "--k": T.w / NEAR.base }}
          >
            <CoverFace b={b} />
          </div>
          <div
            className="flip-face back"
            style={{
              background: fill,
              color: ink,
              "--bg": fill,
              "--k": T.w / NEAR.base,
            }}
          >
            <Back b={b} />
            <span
              className="cv-tex"
              style={{ backgroundImage: `url(${textureOf(b)})` }}
              aria-hidden="true"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
