// Seite: Hero („Bibliothek verbannter Bücher“) → Intro-Spalte mit Foto → Scrollytelling über dem festgehaltenen
// Bücherregal → „Selbst entdecken“: dieselbe Grafik noch einmal, jetzt voll bedienbar.
// Grafik-Leiste: links „Geordnet nach …“ (im Story-Teil als Text, in der Erkundung als Auswahl), Mitte Themen-Chips
// (ab Einführung der Themen; in der Erkundung Klick = nur dieses Thema), rechts Suche (runder Knopf → Eingabe).
// Schritte in STEPS (Text + Zielzustand der Bühne), Beispielbücher über ihre ID in EXAMPLES;
// fehlt eine ID, wird ein passendes Buch gesucht. Texte zu Übersichten stehen mittig, zu Nahansichten links.
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useData } from "./data.js";
import { BookFlip } from "./BookFlip.jsx";
import { ALL_CLUSTERS, inkVar } from "./clusters.js";
import {
  prepareBooks,
  GROUPINGS,
  groupingsFor,
  onBurnList,
  LABEL,
  COLOR,
} from "./groupings.js";
import { ShelfStage, useColors, makeSeq, nf } from "./ShelfStage.jsx";

// Alternativen (IDs): kom 12382 Vogeler »Reise durch Russland«, 12367 Ibárruri »Wir werden siegen«, 13567 Pannekoek »Marxismus und Darwinismus« (verbrannt);
// frau 1909 Reicke »Die Frauenbewegung«, 9724 Sanger »Zwangs-Mutterschaft«, 235 Havelock Ellis »Die Homosexualität«, 10963 Weirauch »Der Skorpion«;
// ns 13057 Hitler »Mon combat« (franz. Auszüge), 1090 Wagener »Nationalsozialistische Wirtschaftsauffassung«;
// lit 4795 Jack London »Martin Eden« (verbrannt, ohne Porträt)
const EXAMPLES = {
  kom: [13906, (b) => b.cl === "kom" && b.a?.image_thumb && b.pub_year], // Walter Ulbricht: Revolutionäre Streikführung (1930)
  frau: [12103, (b) => b.cl === "sex" && b.a?.image_thumb], // Johanna Elberskirchen: Die Liebe des dritten Geschlechts (1904)
  ns: [1897, (b) => b.cl === "ns" && b.pub_year], // Rudolf von Sebottendorf: Bevor Hitler kam (1933)
  lit: [7249, (b) => b.cl === "lit" && onBurnList(b) && b.a?.image_thumb], // Ernest Hemingway: In einem anderen Land – Schwarze Listen 1933
  ges: [13960, (b) => b.ban_scope === "Gesamtwerk" && b.a?.image_thumb], // Bertolt Brecht: Sämtliche Schriften
};
// Hero: Titel-Schriftzug (SVG) und vier freigestellte Cover (public/img/hero) an den Ecken, gedreht und teils
// angeschnitten. Lage in % der Hero-Fläche (Mittelpunkt), Breite in vw, Drehung in Grad – nach dem Entwurf (1200 × 700).
const HERO_BOOKS = [
  // nach dem Entwurf vermessen; x/y = Mittelpunkt in %, w = Breite in vw (über die Höhe gedeckelt), r = Drehung.
  // m = Lage auf dem Handy (nach eigenem Entwurf, w in vw); ohne m wird das Buch auf dem Handy ausgeblendet.
  {
    src: "szittya-selbstmoerderbuch-1925.png",
    alt: "Emil Szittya: Das Selbstmörderbuch (1925)",
    x: 15.5,
    y: 11,
    w: 13.1,
    r: -17,
    m: { x: 31.2, y: 10.7, w: 30, r: 20 },
  },
  {
    src: "pinner-tannerhuette-1932.png",
    alt: "Felix Pinner: Tannerhütte (1932)",
    x: 60,
    y: 6,
    w: 12.4,
    r: -117,
    m: { x: 93, y: 22.5, w: 30.5, r: -44 },
  },
  {
    src: "kaestner-fliegendes-klassenzimmer.png",
    alt: "Erich Kästner: Das fliegende Klassenzimmer (1933)",
    x: 91.9,
    y: 21.6,
    w: 14,
    r: -24,
  },
  {
    src: "bruegel-kautsky-deutsche-sozialismus-1931.png",
    alt: "Fritz Brügel, Benedikt Kautsky: Der deutsche Sozialismus (1931)",
    x: -5.4,
    y: 49.7,
    w: 12.5,
    r: 28,
    m: { x: -2.9, y: 69.1, w: 29, r: 24 },
  },
  {
    src: "barth-theologische-existenz-heute.png",
    alt: "Karl Barth: Theologische Existenz heute (1933)",
    x: 12.8,
    y: 73,
    w: 15,
    r: 55,
  },
  {
    src: "kafka-amerika-1927.png",
    alt: "Franz Kafka: Amerika (1927)",
    x: 87.7,
    y: 72,
    w: 16,
    r: 11,
  },
];
const img = (f) => `${import.meta.env.BASE_URL}img/hero/${f}`;
// Platz, den die Textkarten der Nahansicht verdecken: wird je Schritt gemessen (siehe cardSpace in Story);
// diese Werte gelten nur, bis gemessen ist
const CARD_SPACE = 510; // px links (Desktop)
const CARD_SPACE_MOBILE = 330; // px unten (Handy)
const CARD_GAP = 20; // Abstand zwischen Karte und hervorgehobenem Buch
// Suche ohne Umlaut-Unterschied (Nachnamen im Datensatz transliteriert: „Kaestner“)
const fold = (s) =>
  s
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss");

// Sprung innerhalb der Seite (weich, ohne die Adresse zu ändern – ein Hash-Wechsel setzt die Seite sonst nach oben)
const jumpTo = (id) => (e) => {
  e.preventDefault();
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: "smooth", block: "start" });
};

