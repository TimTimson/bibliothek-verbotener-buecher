// Reichert buecher.csv (Liste der verbannten Bücher, daten.berlin.de) mit offenen Daten an:
//   Autor*innen  → Wikidata + GND (via lobid.org): Geschlecht, Geburt/Tod (Datum, Ort, Koordinaten),
//                  Todesursache/-art, Staatsangehörigkeit, Berufe, Kurzbiografie (de.wikipedia)
//   Bücher       → Wikidata-Werk + Kurzbeschreibung aus de.wikipedia (falls ein Artikel existiert)
// Alle HTTP-Antworten werden in data/cache/ gespeichert – ein erneuter Lauf ist schnell und offline-fähig.
//
// Aufruf: node scripts/enrich.mjs
import fs from "node:fs";
import path from "node:path";
import {
  ROOT,
  parseCSV,
  toCSV,
  fetchJSON,
  sparql,
  pool,
  chunk,
  umlautVariants,
  norm,
  yearOf,
  sleep,
} from "./lib.mjs";
import {
  cleanTitle,
  banScope,
  banNote,
  isCamouflage,
  contributors,
  series,
  fixUmlauts,
} from "./clean.mjs";
import {
  findDnb,
  findK10,
  bkLabels,
  pagesOf,
  ddcToSachgruppe,
  SACHGRUPPEN,
} from "./catalog.mjs";
import { loadBurnLists, resolveQids, sameTitle } from "./burned.mjs";
import { cleanPlace, geocodePlaces } from "./places.mjs";
import { expandPublisher } from "./publishers.mjs";

const OUT_DATA = path.join(ROOT, "data");
const OUT_PUBLIC = path.join(ROOT, "public", "data");
fs.mkdirSync(OUT_PUBLIC, { recursive: true });

// Namensschlüssel für Vergleiche: Umlaute → ae/oe/ue, Akzente weg, nur Buchstaben.
const nameKey = (s) =>
  (s ?? "")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z]/g, "");

// ---------------------------------------------------------------------------------------------
// 1. Bücher laden, Autor*innen sammeln
// ---------------------------------------------------------------------------------------------
const raw = parseCSV(fs.readFileSync(path.join(ROOT, "buecher.csv"), "utf8"));
const removed = [];
// Leere Zeilen (weder Titel noch Name) und exakte Dubletten (alle Felder außer ID/Seitenzahl gleich) entfernen
const seen = new Map();
const books = [];
for (const b of raw) {
  if (
    !b.title.trim() &&
    !b.authorlastname.trim() &&
    !b.authorfirstname.trim()
  ) {
    removed.push({ id: b.id, reason: "leere Zeile" });
    continue;
  }
  const sig = JSON.stringify([
    b.authorfirstname,
    b.authorlastname,
    b.title,
    b.firsteditionpublisher,
    b.firsteditionpublicationplace,
    b.firsteditionpublicationyear,
    b.additionalinfos,
  ]);
  if (seen.has(sig)) {
    removed.push({ id: b.id, reason: `Dublette von #${seen.get(sig)}` });
    continue;
  }
  seen.set(sig, b.id);
  const authorName = [b.authorfirstname.trim(), b.authorlastname.trim()]
    .filter(Boolean)
    .join(" ");
  const title = cleanTitle(b.title, authorName);
  books.push({
    ...b,
    title_original: b.title,
    title,
    pub_year:
      yearOf(b.firsteditionpublicationyear) ??
      yearOf(b.secondeditionpublicationyear),
    author_key: b.authorlastname
      ? `${b.authorfirstname.trim()}|${b.authorlastname.trim()}`
      : null,
    ban_scope: banScope(title, b.additionalinfos),
    ban_note: banNote(b.additionalinfos),
    camouflage: isCamouflage(b.additionalinfos),
    contributor: contributors(b.additionalinfos),
    series: series(b.additionalinfos),
  });
}
console.log(
  `Bereinigung: ${removed.length} Zeilen entfernt (${removed.map((r) => "#" + r.id).join(", ")}), ` +
    `${books.filter((b) => b.title !== b.title_original).length} Titel korrigiert`,
);

const authors = new Map();
for (const b of books) {
  if (!b.author_key) continue;
  const a = authors.get(b.author_key) ?? {
    key: b.author_key,
    first: b.authorfirstname.trim(),
    last: b.authorlastname.trim(),
    titles: [],
    years: [],
  };
  a.titles.push(b.title);
  if (b.pub_year) a.years.push(b.pub_year);
  authors.set(b.author_key, a);
}
const authorList = [...authors.values()];
// Nur Autor*innen mit Vor- und Nachname werden abgeglichen – ein Nachname allein ist zu mehrdeutig.
const matchable = authorList.filter(
  (a) => a.first && a.first.replace(/\W/g, "").length > 1,
);
console.log(
  `${books.length} Bücher, ${authorList.length} Autor*innen, davon ${matchable.length} mit Vor- und Nachnamen`,
);

for (const a of matchable) {
  a.variants = [];
  // Vornamen auch ohne Initialen („Alexandra M.“ → „Alexandra“)
  const firsts = new Set(
    [a.first, a.first.replace(/\s*\b[A-ZÄÖÜ]\.\s*/g, " ").trim()].filter(
      (f) => f.replace(/\W/g, "").length > 1,
    ),
  );
  for (const f0 of firsts)
    for (const f of umlautVariants(f0))
      for (const l of umlautVariants(a.last)) a.variants.push({ f, l });
  a.keys = new Set(a.variants.map((v) => nameKey(v.f + v.l)));
}

// ---------------------------------------------------------------------------------------------
// 2. Kandidaten aus Wikidata (exakter Label-/Alias-Treffer, Mensch)
// ---------------------------------------------------------------------------------------------
console.log("Wikidata: Namensabgleich …");
const labelToAuthors = new Map();
for (const a of matchable)
  for (const v of a.variants) {
    const s = `${v.f} ${v.l}`;
    if (!labelToAuthors.has(s)) labelToAuthors.set(s, new Set());
    labelToAuthors.get(s).add(a);
  }