// Quellen für Aussagen in Intro und Story: hochgestellte Zahl im Text (<Fn k="…" />), Liste unter „Methodik und Quellen“.
// Nummer = Position in NOTES; Reihenfolge = erstes Vorkommen im Text.
const NOTES = [
  {
    k: "zfg",
    short: "#ZumFeindGemacht: Verfolgte Schriftsteller:innen zur NS-Zeit",
    ref: (
      <>
        #ZumFeindGemacht: <i>Verfolgte Schriftsteller:innen zur NS-Zeit</i>.
      </>
    ),
    href: "https://www.zumfeindgemacht.de/verfolgte-schriftstellerinnen/",
  },
  {
    k: "lemo-ulbricht",
    short:
      "Andreas Michaelis: Walter Ulbricht, LeMO, Deutsches Historisches Museum",
    ref: (
      <>
        Andreas Michaelis: <i>Walter Ulbricht</i>. In: LeMO – Lebendiges Museum
        Online, Deutsches Historisches Museum, 2017.
      </>
    ),
    href: "https://www.dhm.de/lemo/biografie/walter-ulbricht",
  },
  {
    k: "bonn",
    short: "Monika Hennigs: Johanna Elberskirchen, Bonner Frauenorte",
    ref: (
      <>
        Monika Hennigs: <i>Johanna Elberskirchen (1864 bis 1943)</i>. In: Bonner
        Frauen(orte), Haus der FrauenGeschichte Bonn.
      </>
    ),
    href: "https://www.bonn.de/themen-entdecken/soziales-gesellschaft/bonner-frauenorte/Johanna-Elberskirchen.php",
  },
  {
    k: "mhs",
    short:
      "Tatjana Eggeling: Johanna Elberskirchen, Bundesstiftung Magnus Hirschfeld",
    ref: (
      <>
        Tatjana Eggeling: <i>Johanna Elberskirchen</i>. In: LSBTIQ-Biografien,
        Bundesstiftung Magnus Hirschfeld.
      </>
    ),
    href: "https://mh-stiftung.de/en/projects/lsbtiq-biographies/johanna-elberskirchen/",
  },
  {
    k: "nsdoku",
    short:
      "Sabine Schalm: Rudolf von Sebottendorf, NS-Dokumentationszentrum München",
    ref: (
      <>
        Sabine Schalm: <i>Rudolf von Sebottendorf</i>. In: Lexikon des
        NS-Dokumentationszentrums München, 2025.
      </>
    ),
    href: "https://www.nsdoku.de/lexikon/artikel/sebottendorf-rudolf-von-768",
  },
  {
    k: "hlb",
    short:
      "Hermann Gilbhard: Thule-Gesellschaft, 1918–1933, Historisches Lexikon Bayerns",
    ref: (
      <>
        Hermann Gilbhard: <i>Thule-Gesellschaft, 1918–1933</i>. In: Historisches
        Lexikon Bayerns, 2006.
      </>
    ),
    href: "https://www.historisches-lexikon-bayerns.de/Lexikon/Thule-Gesellschaft,_1918-1933",
  },
  {
    k: "lemo-brecht",
    short:
      "Kai-Britt Albrecht, Antonia Meiners, Lutz Walther: Bertolt Brecht, LeMO, Deutsches Historisches Museum",
    ref: (
      <>
        Kai-Britt Albrecht, Antonia Meiners, Lutz Walther: <i>Bertolt Brecht</i>
        . In: LeMO – Lebendiges Museum Online, Deutsches Historisches Museum,
        2021.
      </>
    ),
    href: "https://www.dhm.de/lemo/biografie/bertolt-brecht",
  },
  {
    k: "daten",
    short: "Eigene Auswertung des Datensatzes",
    ref: (
      <>
        Eigene Auswertung des Datensatzes: Berlin (1.051 Titel) und Leipzig
        (400) sind die häufigsten Verlagsorte. Von den ab 1933 erschienenen
        Titeln kamen 208 bei der Verlagsgenossenschaft ausländischer Arbeiter in
        Moskau heraus, mehr als bei jedem anderen Verlag.
      </>
    ),
  },
  {
    k: "bpb",
    short:
      "Thomas Aust: Literatur und Presse, Bundeszentrale für politische Bildung",
    ref: (
      <>
        Thomas Aust: <i>Literatur und Presse</i>. In: Dossier
        Nationalsozialismus, Bundeszentrale für politische Bildung, 2008.
      </>
    ),
    href: "https://www.bpb.de/themen/nationalsozialismus-zweiter-weltkrieg/dossier-nationalsozialismus/39570/literatur-und-presse/",
  },
];
const NOTE_NR = new Map(NOTES.map((n, i) => [n.k, i + 1]));
/** hochgestellter Quellenverweis (eine oder mehrere Quellen: k="x" oder k={["x", "y"]}), springt zur Quellenliste */
const Fn = ({ k }) => (
  <sup className="fn">
    {[].concat(k).map((key, i) => (
      <Fragment key={key}>
        {i > 0 && ","}
        <a
          href={`#quelle-${key}`}
          onClick={jumpTo(`quelle-${key}`)}
          title={NOTES[NOTE_NR.get(key) - 1].short}
          aria-label={`Quelle ${NOTE_NR.get(key)}`}
        >
          {NOTE_NR.get(key)}
        </a>
      </Fragment>
    ))}
  </sup>
);

const SearchIcon = () => (
  <span className="ms" aria-hidden="true">
    search
  </span>
);