const lit = (s) => JSON.stringify(s);
const wdQidsByAuthor = new Map();
await pool(
  chunk([...labelToAuthors.keys()], 80),
  2,
  async (names) => {
    const values = names
      .flatMap((n) => ["de", "en", "mul"].map((l) => `${lit(n)}@${l}`))
      .join(" ");
    const r = await sparql(`SELECT DISTINCT ?name ?item WHERE {
    VALUES ?name { ${values} } ?item rdfs:label|skos:altLabel ?name . ?item wdt:P31 wd:Q5 . }`);
    for (const row of r.results.bindings) {
      const qid = row.item.value.split("/").pop();
      for (const a of labelToAuthors.get(row.name.value) ?? []) {
        if (!wdQidsByAuthor.has(a.key)) wdQidsByAuthor.set(a.key, new Set());
        wdQidsByAuthor.get(a.key).add(qid);
      }
    }
  },
  "SPARQL-Batches",
);

// ---------------------------------------------------------------------------------------------
// 3. Kandidaten aus der GND (lobid.org), Vorzugs- und Namensvarianten
// ---------------------------------------------------------------------------------------------
console.log("GND (lobid): Namensabgleich …");
const gndByAuthor = new Map();
await pool(
  matchable,
  6,
  async (a) => {
    const q = a.variants
      .flatMap(({ f, l }) => [
        `preferredName:"${l}, ${f}"`,
        `variantName:"${l}, ${f}"`,
      ])
      .join(" OR ");
    const url =
      "https://lobid.org/gnd/search?" +
      new URLSearchParams({
        q,
        filter: "type:DifferentiatedPerson",
        format: "json",
        size: "25",
      });
    const r = await fetchJSON(url);
    const hits = (r?.member ?? []).filter((m) =>
      [m.preferredName, ...(m.variantName ?? [])].some((n) => {
        // "Mann, Thomas, Frau" (= Katia Mann) darf nicht als "Thomas Mann" gelten → genau zwei Teile
        const parts = (n ?? "").split(/,\s*/);
        return (
          parts.length === 2 &&
          parts[1] &&
          a.keys.has(nameKey(parts[1] + parts[0]))
        );
      }),
    );
    gndByAuthor.set(a.key, hits);
  },
  "GND-Abfragen",
);

// ---------------------------------------------------------------------------------------------
// 4. Personendaten aus Wikidata laden (alle Kandidaten inkl. GND→Wikidata-Verknüpfungen)
//    Gruppierte SPARQL-Abfragen statt wbgetentities – die Entitäts-API drosselt stark (HTTP 429).
// ---------------------------------------------------------------------------------------------
const wdOfGnd = (m) =>
  (m.sameAs ?? [])
    .map((s) => s.id)
    .find((id) => id.includes("wikidata.org/entity/Q"))
    ?.split("/")
    .pop();
const allQids = new Set();
for (const s of wdQidsByAuthor.values()) s.forEach((q) => allQids.add(q));
for (const hits of gndByAuthor.values())
  hits.forEach((m) => wdOfGnd(m) && allQids.add(wdOfGnd(m)));

const qid = (uri) => uri?.split("/").pop() ?? null;
const list = (v) => (v ? v.split("|").filter(Boolean).map(qid) : []);
const fmtTime = (t, prec) => {
  const [, y, m, d] = t?.match(/^-?(\d+)-(\d\d)-(\d\d)/) ?? [];
  if (!y) return null;
  return prec >= 11 ? `${y}-${m}-${d}` : prec === 10 ? `${y}-${m}` : y;
};

console.log(`Wikidata: ${allQids.size} Personen laden …`);
const people = {};
await pool(
  chunk([...allQids].sort(), 150),
  2,
  async (batch) => {
    const r =
      await sparql(`SELECT ?item (SAMPLE(?lde) AS ?labelDe) (SAMPLE(?len) AS ?labelEn)
    (SAMPLE(?dde) AS ?descDe) (SAMPLE(?den) AS ?descEn)
    (SAMPLE(?b) AS ?birth) (MAX(?bpr) AS ?birthPrec) (SAMPLE(?d) AS ?death) (MAX(?dpr) AS ?deathPrec)
    (SAMPLE(?sex) AS ?gender) (SAMPLE(?bp) AS ?bplace) (SAMPLE(?dp) AS ?dplace)
    (GROUP_CONCAT(DISTINCT STR(?cod); separator="|") AS ?cods) (GROUP_CONCAT(DISTINCT STR(?mod); separator="|") AS ?mods)
    (GROUP_CONCAT(DISTINCT STR(?cit); separator="|") AS ?cits) (GROUP_CONCAT(DISTINCT STR(?occ); separator="|") AS ?occs)
    (GROUP_CONCAT(DISTINCT ?gnd; separator="|") AS ?gnds) (SAMPLE(?dew) AS ?dewiki) (SAMPLE(?sl) AS ?sitelinks) (SAMPLE(?img) AS ?image)
  WHERE {
    VALUES ?item { ${batch.map((q) => "wd:" + q).join(" ")} }
    OPTIONAL { ?item rdfs:label ?lde FILTER(LANG(?lde) = "de") }
    OPTIONAL { ?item rdfs:label ?len FILTER(LANG(?len) = "en") }
    OPTIONAL { ?item schema:description ?dde FILTER(LANG(?dde) = "de") }
    OPTIONAL { ?item schema:description ?den FILTER(LANG(?den) = "en") }
    OPTIONAL { ?item p:P569/psv:P569 [ wikibase:timeValue ?b ; wikibase:timePrecision ?bpr ] }
    OPTIONAL { ?item p:P570/psv:P570 [ wikibase:timeValue ?d ; wikibase:timePrecision ?dpr ] }
    OPTIONAL { ?item wdt:P21 ?sex } OPTIONAL { ?item wdt:P19 ?bp } OPTIONAL { ?item wdt:P20 ?dp }
    OPTIONAL { ?item wdt:P509 ?cod } OPTIONAL { ?item wdt:P1196 ?mod } OPTIONAL { ?item wdt:P27 ?cit }
    OPTIONAL { ?item wdt:P106 ?occ } OPTIONAL { ?item wdt:P227 ?gnd } OPTIONAL { ?item wdt:P18 ?img }
    OPTIONAL { ?dew schema:about ?item ; schema:isPartOf <https://de.wikipedia.org/> }
    OPTIONAL { ?item wikibase:sitelinks ?sl }
  } GROUP BY ?item`);
    for (const row of r.results.bindings) {
      const v = (k) => row[k]?.value ?? null;
      people[qid(v("item"))] = {
        label: v("labelDe") ?? v("labelEn"),
        desc: v("descDe") ?? v("descEn"),
        birth: fmtTime(v("birth"), Number(v("birthPrec"))),
        death: fmtTime(v("death"), Number(v("deathPrec"))),
        sex: qid(v("gender")),
        bp: qid(v("bplace")),
        dp: qid(v("dplace")),
        cod: list(v("cods")),
        mod: list(v("mods")),
        cit: list(v("cits")),
        occ: list(v("occs")),
        gnd: v("gnds") ? v("gnds").split("|") : [],
        dewiki: v("dewiki")
          ? decodeURIComponent(v("dewiki").split("/wiki/")[1]).replace(
              /_/g,
              " ",
            )
          : null,
        sitelinks: Number(v("sitelinks") ?? 0),
        image: v("image")
          ? decodeURIComponent(v("image").split("/").pop())
          : null,
      };
    }
  },
  "Personen-Batches",
);

// Labels + Koordinaten referenzierter Entitäten (Orte, Todesursachen, Berufe, Staaten)
const refIds = new Set();
for (const p of Object.values(people))
  [p.bp, p.dp, ...p.cod, ...p.mod, ...p.cit, ...p.occ].forEach(
    (x) => x && refIds.add(x),
  );
const refLabel = {},
  coords = {};
await pool(
  chunk([...refIds].sort(), 300),
  2,
  async (batch) => {
    const r =
      await sparql(`SELECT ?e (SAMPLE(?lde) AS ?de) (SAMPLE(?len) AS ?en) (SAMPLE(?c) AS ?coord) WHERE {
    VALUES ?e { ${batch.map((q) => "wd:" + q).join(" ")} }
    OPTIONAL { ?e rdfs:label ?lde FILTER(LANG(?lde) = "de") } OPTIONAL { ?e rdfs:label ?len FILTER(LANG(?len) = "en") }
    OPTIONAL { ?e wdt:P625 ?c } } GROUP BY ?e`);
    for (const row of r.results.bindings) {
      const id = qid(row.e.value);
      refLabel[id] = row.de?.value ?? row.en?.value ?? null;
      const m = row.coord?.value.match(/Point\(([-\d.]+) ([-\d.]+)\)/);
      if (m) coords[id] = [Number(m[2]), Number(m[1])];
    }
  },
  "Referenz-Batches",
);
const label = (id) => (id ? (refLabel[id] ?? null) : null);

// Orte: heutiger Staat (P17) und Typ (P31) – für die Einordnung des Sterbeorts
const placeIds = new Set();
for (const p of Object.values(people))
  [p.bp, p.dp].forEach((x) => x && placeIds.add(x));
const placeCountry = {},
  placeTypes = {};
await pool(
  chunk([...placeIds].sort(), 250),
  2,
  async (batch) => {
    const r =
      await sparql(`SELECT ?e (SAMPLE(?cl) AS ?country) (GROUP_CONCAT(DISTINCT ?tl; separator="|") AS ?types) WHERE {
    VALUES ?e { ${batch.map((q) => "wd:" + q).join(" ")} }
    OPTIONAL { ?e wdt:P17 ?c . ?c rdfs:label ?cl FILTER(LANG(?cl) = "de") }
    OPTIONAL { ?e wdt:P31 ?t . ?t rdfs:label ?tl FILTER(LANG(?tl) = "de") } } GROUP BY ?e`);
    for (const row of r.results.bindings) {
      const id = qid(row.e.value);
      placeCountry[id] = row.country?.value ?? null;
      placeTypes[id] = row.types?.value ?? "";
    }
  },
  "Orts-Batches",
);

// Einordnung des Sterbeorts
const CAMP_TYPE =
  /konzentrationslager|vernichtungslager|ghetto|gefängnis|zuchthaus|internierungslager|arbeitslager|haftanstalt|hinrichtungsstätte|tötungsanstalt|strafanstalt|gestapo/i;
const CAMP_PLACE =
  /auschwitz|oświęcim|theresienstadt|terezín|treblinka|sobibór|majdanek|bełżec|chełmno|kulmhof|trostinez|trascianiec|izbica|piaski|litzmannstadt|łódź|dachau|sachsenhausen|buchenwald|mauthausen|gusen|bergen-belsen|ravensbrück|neuengamme|flossenbürg|groß-rosen|stutthof|natzweiler|plötzensee|brandenburg-görden|hartheim|sonnenburg|esterwegen|lichtenburg|columbia|gurs|le vernet|drancy|westerbork|jasenovac|kaunas|fort ix/i;
const CAMP_SOVIET =
  /speziallager|butyrka|lubjanka|kommunarka|butowo|gulag|nkwd/i;
// Historische Staaten auf heutige abbilden, damit Geburts- und Sterbeland vergleichbar sind
const COUNTRY_NORM = [
  [
    /deutsch|preuß|weimarer|bundesrepublik|besatzungszone|bayern|sachsen|württemberg/i,
    "Deutschland",
  ],
  [/österreich|cisleithanien/i, "Österreich"],
  [/sowjetunion|russisch|russland/i, "Russland"],
  [/tschechoslowakei|böhmen|tschechien/i, "Tschechien"],
  [/jugoslawien|serbien und montenegro/i, "Serbien"],
];
const normCountry = (c) =>
  c ? (COUNTRY_NORM.find(([re]) => re.test(c))?.[1] ?? c) : null;
const REICH = new Set(["Deutschland", "Österreich"]);

/** Einordnung des Sterbeorts: Lager/Haft (1933–45) · Heimat · Exil/Ausland */
function deathContext(e) {
  if (!e?.dp) return null;
  const dy = yearOf(e.death);
  const name = label(e.dp) ?? "";
  if (
    dy >= 1933 &&
    dy <= 1945 &&
    (CAMP_TYPE.test(placeTypes[e.dp] ?? "") ||
      CAMP_PLACE.test(name) ||
      CAMP_SOVIET.test(name))
  )
    return "Lager/Haft";
  const dc = normCountry(placeCountry[e.dp]),
    bc = normCountry(placeCountry[e.bp]);
  if (!dc) return null;
  if (REICH.has(dc) || dc === bc) return "Heimat"; // im Geburtsland oder im deutschsprachigen Raum gestorben
  if (!bc) return null;
  return "Exil/Ausland";
}