const useMobile = () => {
  const [m, setM] = useState(() => matchMedia("(max-width: 800px)").matches);
  useEffect(() => {
    const mq = matchMedia("(max-width: 800px)"),
      on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
};

/** „Geordnet nach“-Auswahl: eigenes Aufklappmenü statt <select>, damit sich die Optionen gestalten lassen.
 *  Tastatur: ↑/↓ wählen vor, Enter/Leertaste übernimmt, Esc schließt. */
function GroupSelect({ value, onChange }) {
  const opts = groupingsFor("regal");
  const cur = Math.max(
    0,
    opts.findIndex(([k]) => k === value),
  );
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(cur);
  const wrap = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => {
      if (!wrap.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const pick = (i) => {
    setOpen(false);
    if (opts[i][0] !== value) onChange(opts[i][0]);
  };
  const onKey = (e) => {
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d) {
      e.preventDefault();
      e.stopPropagation(); // nicht das Regal verschieben
      if (!open) {
        setHi(cur);
        setOpen(true);
      } else setHi((h) => (h + d + opts.length) % opts.length);
    } else if (open && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      pick(hi);
    } else if (open && e.key === "Escape") {
      e.stopPropagation(); // nicht die Nahansicht verlassen
      setOpen(false);
    }
  };
  return (
    <span className="gsel" ref={wrap}>
      <button
        type="button"
        className="gsel-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Geordnet nach"
        aria-activedescendant={open ? `gsel-${opts[hi][0]}` : undefined}
        onClick={() => {
          setHi(cur);
          setOpen((o) => !o);
        }}
        onKeyDown={onKey}
      >
        {opts[cur][1][0]}
        <svg className="gsel-arrow" viewBox="0 0 10 6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" />
        </svg>
      </button>
      {open && (
        <ul className="gsel-list" role="listbox" aria-label="Geordnet nach">
          {opts.map(([k, [label]], i) => (
            <li
              key={k}
              id={`gsel-${k}`}
              role="option"
              aria-selected={i === cur}
              className={i === hi ? "hi" : undefined}
              onPointerEnter={() => setHi(i)}
              onClick={() => pick(i)}
            >
              {label}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

/** Leiste über der Grafik. live = bedienbar (Erkundung) */
function StageBar({ groupBy, onGroup, chips, live, only, onOnly, search }) {
  return (
    <div className="stage-bar">
      <span className="order">
        Geordnet nach{" "}
        {live ? (
          <GroupSelect value={groupBy} onChange={onGroup} />
        ) : (
          <span>{GROUPINGS[groupBy][0]}</span>
        )}
      </span>
      <div
        className={`chips${chips ? " show" : ""}${live ? " live" : ""}`}
        role="group"
        aria-label="Nur ein Thema zeigen"
        aria-hidden={!chips}
      >
        {ALL_CLUSTERS.map(([k, label]) => {
          const isOff = live && only && only !== k;
          return (
            <button
              key={k}
              className={`chip${isOff ? " off" : ""}`}
              style={{ "--c": COLOR.get(k), "--ink": inkVar(k) }}
              aria-pressed={live && only === k}
              disabled={!live}
              tabIndex={chips && live ? 0 : -1}
              onClick={() => onOnly?.(k)}
            >
              {label}
            </button>
          );
        })}
        {live && only && (
          <button className="linkbtn" onClick={() => onOnly(null)}>
            alle zeigen
          </button>
        )}
      </div>
      <span className="bar-right">{search}</span>
    </div>
  );
}

export default function Story() {
  const data = useData();
  const colors = useColors();
  const mobile = useMobile();
  const B = useMemo(() => (data ? prepareBooks(data) : []), [data]);
  const byId = useMemo(() => new Map(B.map((b) => [b.id, b])), [B]);
  const ex = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(EXAMPLES).map(([k, [id, f]]) => {
          const b = byId.get(id);
          return [k, b && f(b) ? b : B.find(f)];
        }),
      ),
    [B, byId],
  );
  const [sel, setSel] = useState(null);

  // Kennzahlen für die Texte
  const facts = useMemo(() => {
    if (!B.length) return null;
    const counts = new Map();
    for (const b of B) counts.set(b.cl, (counts.get(b.cl) ?? 0) + 1);
    const themes = ALL_CLUSTERS.filter(([k]) => k !== "rest").map(([k]) => k);
    const places = GROUPINGS.place[1](B).filter((g) => !g.key.startsWith("__"));
    return {
      n: B.length,
      counts,
      noAuthor: B.filter((b) => !b.author_last && !b.author_first).length,
      ges: B.filter((b) => b.src === "ges").length,
      burn: B.filter(onBurnList).length,
      litLargest: themes.every(
        (k) => k === "lit" || (counts.get(k) ?? 0) < (counts.get("lit") ?? 0),
      ),
      places,
      noPlace: B.filter((b) => !b.place_qid).length,
      peakYear: [
        ...B.reduce(
          (m, b) =>
            b.pub_year ? m.set(b.pub_year, (m.get(b.pub_year) ?? 0) + 1) : m,
          new Map(),
        ),
      ].sort((x, y) => y[1] - x[1])[0],
      from33: B.filter((b) => b.pub_year >= 1933).length,
      noYear: B.filter((b) => !b.pub_year).length,
    };
  }, [B]);

  const near = (id) => ({
    groupBy: "author",
    colored: true,
    mode: "near",
    focusId: id,
    pan: "glide",
  });
  const STEPS = useMemo(
    () =>
      !facts
        ? []
        : [
            {
              target: { groupBy: "author", colored: false, mode: "overview" },
              spacer: true,
            }, // erst nur die Grafik
            {
              target: { groupBy: "author", colored: false, mode: "overview" },
              body: (
                <>
                  <h2>Die Bibliothek</h2>
                  <p>
                    Insgesamt enthält die <i>Bibliothek verbotener Bücher</i>{" "}
                    {nf.format(facts.n)} Einträge. Jedes Rechteck steht für ein
                    Buch oder ein Gesamtwerk einer Autor*in.
                  </p>
                </>
              ),
            },
            {
              target: { groupBy: "author", colored: true, mode: "overview" },
              chips: true,
              body: (
                <>
                  <h2>Themen</h2>
                  <p>
                    Die enthaltenen Themen sind vielfältig und die Gründe für
                    die Verbote nicht immer offensichtlich. Für einen besseren
                    Überblick wurden die Werke nach Themenbereichen gruppiert.
                    Die Farben der Rechtecke entsprechen den Themen, die in der
                    Legende oben benannt werden. Schauen wir uns ein paar Werke
                    aus der Nähe an.
                  </p>
                </>
              ),
            },
            {
              target: near(ex.kom?.id),
              focus: ex.kom?.id,
              chips: true,
              body: (
                <>
                  <p>
                    Viele der verbotenen Bücher waren politisch motiviert und
                    behandeln sozialistische Theorie oder bezogen sich auf
                    kommunistische Bewegungen der Zeit. Darunter ist auch{" "}
                    <i>Revolutionäre Streikführung</i> von Walter Ulbricht.
                    Dieser war damals Reichstagsabgeordneter der KPD, später
                    Staats- und Parteichef der DDR.
                    <Fn k="lemo-ulbricht" />
                  </p>
                </>
              ),
            },
            {
              target: near(ex.frau?.id),
              focus: ex.frau?.id,
              chips: true,
              body: (
                <>
                  <p>
                    Verboten wurden auch Bücher über Sexualität und die Rolle
                    der Frau in der Gesellschaft. Die Schriftstellerin Johanna
                    Elberskirchen setzte sich für die Rechte von Frauen und
                    Homosexuellen ein und schrieb schon 1904 über{" "}
                    <i>Die Liebe des dritten Geschlechts</i>. Ungewöhnlich für
                    eine Frauenrechtlerin ihrer Zeit trat sie offen für die
                    Emanzipation von Lesben und Schwulen ein.
                    <Fn k={["bonn", "mhs"]} />
                  </p>
                </>
              ),
            },
            {
              target: near(ex.ns?.id),
              focus: ex.ns?.id,
              chips: true,
              body: (
                <>
                  <p>
                    Nicht nur Feinde des Nationalsozialismus wurden verboten.
                    Rudolf von Sebottendorf war Gründer der antisemitischen
                    Thule-Gesellschaft und beschrieb 1933 in{" "}
                    <i>Bevor Hitler kam</i> seine Rolle als Wegbereiter der
                    NSDAP. Damit fiel er bei den neuen Machthabern in Ungnade,
                    das Buch wurde vorübergehend verboten.
                    <Fn k={["nsdoku", "hlb"]} />
                  </p>
                </>
              ),
            },
            {
              target: near(ex.lit?.id),
              focus: ex.lit?.id,
              chips: true,
              body: (
                <>
                  <p>
                    Neben Sachbüchern, wurden auch Romane, Erzählungen, Gedichte
                    oder Dramen verboten. Ein prominentes Beispiel ist der
                    Antikriegsroman <i>In einem anderen Land</i> von Ernest
                    Hemingway. Dieser stand auch auf den <i>Schwarzen Listen</i>{" "}
                    von 1933, die Grundlage der öffentlichen Bücherverbrennungen
                    waren. Werke, die auf diesen Listen standen, werden in der
                    Bibliothek als ›verbrannt‹ markiert.
                  </p>
                </>
              ),
            },
            {
              target: near(ex.ges?.id),
              focus: ex.ges?.id,
              chips: true,
              body: (
                <>
                  <p>
                    {nf.format(facts.ges)} Einträge verbieten kein einzelnes
                    Buch, sondern sämtliche Schriften einer Autor*in. Zu diesen
                    Autor*innen gehörten Franz Kafka, Albert Einstein und Erich
                    Kästner. Auch das Gesamtwerk von Bertolt Brecht wurde
                    verboten. Brecht verließ Deutschland schon am Tag nach dem
                    Reichstagsbrand 1933.
                    <Fn k="lemo-brecht" />
                  </p>
                </>
              ),
            },
            {
              target: { groupBy: "year", colored: true, mode: "overview" },
              chips: true,
              body: (
                <>
                  <h2>Erscheinungsjahre</h2>
                  <p>
                    Die meisten Werke der Bibliothek wurden {facts.peakYear[0]}{" "}
                    veröffentlicht. {nf.format(facts.from33)} Bücher kamen erst
                    ab 1933 heraus. Die Liste wurde bis 1938 fortgeschrieben und
                    erfasste auch Neuerscheinungen.
                  </p>
                </>
              ),
            },
            {
              target: { groupBy: "place", colored: true, mode: "overview" },
              chips: true,
              body: (
                <>
                  <h2>Verlage</h2>
                  <p>
                    {" "}
                    Die Bibliothek enthält auch Infos über die Verlage und deren
                    Standorte. Berlin und Leipzig waren wichtige Verlagsstädte.
                    Nach der Machtübernahme der Nationalsozialisten 1933 wurden
                    viele Verlage geschlossen, weshalb ab dieser Zeit
                    ausländische Verläge wie die Verlagsgenossenschaft
                    ausländischer Arbeiter aus Moskau immer relevanter wurden.
                    <Fn k={["daten", "bpb"]} />
                  </p>
                </>
              ),
            },
          ],
    [facts, ex],
  );

  // aktiver Schritt: der, dessen Abschnitt die Bildschirmmitte kreuzt
  const [active, setActive] = useState(0);
  const stepRefs = useRef([]);
  useEffect(() => {
    if (!STEPS.length) return;
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es)
          if (e.isIntersecting) setActive(Number(e.target.dataset.i));
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    stepRefs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [STEPS.length]);
  // je Schritt den von der Textkarte verdeckten Platz messen (Desktop: bis zur rechten Kante der Karte,
  // Handy: Kartenhöhe + Abstand zum unteren Rand); vorab für alle Karten, weil das Regal beim Hineinzoomen
  // nur einmal ausgerichtet wird
  const [cardSpace, setCardSpace] = useState([]);
  useLayoutEffect(() => {
    if (!STEPS.length) return;
    const measure = () =>
      setCardSpace(
        stepRefs.current.map((el) => {
          const card = el?.querySelector(".step-card");
          if (!card) return null;
          if (mobile) {
            const below = parseFloat(getComputedStyle(el).paddingBottom) || 0;
            return Math.round(card.offsetHeight + below + CARD_GAP);
          }
          return Math.round(card.getBoundingClientRect().right + CARD_GAP);
        }),
      );
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [STEPS, mobile]);

  // im Scrollytelling geöffnetes Buch: beim Wechsel zum nächsten Schritt wieder zuklappen
  const storyFlipDone = sel?.step != null && sel.step !== active;

  if (!data || !STEPS.length)
    return <div className="loading">Daten werden geladen …</div>;
  const step = STEPS[active] ?? STEPS[0];
  const avoid = mobile
    ? { avoidBottom: cardSpace[active] ?? CARD_SPACE_MOBILE }
    : { avoidLeft: cardSpace[active] ?? CARD_SPACE };
  const target =
    step.target.mode === "near" ? { ...step.target, ...avoid } : step.target;
  const dim = step.focus != null ? (b) => b.id !== step.focus : null;
  const s = sel && byId.get(sel.id);

  return (
    <main className="story-page">
      <header className="hero">
        {HERO_BOOKS.map((h) => (
          <div
            key={h.src}
            className={`hero-book${h.m ? "" : " desk"}`}
            style={{
              "--x": `${h.x}%`,
              "--y": `${h.y}%`,
              "--w": h.w,
              "--r": `${h.r}deg`,
              ...(h.m && {
                "--xm": `${h.m.x}%`,
                "--ym": `${h.m.y}%`,
                "--wm": h.m.w,
                "--rm": `${h.m.r}deg`,
              }),
            }}
          >
            <img src={img(h.src)} alt={h.alt} />
          </div>
        ))}
        <h1 className="hero-head">
          <img
            className="hero-title"
            src={img("title.svg")}
            alt="Bibliothek verbotener Bücher"
          />
        </h1>
        <div className="hero-below">
          <i className="sp" />
          <span className="hero-line" aria-hidden="true" />
          <i className="sp in" />
          <p className="hero-sub">
            Eine Übersicht über mehr als 4.000 Bücher, die während des
            NS‑Regimes in Deutschland verboten wurden.
          </p>
          <i className="sp in" />
          <span className="scroll-cue" aria-hidden="true" />
          <i className="sp" />
        </div>
      </header>

      <section className="intro-col">
        <p className="lede">
          Um die NS-Ideologie in der Bevölkerung zu verbreiten, gründete
          Propagandaminister Joseph Goebbels 1933 die
          Reichs&shy;schrifttums&shy;kammer. Diese gab ab 1935 die{" "}
          <i>Liste des schädlichen und unerwünschten Schrifttums</i> heraus. Sie
          enthielt über 500 Autor*innen und über 4.000 Bücher, die fortan nicht
          mehr verlegt, verkauft oder in Bibliotheken verliehen werden durften.
          Darunter waren Werke jüdischer oder opositioneller Autor*innen, aber
          auch Antikriegsliteratur und Bücher über Sexualität oder die Rolle der
          Frau.
          <Fn k="zfg" />
        </p>
        <figure className="intro-photo list">
          <img
            src={`${import.meta.env.BASE_URL}img/liste-schaedliches-schrifttum-1935.jpg`}
            alt="Titelblatt: »Streng vertraulich! Nur für den Dienstgebrauch. Liste 1 des schädlichen und unerwünschten Schrifttums«, herausgegeben von der Reichsschrifttumskammer, Stand vom Oktober 1935, mit Stempeln der Universitätsbibliothek Münster"
          />
          <figcaption>
            Erste <i>Liste des schädlichen und unerwünschten Schrifttums</i> der
            Reichsschrifttumskammer von 1935
          </figcaption>
        </figure>
        <p className="lede">
          Die vollständige Liste ist heute als offener Datensatz bei{" "}
          <a
            href="https://daten.berlin.de/datensaetze/simple_search_wwwberlindeverbanntebuechersuche"
            target="_blank"
            rel="noreferrer"
          >
            Berlin Open Data
          </a>{" "}
          verfügbar und wird auf dieser Website als interaktive Bibliothek
          gezeigt. Scrolle weiter, um mehr über die Bibliothek zu erfahren, oder{" "}
          <a href="#erkunden" onClick={jumpTo("erkunden")}>
            springe direkt zur interaktiven Darstellung
          </a>
          , um die Bücher selbst zu erkunden. Mehr zur Methodik und Quellen
          findest du am{" "}
          <a href="#methodik" onClick={jumpTo("methodik")}>
            Ende der Seite
          </a>
          .
        </p>
      </section>

      <section
        className="story"
        aria-label="Bücherregal: Geschichte in Schritten"
      >
        <div className="story-graphic">
          <StageBar
            groupBy={step.target.groupBy}
            chips={!!step.chips}
            live={false}
          />
          <ShelfStage
            B={B}
            colors={colors}
            target={target}
            dim={dim}
            clickIds={step.focus != null ? [step.focus] : null}
            openId={s ? s.id : null}
            onOpen={(id, rect) => setSel({ id, rect, step: active })}
          />
        </div>
        <div className="story-steps">
          {STEPS.map((st, i) => (
            <div
              key={i}
              className={`step${i === active ? " on" : ""}${st.target.mode === "near" ? " side" : " center"}${st.spacer ? " spacer" : ""}`}
              data-i={i}
              ref={(el) => {
                stepRefs.current[i] = el;
              }}
            >
              {st.body && (
                <div className="step-card">
                  {st.body}
                  {st.focus != null && (
                    <p className="step-hint">
                      <span className="ms" aria-hidden="true">
                        touch_app
                      </span>
                      Klicke auf das Buch, um es umzudrehen.
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <Explore
        B={B}
        colors={colors}
        openId={s ? s.id : null}
        onOpen={(id, rect) => setSel({ id, rect })}
      />

      {s && (
        <BookFlip
          key={s.id}
          b={s}
          rect={sel.rect}
          colors={colors}
          close={storyFlipDone}
          onClose={() => setSel(null)}
        />
      )}

      <Sources B={B} />

      <footer className="imprint" aria-label="Impressum">
        <a href="https://honigmitoe.de" target="_blank" rel="noreferrer">
          <img
            className="imprint-logo"
            src={`${import.meta.env.BASE_URL}img/honig_mit_oe_wortbild_RZ.svg`}
            alt="Honig mit Ö"
          />
        </a>
        <p>
          Konzept, Datenaufbereitung, Gestaltung und Programmierung von{" "}
          <a href="https://honigmitoe.de" target="_blank" rel="noreferrer">
            Tim Hönig
          </a>
          . <br />
          Stand Dezember 2026.
        </p>
      </footer>
    </main>
  );
}

// ---------------------------------------------------------------------------------------------
// Selbst entdecken: dieselbe Grafik, alles bedienbar
// ---------------------------------------------------------------------------------------------
function Explore({ B, colors, openId, onOpen }) {
  const [groupBy, setGroupBy] = useState("author");
  const [target, setTarget] = useState({
    groupBy: "author",
    colored: true,
    mode: "overview",
  });
  const [q, setQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [only, setOnly] = useState(null); // Chip-Auswahl: nur dieses Thema zeigen
  const [hit, setHit] = useState(-1);

  const ql = fold(q.trim());
  const match = useMemo(
    () =>
      ql.length < 2
        ? null
        : (b) =>
            fold(
              `${b.title} ${b.author_first ?? ""} ${b.author_last ?? ""} ${b.a?.name_label ?? ""} ${b.publisher ?? ""} ${b.place_name ?? b.place ?? ""}`,
            ).includes(ql),
    [ql],
  );
  // Chip-Auswahl: nur die Bücher dieses Themas stehen im Regal (die übrigen verschwinden); Suche blendet ab
  const shownB = useMemo(
    () => (only ? B.filter((b) => b.cl === only) : B),
    [B, only],
  );
  const dim = useMemo(() => (match ? (b) => !match(b) : null), [match]);
  const seq = useMemo(
    () => (shownB.length ? makeSeq(shownB, groupBy) : []),
    [shownB, groupBy],
  );
  const hits = useMemo(
    () => (match ? seq.filter((it) => !it.divider && !dim(it.b)) : []),
    [seq, match, dim],
  );
  useEffect(() => setHit(-1), [ql, groupBy, only]);

  // Nahansicht: Grafik so ausrichten, dass die Leiste (Ordnung, Chips) oben am Bildschirmrand steht
  const graphicRef = useRef(null);
  useEffect(() => {
    if (target.mode !== "near") return;
    const el = graphicRef.current;
    if (el && Math.abs(el.getBoundingClientRect().top) > 1)
      el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [target]);

  const changeGroup = (g) => {
    setGroupBy(g);
    setTarget({ groupBy: g, colored: true, mode: "overview" });
  };
  const nextHit = () => {
    if (!match || !hits.length) return;
    const k = (hit + 1) % hits.length;
    setHit(k);
    setTarget((t) => ({
      groupBy,
      colored: true,
      mode: "near",
      focusId: hits[k].b.id,
      pan: t.mode === "near",
      nonce: Date.now(),
    }));
  };
  const onPick = useCallback(
    (ux, rowf) =>
      setTarget({
        groupBy,
        colored: true,
        mode: "near",
        point: { ux, rowf },
        nonce: Date.now(),
      }),
    [groupBy],
  );
  const onOverview = useCallback(
    () => setTarget({ groupBy, colored: true, mode: "overview" }),
    [groupBy],
  );
  const close = () => {
    setQ("");
    setSearchOpen(false);
  };

  const search =
    searchOpen || q ? (
      <span className="search-box">
        <SearchIcon />
        <input
          autoFocus
          type="search"
          placeholder="Titel, Autor*in, Verlag, Ort …"
          value={q}
          aria-label="Suche im Regal"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") nextHit();
            if (e.key === "Escape") close();
          }}
          onBlur={() => {
            if (!q) setSearchOpen(false);
          }}
        />
        {match && (
          <span className="hits">
            {nf.format(hits.length)}
            {hits.length > 0 && (
              <>
                {" "}
                ·{" "}
                <button className="linkbtn" onClick={nextHit}>
                  {hit >= 0 ? `${hit + 1}/${hits.length}` : "zum ersten"} ↵
                </button>
              </>
            )}
          </span>
        )}
        <button
          className="search-close"
          aria-label="Suche schließen"
          onClick={close}
        >
          <span className="ms" aria-hidden="true">
            close
          </span>
        </button>
      </span>
    ) : (
      <button
        className="search-btn"
        aria-label="Suche öffnen"
        onClick={() => setSearchOpen(true)}
      >
        <SearchIcon />
      </button>
    );

  return (
    <section className="explore" aria-label="Regal frei erkunden">
      <div className="explore-head">
        <p>
          Erkunde die Bibliothek selbst. Ein Klick auf die Visualisierung zeigt
          die Bücher aus der Nähe. Ein weiterer Klick auf ein Buch zeigt alle
          vorhandenen Informationen über das entsprechende Werk.
        </p>
      </div>
      <div className="explore-graphic" id="erkunden" ref={graphicRef}>
        <StageBar
          groupBy={groupBy}
          onGroup={changeGroup}
          chips
          live
          only={only}
          onOnly={(k) => {
            setOnly((o) => (k == null || o === k ? null : k));
            // in der Nahansicht an den Anfang des (neuen) Regals springen
            setTarget((t) =>
              t.mode === "near"
                ? {
                    groupBy,
                    colored: true,
                    mode: "near",
                    point: { ux: 0, rowf: 0 },
                    pan: true,
                    nonce: Date.now(),
                  }
                : t,
            );
          }}
          search={search}
        />
        <ShelfStage
          B={shownB}
          colors={colors}
          target={target}
          dim={dim}
          interactive
          hitId={hit >= 0 ? hits[hit]?.b.id : null}
          openId={openId}
          onOpen={onOpen}
          onPick={onPick}
          onOverview={onOverview}
        />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Methodik und Quellen (unter der Erkundung)
// ---------------------------------------------------------------------------------------------
// Öffentliches Repository mit dem Quellcode (MIT-Lizenz) – vor der Einreichung eintragen
const REPO_URL = "https://github.com/TimTimson/bibliothek-verbotener-buecher";
const A = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);
function Sources({ B }) {
  const src = useMemo(() => {
    const m = new Map();
    for (const b of B)
      m.set(b.src ?? "none", (m.get(b.src ?? "none") ?? 0) + 1);
    return m;
  }, [B]);
  const n = (k) => nf.format(src.get(k) ?? 0);
  // Porträts, die auf Covern erscheinen (je Person einmal)
  const portraits = useMemo(() => {
    const m = new Map();
    for (const b of B)
      if (b.a?.image_thumb && !m.has(b.a.author_key))
        m.set(b.a.author_key, b.a);
    return [...m.values()].sort((x, y) =>
      (x.last_name ?? x.name_label ?? "").localeCompare(
        y.last_name ?? y.name_label ?? "",
        "de",
      ),
    );
  }, [B]);
  return (
    <section className="method" id="methodik" aria-labelledby="method-h">
      <h2 id="method-h">Methodik und Quellen</h2>

      <h3>Daten</h3>
      <p>
        Grundlage ist der Datensatz{" "}
        <A href="https://daten.berlin.de/datensaetze/simple_search_wwwberlindeverbanntebuechersuche">
          Liste der verbannten Bücher
        </A>{" "}
        des Landes Berlin auf daten.berlin.de. Er gibt die{" "}
        <i>Liste des schädlichen und unerwünschten Schrifttums</i> mit Stand
        1938 wieder. Nach dem Bereinigen leerer Zeilen und Dubletten bleiben{" "}
        {nf.format(B.length)} Einträge. Namen und Titel folgen der Schreibweise
        des Datensatzes (z.B. ›Kaestner‹). Angekürzte Verlage wurden in
        ausgeschriebener Version dargestellt.
      </p>

      <h3>Anreicherung</h3>
      <p>
        Autor*innen wurden automatisiert mit{" "}
        <A href="https://www.wikidata.org">Wikidata</A> und der Gemeinsamen
        Normdatei der Deutschen Nationalbibliothek (
        <A href="https://lobid.org/gnd">lobid-gnd</A>) abgeglichen. Dadurch
        wurden Lebensdaten, Sterbeorte und Porträts ergänzt. Die Angabe, ob ein
        Titel 1933 auf den <i>Schwarzen Listen</i> der Bücherverbrennungen
        stand, stammt aus der{" "}
        <A href="https://de.wikipedia.org/wiki/Liste_der_1933_verbrannten_B%C3%BCcher">
          Liste der 1933 verbrannten Bücher
        </A>{" "}
        der Wikipedia. Falls vorhanden wurden Werkbeschreibungen aus
        Wikipedia-Artikeln entnommen.
      </p>

      <h3>Themen</h3>
      <p>
        Die Themen beruhen auf den Schlagwörtern (
        <A href="https://www.dnb.de/gnd">GND</A>) und Klassifikationen, mit
        denen Bibliotheken die Bücher erschlossen haben. Abgefragt wurden zuerst
        die Kataloge der{" "}
        <A href="https://www.dnb.de">Deutschen Nationalbibliothek</A> und des{" "}
        <A href="https://kxp.k10plus.de">K10plus</A>-Verbunds. Für Titel ohne
        passende Schlagwörter kamen die Verbundkataloge{" "}
        <A href="https://lobid.org/resources">lobid</A> (hbz) und{" "}
        <A href="https://www.bib-bvb.de/web/b3kat">B3Kat</A> (Bibliotheksverbund
        Bayern) hinzu.
        Wo kein Katalog weiterhalf, wurden Hinweise genutzt: Wörter im Titel,
        andere Werke derselben Person, der Verlag und die Parteizugehörigkeit
        laut <A href="https://www.wikidata.org">Wikidata</A>. Die automatischen
        Zuordnungen wurden stichprobenartig geprüft und bei Bedarf von Hand
        umsortiert.
      </p>

      <h3>Grenzen</h3>
      <p>
        Die Zuordnungen von Personen und Themen sind zum Großteil automatisch
        entstanden und nur stichprobenhaft geprüft. Einzelne Fehler sind
        wahrscheinlich. Wikidata und die Normdaten sind für bekannte Personen
        gut gepflegt, für weniger bekannte lückenhaft. Die Themen sind eine
        Einordnung für die Darstellung, keine bibliothekarische Klassifikation.
      </p>

      <h3>Werkzeuge und KI</h3>
      <p>
        Die Daten wurden mit Skripten in Node.js aufbereitet und angereichert.
        Die Website ist mit <A href="https://react.dev">React</A>,{" "}
        <A href="https://d3js.org">d3</A> und{" "}
        <A href="https://vite.dev">Vite</A> gebaut. Beim Programmieren der
        Website und der Aufbereitungsskripte, bei Vorschlägen für die
        automatische Themenzuordnung und bei der Suche nach Belegen für die
        Texte wurde das KI-Werkzeug{" "}
        <A href="https://www.anthropic.com/claude">Claude</A> (Anthropic) über
        Claude Code eingesetzt. Fragestellung, Auswahl der Daten und Beispiele,
        Gestaltung und Texte wurden selbst entschieden und verfasst. Die
        Ergebnisse wurden geprüft: Themenzuordnungen, die die KI als fraglich
        markiert hatte, wurden einzeln von Hand entschieden. Die Abgleiche mit
        Wikidata und GND wurden stichprobenartig gesichtet, und die Aussagen im
        Text sind mit Quellen belegt.
      </p>

      <h3>Lizenzen</h3>
      <p>
        Texte, Grafiken und Visualisierungen dieser Seite stehen unter{" "}
        <A href="https://creativecommons.org/licenses/by-sa/4.0/deed.de">
          CC BY-SA 4.0
        </A>{" "}
        (Namensnennung: Tim Hönig). Ausgenommen sind Bilder mit eigenen
        Lizenzangaben in den Bildnachweisen. Der Quellcode steht unter der{" "}
        <A href="https://opensource.org/license/mit">MIT-Lizenz</A>
        {REPO_URL && (
          <>
            {" "}
            und ist auf{" "}
            <A href={REPO_URL}>{REPO_URL.replace(/^https?:\/\//, "")}</A>{" "}
            veröffentlicht
          </>
        )}
        .
      </p>
      <p>
        Verwendete Daten: Liste der verbannten Bücher (
        <A href="https://daten.berlin.de/datensaetze/simple_search_wwwberlindeverbanntebuechersuche">
          daten.berlin.de
        </A>
        ); Wikidata, GND/lobid und die Katalogdaten der Deutschen
        Nationalbibliothek, des K10plus und des B3Kat (
        <A href="https://creativecommons.org/publicdomain/zero/1.0/deed.de">
          CC0
        </A>
        ); Texte aus der deutschsprachigen Wikipedia (
        <A href="https://creativecommons.org/licenses/by-sa/4.0/deed.de">
          CC BY-SA 4.0
        </A>
        , Autor*innen über den jeweils verlinkten Artikel); Kartendaten von{" "}
        <A href="https://www.naturalearthdata.com">Natural Earth</A>{" "}
        (gemeinfrei) über{" "}
        <A href="https://github.com/topojson/world-atlas">world-atlas</A> (ISC).
      </p>
      <p>
        Software und Schriften: React (MIT), d3 (ISC), topojson-client (ISC),
        Vite (MIT); <A href="https://fonts.google.com/specimen/Jost">Jost</A>{" "}
        von Owen Earl (
        <A href="https://openfontlicense.org">SIL Open Font License 1.1</A>),{" "}
        <A href="https://fonts.google.com/icons">Material Symbols</A> von Google
        (<A href="https://www.apache.org/licenses/LICENSE-2.0">Apache 2.0</A>).
      </p>

      <h3>Quellen im Text</h3>
      <ol className="notes">
        {NOTES.map((n) => (
          <li key={n.k} id={`quelle-${n.k}`}>
            {n.ref}
            {n.href && (
              <>
                {" "}
                <A href={n.href}>Online</A>, abgerufen am 5.12.2026.
              </>
            )}
          </li>
        ))}
      </ol>

      <h3>Bildnachweise</h3>
      <ul className="credits">
        <li>
          Liste 1 des schädlichen und unerwünschten Schrifttums,
          Reichsschrifttumskammer, Oktober 1935. Digitalisat:{" "}
          <A href="https://sammlungen.ulb.uni-muenster.de/hd/periodical/titleinfo/2539679">
            ULB Münster
          </A>
          ,{" "}
          <A href="https://creativecommons.org/publicdomain/mark/1.0/deed.de">
            Public Domain Mark 1.0
          </A>
          .
        </li>
        <li>
          Emil Szittya: Das Selbstmörderbuch, Verlag C. Weller &amp; Co.,
          Leipzig 1925.{" "}
          <A href="https://commons.wikimedia.org/wiki/File:Emil_Szittya_-_Das_Selbstm%C3%B6rderbuch_Ein_Beitrag_zur_Kulturgeschichte_aller_Zeiten_und_V%C3%B6lker,_1925.jpg">
            Wikimedia Commons
          </A>
          , gemeinfrei.
        </li>
        <li>
          Felix Pinner: Tannerhütte, 1932.{" "}
          <A href="https://commons.wikimedia.org/wiki/File:Felix_Pinner_Tannerh%C3%BCtte_1932_Einband.jpg">
            Wikimedia Commons
          </A>
          , gemeinfrei.
        </li>
        <li>
          Karl Barth: Theologische Existenz heute, 1933. Foto: Concord,{" "}
          <A href="https://commons.wikimedia.org/wiki/File:Theologische_Existenz_heute_1.jpg">
            Wikimedia Commons
          </A>
          ,{" "}
          <A href="https://creativecommons.org/licenses/by-sa/4.0/deed.de">
            CC BY-SA 4.0
          </A>
          ; freigestellt, die Bearbeitung steht unter derselben Lizenz.
        </li>
        <li>
          Franz Kafka: Amerika, 1927. Foto: H.-P. Haack,{" "}
          <A href="https://commons.wikimedia.org/wiki/File:Kafka_Amerika_1927.jpg">
            Wikimedia Commons
          </A>
          ,{" "}
          <A href="https://creativecommons.org/licenses/by/3.0/deed.de">
            CC BY 3.0
          </A>
          ; freigestellt.
        </li>
        <li>
          Erich Kästner: Das fliegende Klassenzimmer, Illustration: Walter
          Trier, Williams &amp; Co., Berlin 1933. Vorlage:{" "}
          <A href="https://picryl.com/media/buchdeckel-des-kinderbuchs-das-fliegende-klassenzimmer-4d059e">
            picryl
          </A>
          , gemeinfrei; freigestellt.
        </li>
        <li>
          Fritz Brügel, Benedikt Kautsky: Der deutsche Sozialismus von Ludwig
          Gall bis Karl Marx, Hess &amp; Co., Wien 1931.{" "}
          <A href="https://commons.wikimedia.org/wiki/File:Fritz_Br%C3%BCgel_Benedikt_Kautsky_Der_deutsche_Sozialismus_1931_Einband.jpg">
            Wikimedia Commons
          </A>
          , gemeinfrei; zugeschnitten.
        </li>
        <li>
          Karten auf den Buchrückseiten:{" "}
          <A href="https://www.naturalearthdata.com">Natural Earth</A>,
          gemeinfrei.
        </li>
        <li>
          Porträts der Autor*innen: Wikimedia Commons, einzeln nachgewiesen in
          der Liste unten.
        </li>
      </ul>
      <details className="portraits">
        <summary>
          Porträts ({nf.format(portraits.length)}) – Urheber*in und Lizenz
        </summary>
        <ul>
          {portraits.map((a) => (
            <li key={a.author_key}>
              {a.name_label}:{" "}
              <A href={a.image_page}>{a.image_artist || "unbekannt"}</A>
              {a.image_license ? `, ${a.image_license}` : ""}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