// ---------------------------------------------------------------------------------------------
// 5. Kandidaten zusammenführen und plausibilisieren
// ---------------------------------------------------------------------------------------------
const WRITERISH =
  /schrift|autor|dicht|journal|publizist|lyrik|roman|essay|redakt|übersetz|herausgeb|dramat|politik|histori|philosoph|theolog|wissenschaft|arzt|ärzt|sexual|pädagog|verleger|kritik|writer|poet|novelist|author|journalist/i;
const GENDER = {
  Q6581097: "männlich",
  Q6581072: "weiblich",
  Q1052281: "divers",
  Q2449503: "divers",
  Q48270: "divers",
};

function buildCandidates(a) {
  const byQid = new Map();
  const cands = [];
  for (const q of wdQidsByAuthor.get(a.key) ?? []) {
    if (!people[q]) continue;
    const c = { qid: q, wd: people[q] };
    byQid.set(q, c);
    cands.push(c);
  }
  for (const m of gndByAuthor.get(a.key) ?? []) {
    const q = wdOfGnd(m);
    const viaP227 = cands.find((c) => c.wd?.gnd.includes(m.gndIdentifier));
    let c = (q && byQid.get(q)) || viaP227;
    if (!c && q && people[q]) {
      c = { qid: q, wd: people[q] };
      byQid.set(q, c);
      cands.push(c);
    }
    if (c) c.gnd ??= m;
    else cands.push({ gnd: m });
  }
  return cands
    .map((c) => {
      const e = c.wd,
        g = c.gnd;
      const birth = e?.birth ?? g?.dateOfBirth?.[0] ?? null;
      const death = e?.death ?? g?.dateOfDeath?.[0] ?? null;
      let occupations = e ? e.occ.map(label).filter(Boolean) : [];
      if (!occupations.length && g)
        occupations = (g.professionOrOccupation ?? []).map((o) => o.label);
      const by = yearOf(birth),
        dy = yearOf(death);
      // Bewertung
      let score = 0,
        reject = false;
      // Ohne Erscheinungsjahr (z. B. „Sämtliche Schriften“) gilt 1933 als Bezugsjahr
      const years = a.years.length ? a.years : [1933];
      const maxPub = Math.max(...years);
      if (by != null) {
        if (by > 1922) reject = true;
        if (maxPub - by < 14) reject = true; // bei Erscheinen noch ein Kind
        // Mindestens ein Titel erschien zu Lebzeiten im Erwachsenenalter
        if (years.some((p) => p - by >= 16 && (dy == null || p <= dy + 1)))
          score += 3;
        else if (dy) score -= 1; // nur posthum erschienen – möglich, aber seltener
      } else score -= 2;
      if (occupations.some((o) => WRITERISH.test(o))) score += 2;
      if (c.qid && g) score += 2; // beide Quellen verweisen aufeinander
      if (e?.dewiki) score += 1;
      score += Math.log10(1 + (e?.sitelinks ?? 0));
      return { ...c, birth, death, by, dy, occupations, score, reject };
    })
    .filter((c) => !c.reject)
    .sort((x, y) => y.score - x.score);
}

console.log("Kandidaten bewerten …");
const authorRows = [];
for (const a of authorList) {
  const cands = a.variants ? buildCandidates(a) : [];
  const best = cands[0];
  if (process.env.DEBUG && a.key === process.env.DEBUG)
    console.log(
      JSON.stringify(
        cands
          .slice(0, 4)
          .map((c) => [
            c.qid,
            c.gnd?.gndIdentifier,
            c.wd?.label ?? c.gnd?.preferredName,
            c.by,
            c.dy,
            c.wd?.sitelinks,
            c.occupations.slice(0, 3).join(","),
            c.score.toFixed(2),
          ]),
      ),
    );
  const gap = cands.length > 1 ? best.score - cands[1].score : Infinity;
  const confidence = !best
    ? null
    : gap >= 3 && best.score >= 3
      ? "hoch"
      : gap >= 1.5 && best.score >= 2
        ? "mittel"
        : "niedrig";
  const e = best?.wd,
    g = best?.gnd;
  const gGender = g?.gender?.[0]?.id?.split("#")[1];
  const gender =
    (e && GENDER[e.sex]) ??
    (gGender === "male"
      ? "männlich"
      : gGender === "female"
        ? "weiblich"
        : null);
  authorRows.push({
    author_key: a.key,
    first_name: a.first,
    last_name: a.last,
    n_books: a.titles.length,
    match_confidence: confidence,
    match_candidates: cands.length,
    wikidata_qid: best?.qid ?? null,
    gnd_id: g?.gndIdentifier ?? e?.gnd[0] ?? null,
    name_label: e?.label ?? g?.preferredName ?? null,
    description: e?.desc ?? g?.biographicalOrHistoricalInformation?.[0] ?? null,
    gender,
    birth_date: best?.birth ?? null,
    birth_year: best?.by ?? null,
    birth_place: label(e?.bp) ?? g?.placeOfBirth?.[0]?.label ?? null,
    birth_lat: coords[e?.bp]?.[0] ?? null,
    birth_lon: coords[e?.bp]?.[1] ?? null,
    death_date: best?.death ?? null,
    death_year: best?.dy ?? null,
    death_place: label(e?.dp) ?? g?.placeOfDeath?.[0]?.label ?? null,
    death_lat: coords[e?.dp]?.[0] ?? null,
    death_lon: coords[e?.dp]?.[1] ?? null,
    birth_country: placeCountry[e?.bp] ?? null,
    death_country: placeCountry[e?.dp] ?? null,
    death_country_today: normCountry(placeCountry[e?.dp]),
    death_context: deathContext(e),
    age_at_death: best?.by && best?.dy ? best.dy - best.by : null,
    cause_of_death: e ? e.cod.map(label).filter(Boolean) : [],
    manner_of_death: e ? e.mod.map(label).filter(Boolean) : [],
    citizenship: e ? e.cit.map(label).filter(Boolean) : [],
    occupations: best?.occupations?.slice(0, 6) ?? [],
    dewiki_title: e?.dewiki ?? null,
    bio: null,
    image: e?.image ?? null,
    image_thumb: null,
    image_page: null,
    image_artist: null,
    image_license: null,
    image_license_url: null,
  });
}

// ---------------------------------------------------------------------------------------------
// 6. Kurzbiografien aus de.wikipedia
// ---------------------------------------------------------------------------------------------
// Einleitungsabschnitte gebündelt (20 Artikel je Anfrage) über die MediaWiki-Action-API –
// die REST-Einzelabrufe werden stark gedrosselt.
const trimText = (t, max = 900) => {
  if (!t || t.length <= max) return t || null;
  const cut = t.slice(0, max);
  return (
    cut.slice(0, Math.max(cut.lastIndexOf(". "), max * 0.6) + 1).trim() + " …"
  );
};
async function extracts(lang, titles) {
  const out = new Map();
  await pool(
    chunk([...new Set(titles)].sort(), 20),
    2,
    async (batch) => {
      const url =
        `https://${lang}.wikipedia.org/w/api.php?` +
        new URLSearchParams({
          action: "query",
          prop: "extracts",
          exintro: "1",
          explaintext: "1",
          exlimit: "20",
          redirects: "1",
          titles: batch.join("|"),
          format: "json",
          formatversion: "2",
        });
      const r = await fetchJSON(url);
      const alias = new Map();
      for (const x of [
        ...(r?.query?.normalized ?? []),
        ...(r?.query?.redirects ?? []),
      ])
        alias.set(x.from, x.to);
      const byTitle = new Map(
        (r?.query?.pages ?? []).map((p) => [p.title, p.extract]),
      );
      for (const t of batch) {
        let k = t;
        for (let i = 0; i < 3 && alias.has(k); i++) k = alias.get(k);
        const ex = byTitle.get(k);
        if (ex) out.set(t, trimText(ex.replace(/\s*\n+\s*/g, " ")));
      }
    },
    `${lang}.wikipedia`,
  );
  return out;
}
const withWiki = authorRows.filter((r) => r.dewiki_title);
console.log(`de.wikipedia: ${withWiki.length} Kurzbiografien laden …`);
const bios = await extracts(
  "de",
  withWiki.map((r) => r.dewiki_title),
);
for (const r of withWiki) r.bio = bios.get(r.dewiki_title) ?? null;

// ---------------------------------------------------------------------------------------------
// 6b. Porträts: Vorschaubild, Urheber und Lizenz von Wikimedia Commons
//     Nur für Zuordnungen hoch/mittel. Langsam (eine Anfrage je 1,5 s), da Commons stark drosselt.
// ---------------------------------------------------------------------------------------------
const stripHtml = (h) =>
  (h ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, " ")
    .trim() || null;
const withImg = authorRows.filter(
  (r) => r.image && ["hoch", "mittel"].includes(r.match_confidence),
);
console.log(`Commons: ${withImg.length} Porträts (Lizenz, Urheber) laden …`);
const imgInfo = new Map();
await pool(
  chunk([...new Set(withImg.map((r) => r.image))].sort(), 50),
  1,
  async (batch) => {
    const url =
      "https://commons.wikimedia.org/w/api.php?" +
      new URLSearchParams({
        action: "query",
        prop: "imageinfo",
        iiprop: "url|extmetadata",
        iiurlwidth: "240",
        iiextmetadatafilter: "LicenseShortName|LicenseUrl|Artist|Credit",
        titles: batch.map((f) => "File:" + f).join("|"),
        format: "json",
        formatversion: "2",
      });
    const r = await fetchJSON(url);
    const alias = new Map(
      (r?.query?.normalized ?? []).map((x) => [x.to, x.from]),
    );
    for (const p of r?.query?.pages ?? []) {
      const ii = p.imageinfo?.[0];
      if (!ii) continue;
      const m = ii.extmetadata ?? {};
      imgInfo.set((alias.get(p.title) ?? p.title).replace(/^File:/, ""), {
        image_thumb: (ii.thumburl ?? ii.url)?.split("?")[0],
        image_page: ii.descriptionurl,
        image_artist: (
          stripHtml(m.Artist?.value)?.replace(
            /^((unknown author|unknown|anonymous|unbekannt|anonym)\s*)+$/i,
            "unbekannt",
          ) ?? "unbekannt"
        ).slice(0, 160),
        image_license: m.LicenseShortName?.value ?? null,
        image_license_url: m.LicenseUrl?.value ?? null,
      });
    }
    await sleep(1500);
  },
  "Commons-Batches",
);
for (const r of withImg) Object.assign(r, imgInfo.get(r.image) ?? {});

// ---------------------------------------------------------------------------------------------
// 7. Werke: Wikidata-Werke der zugeordneten Autor*innen mit Buchtitel abgleichen
// ---------------------------------------------------------------------------------------------
console.log("Wikidata: Werke abgleichen …");
const qidToAuthorKey = new Map(
  authorRows
    .filter((r) => r.wikidata_qid)
    .map((r) => [r.wikidata_qid, r.author_key]),
);
const worksByAuthor = new Map();
await pool(
  chunk([...qidToAuthorKey.keys()], 120),
  2,
  async (batch) => {
    const r = await sparql(`SELECT ?author ?work ?label ?de ?en WHERE {
    VALUES ?author { ${batch.map((q) => "wd:" + q).join(" ")} }
    ?work wdt:P50 ?author ; rdfs:label ?label . FILTER(LANG(?label) IN ("de","en","mul"))
    OPTIONAL { ?de schema:about ?work ; schema:isPartOf <https://de.wikipedia.org/> }
    OPTIONAL { ?en schema:about ?work ; schema:isPartOf <https://en.wikipedia.org/> } }`);
    for (const row of r.results.bindings) {
      const k = qidToAuthorKey.get(row.author.value.split("/").pop());
      if (!worksByAuthor.has(k)) worksByAuthor.set(k, []);
      worksByAuthor.get(k).push({
        qid: row.work.value.split("/").pop(),
        label: row.label.value,
        de: row.de
          ? decodeURIComponent(row.de.value.split("/wiki/")[1]).replace(
              /_/g,
              " ",
            )
          : null,
        en: row.en
          ? decodeURIComponent(row.en.value.split("/wiki/")[1]).replace(
              /_/g,
              " ",
            )
          : null,
      });
    }
  },
  "Werk-Batches",
);

const titleMatches = (t, w) => {
  const a = norm(t).replace(/^(der|die|das|ein|eine) /, ""),
    b = norm(w).replace(/^(der|die|das|ein|eine) /, "");
  if (!a || !b) return false;
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.length >= 8 && (l.startsWith(s + " ") || l.startsWith(s));
};
const authorByKey = new Map(authorRows.map((r) => [r.author_key, r]));
for (const b of books) {
  const works = worksByAuthor.get(b.author_key) ?? [];
  const w =
    works.find((w) => w.de && titleMatches(b.title, w.label)) ??
    works.find((w) => w.en && titleMatches(b.title, w.label)) ??
    works.find((w) => titleMatches(b.title, w.label));
  b.work_qid = w?.qid ?? null;
  b.work_wiki = w?.de ? `de:${w.de}` : w?.en ? `en:${w.en}` : null;
}
const withWorkWiki = books.filter((b) => b.work_wiki);
console.log(`Wikipedia: ${withWorkWiki.length} Werkbeschreibungen laden …`);
for (const lang of ["de", "en"]) {
  const sel = withWorkWiki.filter((b) => b.work_wiki.startsWith(lang + ":"));
  const ex = await extracts(
    lang,
    sel.map((b) => b.work_wiki.slice(3)),
  );
  for (const b of sel) {
    const title = b.work_wiki.slice(3);
    b.description = ex.get(title) ?? null;
    b.description_source = b.description
      ? `${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`
      : null;
  }
}

// ---------------------------------------------------------------------------------------------
// 7b. Personen-ID: Namensvarianten und Pseudonyme, die auf dieselbe Person zeigen, zusammenführen
// ---------------------------------------------------------------------------------------------
for (const r of authorRows) {
  r.person_id =
    ["hoch", "mittel"].includes(r.match_confidence) &&
    (r.wikidata_qid || r.gnd_id)
      ? (r.wikidata_qid ?? `gnd:${r.gnd_id}`)
      : `name:${r.author_key}`;
}
const variantsByPerson = new Map();
for (const r of authorRows)
  variantsByPerson.set(r.person_id, [
    ...(variantsByPerson.get(r.person_id) ?? []),
    r,
  ]);
for (const r of authorRows) {
  r.name_variants = (variantsByPerson.get(r.person_id) ?? []).map((v) =>
    `${v.first_name} ${v.last_name}`.trim(),
  );
}
// Dubletten über Namensvarianten hinweg (z. B. „Helmut Herzfeld“ und „John Heartfield“, beide „Sämtliche Schriften“)
{
  const seenP = new Map();
  for (let i = books.length - 1; i >= 0; i--) {
    const b = books[i];
    const pid = authorByKey.get(b.author_key)?.person_id;
    if (!pid || pid.startsWith("name:")) continue;
    const sig = [
      pid,
      norm(b.title).replace(/ von und uber .*/, ""),
      b.pub_year ?? "",
      norm(b.firsteditionpublisher),
    ].join("#");
    if (seenP.has(sig)) {
      removed.push({
        id: b.id,
        reason: `Dublette (gleiche Person) von #${seenP.get(sig)}`,
      });
      books.splice(i, 1);
    } else seenP.set(sig, b.id);
  }
}
fs.writeFileSync(
  path.join(OUT_DATA, "entfernte_eintraege.csv"),
  toCSV(removed.sort((a, b) => a.id - b.id)),
);

// ---------------------------------------------------------------------------------------------
// 9. Katalogdaten der Erstausgabe: DNB (Nachweis, Seitenzahl) + K10plus (Klassifikation, Schlagwörter)
//    Nur Einzeltitel – Gesamtwerk-Verbote („Sämtliche Schriften“) sind keine einzelnen Bücher.
// ---------------------------------------------------------------------------------------------
const catBooks = books.filter((b) => b.ban_scope !== "Gesamtwerk" && b.title);
const lastNamesOf = (b) => {
  const a = authorByKey.get(b.author_key);
  const names = new Set(
    b.authorlastname
      ? umlautVariants(fixUmlauts(b.authorlastname.trim())).concat(
          umlautVariants(b.authorlastname.trim()),
        )
      : [],
  );
  if (
    a &&
    ["hoch", "mittel"].includes(a.match_confidence) &&
    a.name_label &&
    !a.name_label.includes(",")
  )
    names.add(a.name_label.split(" ").pop());
  return [...names].filter((n) => n.length > 1).slice(0, 6);
};
console.log(`DNB: ${catBooks.length} Titel abgleichen …`);
await pool(
  catBooks,
  8,
  async (b) => {
    b.dnb = await findDnb(b, lastNamesOf(b));
  },
  "DNB",
);
console.log(`K10plus: ${catBooks.length} Titel abgleichen …`);
await pool(
  catBooks,
  8,
  async (b) => {
    b.k10 = await findK10(b, lastNamesOf(b));
  },
  "K10plus",
);

const bkLabel = await bkLabels(catBooks.flatMap((b) => b.k10?.bk ?? []));
for (const b of catBooks) {
  const d = b.dnb,
    k = b.k10;
  b.pages =
    (d?.confidence !== "niedrig" ? pagesOf(d?.extent) : null) ??
    pagesOf(k?.extent) ??
    pagesOf(d?.extent);
  b.extent = d?.extent ?? k?.extent ?? null;
  // Sachgruppe: häufigste BK-Hauptklasse; sonst DNB-Sachgruppe (082 sdnb) bzw. DDC → DNB-Sachgruppe
  // BK 17.97 „Texte eines einzelnen Autors“ und 18 „Einzelne Sprachen und Literaturen“ = Belletristik
  const tops = (k?.bk ?? []).map((n) =>
    n.startsWith("17.97") || n.startsWith("18.") ? "LIT" : n.split(".")[0],
  );
  const top = Object.entries(
    tops.reduce((m, t) => ((m[t] = (m[t] ?? 0) + 1), m), {}),
  ).sort((x, y) => y[1] - x[1])[0]?.[0];
  const ddc = [
    ...(d?.sachgruppen ?? []),
    ...(d?.ddc ?? []),
    ...(k?.ddc ?? []),
  ].filter((x) => x !== "B");
  if (top === "LIT") {
    b.sachgruppe = "Belletristik, Literatur";
    b.sachgruppe_quelle = "BK 17.97/18";
  } else if (top && bkLabel[top]) {
    b.sachgruppe = bkLabel[top];
    b.sachgruppe_quelle = `BK ${top}`;
  } else if (
    (d?.sachgruppen ?? []).includes("B") ||
    /^8[3-9]\d|^8[12]\d/.test(ddc[0] ?? "")
  ) {
    b.sachgruppe = "Belletristik, Literatur";
    b.sachgruppe_quelle = `DDC ${ddc[0] ?? "B"}`;
  } else if (ddc.length && (SACHGRUPPEN[ddc[0]] || ddcToSachgruppe(ddc[0]))) {
    b.sachgruppe = SACHGRUPPEN[ddc[0]] ?? ddcToSachgruppe(ddc[0]);
    b.sachgruppe_quelle = `DDC ${ddc[0]}`;
  }
  b.bk = (k?.bk ?? []).map((n) => `${n} ${bkLabel[n] ?? ""}`.trim());
  b.schlagwoerter = [
    ...new Set([...(d?.subjects ?? []), ...(k?.subjects ?? [])]),
  ];
  b.gattung = [...new Set(k?.genres ?? [])].filter(
    (g) => !/^(Hochschulschrift|Quelle)$/.test(g),
  );
  b.belletristik =
    (d?.sachgruppen ?? []).includes("B") ||
    tops.includes("18") ||
    b.gattung.some((g) =>
      /Fiktionale Darstellung|Roman|Erzählung|Lyrik|Drama/.test(g),
    );
}

// ---------------------------------------------------------------------------------------------
// 10. Schwarze Listen 1933 (Grundlage der Bücherverbrennungen) abgleichen
// ---------------------------------------------------------------------------------------------
console.log("Schwarze Listen 1933 abgleichen …");
const burnEntries = await loadBurnLists();
const burnQid = await resolveQids(
  burnEntries.flatMap((e) => e.persons.map((p) => p.target)),
);
// Personen des Datensatzes: über Wikidata-ID (hoch/mittel) und über Namen
const personByQid = new Map(),
  personByName = new Map();
for (const r of authorRows) {
  if (["hoch", "mittel"].includes(r.match_confidence) && r.wikidata_qid)
    personByQid.set(r.wikidata_qid, r.person_id);
  personByName.set(nameKey(r.first_name + r.last_name), r.person_id);
  const firstGiven = (r.first_name ?? "").split(/\s+/)[0];
  if (
    firstGiven.replace(/\W/g, "").length > 1 &&
    !personByName.has(nameKey(firstGiven + r.last_name))
  )
    personByName.set(nameKey(firstGiven + r.last_name), r.person_id);
  if (r.name_label && ["hoch", "mittel"].includes(r.match_confidence))
    personByName.set(nameKey(r.name_label), r.person_id);
}
const burnByPerson = new Map(); // person_id → [entry]
const burnLog = [];
for (const e of burnEntries) {
  const matched = [];
  for (const p of e.persons) {
    const [last, first] = p.display.replace(/\s*\(.*$/, "").split(/,\s*/);
    const pid =
      (burnQid[p.target] && personByQid.get(burnQid[p.target])) ||
      (first &&
        (personByName.get(nameKey(first + last)) ||
          personByName.get(nameKey(first.split(/\s+/)[0] + last))));
    if (pid) {
      burnByPerson.set(pid, [...(burnByPerson.get(pid) ?? []), e]);
      matched.push(pid);
    }
  }
  e.matched = matched;
}
const RANK = { Titel: 4, Gesamtwerk: 3, ausgenommen: 2, Person: 1 };
for (const b of books) {
  const pid = authorByKey.get(b.author_key)?.person_id;
  let status = null,
    cat = null;
  const set = (s, c) => {
    if (!status || RANK[s] > RANK[status]) {
      status = s;
      cat = c;
    }
  };
  for (const e of (pid && burnByPerson.get(pid)) ?? []) {
    if (b.ban_scope === "Gesamtwerk") {
      set(e.scope === "Gesamtwerk" ? "Gesamtwerk" : "Person", e.category);
      continue;
    }
    if (e.titles.some((t) => sameTitle(t, b.title))) set("Titel", e.category);
    else if (e.scope === "Gesamtwerk")
      set(
        e.except.some((t) => sameTitle(t, b.title))
          ? "ausgenommen"
          : "Gesamtwerk",
        e.category,
      );
    else set("Person", e.category);
  }
  if (!b.author_key)
    for (const e of burnEntries.filter((e) => e.isWork)) {
      if ([e.label, ...e.titles].some((t) => sameTitle(t, b.title)))
        set("Titel", e.category);
    }
  b.burn_list = status;
  b.burn_category = cat;
}
for (const r of authorRows) {
  const es = burnByPerson.get(r.person_id) ?? [];
  r.burn_list = es.length
    ? es.some((e) => e.scope === "Gesamtwerk")
      ? "Gesamtwerk"
      : "Titel"
    : null;
  r.burn_categories = [...new Set(es.map((e) => e.category))];
}
// Protokoll: jeder Listeneintrag mit Ergebnis des Abgleichs
for (const e of burnEntries) {
  burnLog.push({
    kategorie: e.category,
    eintrag: e.label.slice(0, 120),
    umfang: e.scope,
    titel: e.titles.join(" | "),
    ausnahmen: e.except.join(" | "),
    wikidata: e.persons
      .map((p) => burnQid[p.target])
      .filter(Boolean)
      .join(" | "),
    im_datensatz: e.matched.length
      ? "ja"
      : e.isWork
        ? books.some(
            (b) =>
              !b.author_key &&
              [e.label, ...e.titles].some((t) => sameTitle(t, b.title)),
          )
          ? "ja"
          : "nein"
        : "nein",
  });
}
fs.writeFileSync(
  path.join(OUT_DATA, "schwarze_listen_1933_abgleich.csv"),
  toCSV(burnLog),
);

// ---------------------------------------------------------------------------------------------
// 11. Verlagsorte bereinigen und geokodieren (Karte)
// ---------------------------------------------------------------------------------------------
for (const b of books)
  b.place_clean = cleanPlace(b.firsteditionpublicationplace);
console.log("Verlagsorte geokodieren …");
const placeGeo = await geocodePlaces([
  ...new Set(books.map((b) => b.place_clean).filter(Boolean)),
]);

// ---------------------------------------------------------------------------------------------
// 8. Ausgabe
// ---------------------------------------------------------------------------------------------
const bookRows = books.map((b) => {
  const a = authorByKey.get(b.author_key);
  return {
    id: Number(b.id),
    title: b.title,
    title_original: b.title_original,
    author_first: b.authorfirstname || null,
    author_last: b.authorlastname || null,
    author_key: b.author_key,
    publisher: expandPublisher(b.firsteditionpublisher) || null, // Abkürzungen ausgeschrieben (scripts/publishers.mjs)
    publisher_raw: b.firsteditionpublisher || null, // Schreibweise der Liste
    place: b.firsteditionpublicationplace || null,
    year_raw: b.firsteditionpublicationyear || null,
    pub_year: b.pub_year,
    additional_infos: b.additionalinfos || null,
    ban_scope: b.ban_scope,
    ban_note: b.ban_note,
    camouflage: b.camouflage,
    contributor: b.contributor
      ? `${b.contributor.name} (${b.contributor.role})`
      : null,
    series: b.series,
    person_id: a?.person_id ?? null,
    pages: b.pages ?? null,
    extent: b.extent ?? null,
    sachgruppe: b.sachgruppe ?? null,
    sachgruppe_quelle: b.sachgruppe_quelle ?? null,
    bk: b.bk ?? [],
    schlagwoerter: b.schlagwoerter ?? [],
    gattung: b.gattung ?? [],
    belletristik: b.belletristik ?? null,
    dnb_idn: b.dnb?.idn ?? null,
    dnb_match: b.dnb?.confidence ?? null,
    dnb_digital: b.dnb?.digital ?? null,
    k10_ppn: b.k10?.ppn ?? null,
    burn_list: b.burn_list ?? null,
    burn_category: b.burn_category ?? null,
    place_name: placeGeo[b.place_clean]?.label ?? b.place_clean ?? null,
    place_qid: placeGeo[b.place_clean]?.qid ?? null,
    place_lat: placeGeo[b.place_clean]?.lat ?? null,
    place_lon: placeGeo[b.place_clean]?.lon ?? null,
    place_country: placeGeo[b.place_clean]?.country ?? null,
    page_in_ocr: Number(b.pagenumberinocrdocument) || null,
    author_gender:
      a?.match_confidence !== "niedrig" ? (a?.gender ?? null) : null,
    author_qid: a?.wikidata_qid ?? null,
    work_qid: b.work_qid,
    description: b.description ?? null,
    description_source: b.description_source ?? null,
  };
});

fs.writeFileSync(
  path.join(OUT_DATA, "buecher_angereichert.csv"),
  toCSV(bookRows),
);
fs.writeFileSync(path.join(OUT_DATA, "autorinnen.csv"), toCSV(authorRows));
fs.writeFileSync(path.join(OUT_PUBLIC, "books.json"), JSON.stringify(bookRows));
fs.writeFileSync(
  path.join(OUT_PUBLIC, "authors.json"),
  JSON.stringify(authorRows),
);

// Kurzer Bericht
const cnt = (f) => authorRows.filter(f).length;
console.log(`
Autor*innen gesamt:          ${authorRows.length}
  zugeordnet (hoch/mittel/niedrig): ${cnt((r) => r.match_confidence === "hoch")} / ${cnt((r) => r.match_confidence === "mittel")} / ${cnt((r) => r.match_confidence === "niedrig")}
  mit Geschlecht:            ${cnt((r) => r.gender)}
  mit Geburtsjahr:           ${cnt((r) => r.birth_year)}
  mit Sterbeort:             ${cnt((r) => r.death_place)}
  mit Todesursache/-art:     ${cnt((r) => r.cause_of_death.length || r.manner_of_death.length)}
  mit Kurzbiografie:         ${cnt((r) => r.bio)}
  mit Porträt (inkl. Lizenz): ${cnt((r) => r.image_thumb)}
Einträge nach Bereinigung:   ${bookRows.length} (entfernt: ${removed.length})
  Einzeltitel / sämtliche Ausgaben / Gesamtwerk: ${["Einzeltitel", "Sämtliche Ausgaben", "Gesamtwerk"].map((k) => bookRows.filter((b) => b.ban_scope === k).length).join(" / ")}
Personen (zusammengeführt):  ${new Set(authorRows.map((r) => r.person_id)).size} aus ${authorRows.length} Namensvarianten
Bücher mit Wikidata-Werk:    ${bookRows.filter((b) => b.work_qid).length}
Bücher mit Beschreibung:     ${bookRows.filter((b) => b.description).length}
Katalog (Einzeltitel: ${catBooks.length}):
  DNB-Treffer (hoch/mittel/niedrig): ${["hoch", "mittel", "niedrig"].map((c) => bookRows.filter((b) => b.dnb_match === c).length).join(" / ")}
  K10plus-Treffer:           ${catBooks.filter((b) => b.k10).length}
  mit Seitenzahl:            ${bookRows.filter((b) => b.pages).length}
  mit Sachgruppe:            ${bookRows.filter((b) => b.sachgruppe).length}
  mit Schlagwörtern:         ${bookRows.filter((b) => b.schlagwoerter.length).length}
Verlagsorte mit Koordinaten: ${bookRows.filter((b) => b.place_lat != null).length} Einträge, ${new Set(bookRows.map((b) => b.place_qid).filter(Boolean)).size} Orte
Schwarze Listen 1933 (${burnEntries.length} Einträge, ${burnEntries.filter((e) => e.matched.length).length} Personen-Einträge im Datensatz gefunden):
  Titel genannt / Gesamtwerk / Person (anderer Titel) / ausgenommen: ${["Titel", "Gesamtwerk", "Person", "ausgenommen"].map((k) => bookRows.filter((b) => b.burn_list === k).length).join(" / ")}
  Personen auf den Listen:   ${new Set(authorRows.filter((r) => r.burn_list).map((r) => r.person_id)).size}`);
