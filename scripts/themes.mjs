// Automatische Themen-Zuordnung für Werke, die aus den Schlagwörtern kein Thema bekommen („unbekannt“).
// Läuft nach enrich.mjs; liest books.json, authors.json und die händischen Zuordnungen,
// schreibt public/data/themen_auto.json (für die App) und data/themen_auto.csv (zur Durchsicht).
//
// Stufe 1 – Katalogerschließung (gilt als sicher):
//   a) weitere Verbundkataloge nach Titel + Autor*in: lobid (hbz), B3Kat (BVB)
//      → zusätzliche GND-Schlagwörter, die durch dieselben Cluster-Regeln laufen wie in der App
//   b) Basisklassifikation (BK), Sachgruppe und Gattung, die schon aus DNB/K10plus vorliegen
// Stufe 2 – Hinweise (sicher nur, wenn sie sich nicht widersprechen und zusammen ≥ 2 Punkte ergeben):
//   Titelwörter (2 Punkte), andere Werke derselben Autor*in (1), Verlag (1), Partei der Autor*in laut Wikidata (1)
//
// Aufruf: node scripts/themes.mjs [--sample N]
import fs from "node:fs";
import path from "node:path";
import {
  ROOT,
  fetchJSON,
  pool,
  norm,
  sparql,
  chunk,
  toCSV,
  umlautVariants,
} from "./lib.mjs";
import {
  parseRecords,
  fetchText,
  titleWords,
  cqlEsc,
  scoreRecord,
} from "./catalog.mjs";
import { fixUmlauts } from "./clean.mjs";
import { CLUSTERS, clusterOf, themeOf, isGesamtwerk } from "../src/clusters.js";

const PUB = path.join(ROOT, "public", "data");
const books = JSON.parse(fs.readFileSync(path.join(PUB, "books.json"), "utf8"));
const authors = JSON.parse(
  fs.readFileSync(path.join(PUB, "authors.json"), "utf8"),
);
const manual = JSON.parse(
  fs.readFileSync(path.join(PUB, "themen_manuell.json"), "utf8"),
);
const authorByKey = new Map(authors.map((a) => [a.author_key, a]));
const KEYS = new Set(CLUSTERS.map(([k]) => k));
const LABEL = new Map(CLUSTERS.map(([k, l]) => [k, l]));
const sampleArg = process.argv.indexOf("--sample");
const SAMPLE = sampleArg > 0 ? Number(process.argv[sampleArg + 1]) : 0;

let open = books.filter(
  (b) =>
    !isGesamtwerk(b) &&
    !manual[b.id] &&
    ["none", "rest"].includes(clusterOf(b)),
);
if (SAMPLE)
  open = open.filter((_, i) => i % Math.ceil(open.length / SAMPLE) === 0);
console.log(`Offene Werke: ${open.length}`);

// ---------------------------------------------------------------------------------------------
// Stufe 1a: weitere Kataloge
// ---------------------------------------------------------------------------------------------
const lastNamesOf = (b) => {
  const a = authorByKey.get(b.author_key);
  const names = new Set(
    b.author_last ? umlautVariants(fixUmlauts(b.author_last.trim())) : [],
  );
  if (
    a &&
    ["hoch", "mittel"].includes(a.match_confidence) &&
    a.name_label &&
    !a.name_label.includes(",")
  )
    names.add(a.name_label.split(" ").pop());
  return [...names].filter((n) => n.length > 1).slice(0, 4);
};

// passende zeitgenössische Datensätze (Jahr ±1 oder ohne Jahr bei passendem Ort/Verlag), wie bei K10plus
const contemporary = (recs, b) =>
  recs
    .map((r) => ({ r, s: scoreRecord(r, b) }))
    .filter(
      ({ r, s }) =>
        s >= 2 &&
        (!b.pub_year || (r.year ? Math.abs(r.year - b.pub_year) <= 1 : s >= 3)),
    );

const MARC_SOURCES = {
  B3Kat: (q) =>
    "http://bvbr.bib-bvb.de:5661/bvb01sru?" +
    new URLSearchParams({
      version: "1.1",
      operation: "searchRetrieve",
      recordSchema: "marcxml",
      maximumRecords: "20",
      query: q,
    }),
};
const marcQuery = (src, words, name) => {
  const [ti, cr] = ["marcxml.title", "marcxml.creator"];
  return [
    ...words.map((w) => `${ti}="${cqlEsc(w)}"`),
    name ? `${cr}="${cqlEsc(name)}"` : null,
  ]
    .filter(Boolean)
    .join(" and ");
};

async function searchMarc(src, b) {
  const words = titleWords(b.title)
    .sort((x, y) => y.length - x.length)
    .slice(0, 4);
  if (!words.length) return null;
  const names = lastNamesOf(b);
  for (const name of names.length ? [names[0]] : [null]) {
    let xml = "";
    try {
      xml = await fetchText(MARC_SOURCES[src](marcQuery(src, words, name)));
    } catch {
      return null;
    }
    const ok = contemporary(parseRecords(xml), b);
    if (ok.length)
      return {
        src,
        n: ok.length,
        subjects: [...new Set(ok.flatMap(({ r }) => r.subjects))],
        genres: [...new Set(ok.flatMap(({ r }) => r.genres))],
      };
  }
  return null;
}

// lobid (hbz-Verbund, JSON-LD): Schlagwörter in subject[].label bzw. componentList
async function searchLobid(b) {
  const words = titleWords(b.title)
    .sort((x, y) => y.length - x.length)
    .slice(0, 4);
  if (!words.length) return null;
  const name = lastNamesOf(b)[0];
  const q = [
    `title:(${words.map(cqlEsc).join(" AND ")})`,
    name ? `contribution.agent.label:"${cqlEsc(name)}"` : null,
  ]
    .filter(Boolean)
    .join(" AND ");
  let d;
  try {
    d = await fetchJSON(
      "https://lobid.org/resources/search?" +
        new URLSearchParams({ q, format: "json", size: "20" }),
    );
  } catch {
    return null;
  }
  const recs = (d?.member ?? []).map((r) => ({
    title: [r.title, r.otherTitleInformation?.[0]].filter(Boolean).join(" : "),
    year:
      Number(String(r.publication?.[0]?.startDate ?? "").slice(0, 4)) || null,
    place: r.publication?.[0]?.location?.[0] ?? "",
    publisher: r.publication?.[0]?.publishedBy?.[0] ?? "",
    extent: r.extent ?? null,
    translatedFrom: [],
    subjects: (r.subject ?? [])
      .flatMap((s) =>
        s.componentList
          ? s.componentList.map((c) => c.label)
          : s.label && !s.label.includes(" | ")
            ? [s.label]
            : [],
      )
      .filter(
        (l) =>
          l && !/^\d/.test(l) && !/^(Geschichte|Politikwissenschaft) /.test(l),
      ),
    genres: [],
  }));
  const ok = contemporary(recs, b);
  return ok.length
    ? {
        src: "lobid",
        n: ok.length,
        subjects: [...new Set(ok.flatMap(({ r }) => r.subjects))],
        genres: [],
      }
    : null;
}

// die Kataloge parallel (verschiedene Server), je 4 Anfragen gleichzeitig
const found = new Map();
await Promise.all(
  ["lobid", ...Object.keys(MARC_SOURCES)].map(async (src) => {
    const hits = await pool(
      open,
      4,
      (b) => (src === "lobid" ? searchLobid(b) : searchMarc(src, b)),
      src,
    );
    open.forEach((b, i) => {
      if (hits[i])
        (found.get(b.id) ?? found.set(b.id, []).get(b.id)).push(hits[i]);
    });
    console.log(
      `  ${src}: ${hits.filter(Boolean).length} Treffer, davon mit Schlagwörtern ${hits.filter((h) => h?.subjects.length).length}`,
    );
  }),
);

// ---------------------------------------------------------------------------------------------
// Stufe 1b: Klassifikationen aus DNB/K10plus
// ---------------------------------------------------------------------------------------------
// BK-Notation → Thema (Präfix; längster Treffer gilt)
const BK = [
  ["17.97", "lit"],
  ["18.", "lit"],
  ["89.21", "ns"],
  ["89.14", "kom"],
  ["89.15", "kom"],
  ["89.16", "kom"],
  ["15.74", "kom"],
  ["89.", "war"],
  ["15.37", null],
  ["15.85", "war"],
  ["88.", "war"],
  ["11.", "culture"],
  ["44.", "sex"],
  ["77.", "sex"],
  ["71.31", "sex"],
  ["71.33", "sex"],
  ["08.", "culture"],
  ["20.", "culture"],
  ["21.", "culture"],
  ["24.", "culture"],
  ["30.", "culture"],
  ["33.", "culture"],
  ["35.", "culture"],
  ["38.", "culture"],
  ["39.", "culture"],
  ["42.", "culture"],
];
const bkTheme = (label) => {
  const n = label.split(" ")[0];
  const hit = BK.filter(([p]) => n.startsWith(p)).sort(
    (x, y) => y[0].length - x[0].length,
  )[0];
  return hit?.[1] ?? null;
};
const SG = [
  [/^(Belletristik|Kinder- und Jugendliteratur)/, "lit"],
  [/Theologie|Religion|Bibel|Christentum/, "culture"],
  [/Medizin|Psychologie|Hauswirtschaft, Familie/, "sex"],
  [
    /Philosophie|Kunst|Musik|Theater|Film|Malerei|Architektur|Fotografie|Naturwissenschaft|Physik|Biologie|Astronomie|Okkultismus|Parapsychologie/,
    "culture",
  ],
  [
    /^(Politik|Politikwissenschaft|Militär|Verwaltungslehre|Öffentliche Verwaltung)/,
    "war",
  ],
];
const GENRE_LIT =
  /^(Fiktionale Darstellung|Roman|Erzählung|Lyrik|Drama|Jugendbuch|Kinderbuch|Anthologie|Bilderbuch)$/;

function stage1(b) {
  const extra = found.get(b.id) ?? [];
  const subjects = [
    ...new Set([
      ...(b.schlagwoerter ?? []),
      ...extra.flatMap((h) => h.subjects),
    ]),
  ];
  const why = [];
  if (extra.some((h) => h.subjects.length)) {
    const t = clusterOf({ schlagwoerter: subjects });
    if (KEYS.has(t)) {
      const src = extra
        .filter((h) => h.subjects.length)
        .map((h) => h.src)
        .join(", ");
      return {
        t,
        why: `Schlagwörter aus ${src}: ${subjects.slice(0, 6).join(", ")}`,
      };
    }
  }
  const votes = new Map();
  const vote = (k, w, reason) => {
    if (k) {
      votes.set(k, (votes.get(k) ?? 0) + w);
      why.push(reason);
    }
  };
  for (const l of b.bk ?? []) vote(bkTheme(l), 1, `BK ${l}`);
  const sg = b.sachgruppe && SG.find(([re]) => re.test(b.sachgruppe))?.[1];
  vote(sg, 1, `Sachgruppe ${b.sachgruppe}`);
  const genres = [...(b.gattung ?? []), ...extra.flatMap((h) => h.genres)];
  if (genres.some((g) => GENRE_LIT.test(g)) || b.belletristik === true)
    vote("lit", 1, "Gattung/Kennzeichen Belletristik");
  if (!votes.size) return null;
  const ranked = [...votes].sort((x, y) => y[1] - x[1]);
  if (ranked[1] && ranked[1][1] === ranked[0][1]) return null; // widersprüchlich
  return { t: ranked[0][0], why: why.filter((w) => w).join("; "), cls: true }; // nur Klassifikation, keine Schlagwörter
}

// ---------------------------------------------------------------------------------------------
// Stufe 2: Hinweise
// ---------------------------------------------------------------------------------------------
// Titelwörter → Thema; [Muster, Thema, Gewicht]. Allgemeine Wörter zählen halb.
const TITLE = [
  [
    /\b(roman|romane|gedichte|lyrik|novellen?|erzählung(en)?|geschichten|balladen?|verse|drama|schauspiel|komödie|tragödie|lustspiel|märchen|legenden?|satiren?|grotesken?|anekdoten|humoresken?)\b/,
    "lit",
    1,
  ],
  [
    /(hitler|nationalsozialis|\bnsdap\b|\bnazi|hakenkreuz|dritte[sn]? reich|faschis|braune[nr]?\b|braunhemd|gestapo|konzentrationslager|\bkz\b|göring|goebbels|röhm|rassen|arier|völkisch|antisemit|judenhetze|judenverfolg|gleichschaltung|reichstagsbrand|mussolini|sturmabteilung|schutzstaffel)/,
    "ns",
    2,
  ],
  [
    /(sowjet|bolschew|kommunis|sozialis|marxis|\bmarx\b|lenin|stalin|trotzk|proletari|klassenkampf|revolution|räte|genossen|kollektiv|\budssr\b|russland|russisch|moskau|kolchos|fünfjahr|gewerkschaft|streik|kapitalis|ausbeut|\bkpd\b|\bspd\b|sozialdemokrat|komintern|internationale|arbeiter|rote[nr]? (fahne|armee|hilfe|front|kämpfer|garde)|lassalle|bebel|liebknecht|luxemburg|thälmann)/,
    "kom",
    1,
  ],
  [
    /(krieg|\bfront\b|soldat|armee|militär|offizier|rüstung|frieden|pazifis|giftgas|schlacht|verdun|flandern|u-boot|spion|reichswehr|versailles|kriegsschuld|außenpolitik|weltpolitik|diplomat|verfassung|parlament|demokratie|monarchie|kaiser|reichstag|regierung|minister|bismarck|hindenburg|imperialis)/,
    "war",
    1,
  ],
  [/(\bstaat|republik|\bwahl|partei|politik)/, "war", 0.5],
  [
    /(liebe|\behe\b|\behen\b|sexual|geschlecht|erotik|erotisch|\bweib|prostitu|dirne|homosex|abtreibung|§ ?218|schwanger|geburtenregel|empfängnis|nackt|freikörper|körper|\bleib|gesundheit|krankheit|\barzt|ärzt|heilkunde|heilung|medizin|hygiene|psych|nerv|sittlich|familie)/,
    "sex",
    1,
  ],
  [/(\bfrau|mädchen|mutter|mütter|\bkind|seele|jugend)/, "sex", 0.5],
  [
    /(\bgott|götter|kirche|\bchrist(?!ine|ian\b|oph)|bibel|jesus|religi|papst|kathol|evangel|protestant|pfarrer|priester|mönch|kloster|heilige|glaube|jüd|juden|judentum|israel|zion|talmud|rabbi|freimaurer|teufel|\bhölle)/,
    "culture",
    1,
  ],
  [
    /(kunst|künstler|maler|theater|bühne|musik|\bfilm|\bkino|architektur|philosoph|kultur|ästhetik|astrolog|horoskop|okkult|spiritis|hellseh|wissenschaft)/,
    "culture",
    1,
  ],
  [/(\bwelt|\bleben|\bgeist|\bnatur)/, "culture", 0.5],
];
const ORDER = ["lit", "ns", "kom", "war", "sex", "culture"];
function titleTheme(title) {
  const t = fixUmlauts(title ?? "").toLowerCase();
  const score = new Map(),
    words = new Map();
  for (const [re, k, w] of TITLE) {
    const m = t.match(new RegExp(re.source, "g"));
    if (m) {
      score.set(k, (score.get(k) ?? 0) + w * m.length);
      words.set(k, [...(words.get(k) ?? []), ...m]);
    }
  }
  if (/\b(SA|SS)\b/.test(title ?? "")) {
    score.set("ns", (score.get("ns") ?? 0) + 1);
    words.set("ns", [...(words.get("ns") ?? []), "SA/SS"]);
  }
  const ranked = ORDER.filter((k) => score.get(k) >= 1).sort(
    (x, y) => score.get(y) - score.get(x),
  );
  if (
    !ranked.length ||
    (ranked[1] && score.get(ranked[1]) === score.get(ranked[0]))
  )
    return null;
  return { t: ranked[0], words: [...new Set(words.get(ranked[0]))] };
}

// Andere Werke derselben Autor*in bzw. desselben Verlags (Themen aus Schlagwörtern + händisch)
const known = books
  .map((b) => ({ b, t: themeOf(b, manual) }))
  .filter(({ t }) => KEYS.has(t));
const pubKey = (p) =>
  norm(p)
    .replace(
      /\b(verl|verlag|verlags|g m b h|gmbh|ag|co|buchh|buchhandlung|ed|editions|der|des|d|f|fur)\b/g,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
const tally = (keyOf) => {
  const m = new Map();
  for (const { b, t } of known) {
    const k = keyOf(b);
    if (!k) continue;
    const c = m.get(k) ?? m.set(k, new Map()).get(k);
    c.set(t, (c.get(t) ?? 0) + 1);
  }
  return m;
};
const majority = (c, minN, share) => {
  if (!c) return null;
  const n = [...c.values()].reduce((s, v) => s + v, 0);
  const [t, v] = [...c].sort((x, y) => y[1] - x[1])[0];
  return n >= minN && v / n >= share ? { t, v, n } : null;
};
const byAuthor = tally((b) => b.author_key),
  byPub = tally((b) => (b.publisher ? pubKey(b.publisher) : null));

// Partei der Autor*in (Wikidata P102)
const PARTY = [
  [
    /kommunist|sozialdemokrat|sozialistische|unabhängige sozial|spartakus|\bkpd|\bspd|\buspd|arbeiterpartei russlands|bolschewik/i,
    "kom",
  ],
  [/nationalsozialist|nsdap|faschist|schwarze front/i, "ns"],
];
const qids = [
  ...new Set(
    open
      .map((b) => authorByKey.get(b.author_key))
      .filter(
        (a) =>
          a?.wikidata_qid && ["hoch", "mittel"].includes(a.match_confidence),
      )
      .map((a) => a.wikidata_qid),
  ),
];
const parties = new Map();
for (const part of chunk(qids, 150)) {
  const r = await sparql(
    `SELECT ?p ?l WHERE { VALUES ?p { ${part.map((q) => "wd:" + q).join(" ")} } ?p wdt:P102 ?x . ?x rdfs:label ?l FILTER(LANG(?l)="de") }`,
  );
  for (const x of r?.results?.bindings ?? []) {
    const q = x.p.value.split("/").pop();
    parties.set(q, [...(parties.get(q) ?? []), x.l.value]);
  }
}
console.log(
  `Parteizugehörigkeit: ${parties.size} von ${qids.length} Autor*innen`,
);

function stage2(b) {
  const votes = new Map(),
    why = [];
  const vote = (t, w, reason) => {
    votes.set(t, (votes.get(t) ?? 0) + w);
    why.push(reason);
  };
  const tt = titleTheme(b.title);
  if (tt) vote(tt.t, 2, `Titel: ${tt.words.join(", ")}`);
  const au = b.author_key && majority(byAuthor.get(b.author_key), 2, 2 / 3);
  if (au)
    vote(
      au.t,
      1,
      `Autor*in: ${au.v} von ${au.n} anderen Werken ${LABEL.get(au.t)}`,
    );
  const pb = b.publisher && majority(byPub.get(pubKey(b.publisher)), 5, 0.7);
  if (pb)
    vote(
      pb.t,
      1,
      `Verlag ${b.publisher}: ${pb.v} von ${pb.n} Werken ${LABEL.get(pb.t)}`,
    );
  const a = authorByKey.get(b.author_key);
  const pl = a?.wikidata_qid && parties.get(a.wikidata_qid);
  const pt = pl && PARTY.find(([re]) => pl.some((l) => re.test(l)));
  if (pt) vote(pt[1], 1, `Partei: ${pl.join(", ")}`);
  if (!votes.size) return null;
  const ranked = [...votes].sort((x, y) => y[1] - x[1]);
  const [t, v] = ranked[0];
  const conflict = ranked.length > 1;
  return {
    t,
    sure: v >= 2 && !conflict,
    why: why.join("; ") + (conflict ? " (widersprüchlich)" : ""),
  };
}

// ---------------------------------------------------------------------------------------------
// Zusammenführen und schreiben
// ---------------------------------------------------------------------------------------------
const out = {},
  rows = [];
for (const b of open) {
  const s1 = stage1(b);
  const s2 = s1 ? null : stage2(b);
  // Klassifikation (BK/Sachgruppe/Gattung) gegen eindeutige Titelwörter: bei Widerspruch nur Vorschlag
  const tt = s1?.cls ? titleTheme(b.title) : null;
  const clash = tt && tt.t !== s1.t;
  const r = s1
    ? {
        t: s1.t,
        src: "katalog",
        sure: !clash,
        why:
          s1.why +
          (clash
            ? `; widerspricht Titel (${tt.words.join(", ")} → ${LABEL.get(tt.t)})`
            : ""),
      }
    : s2
      ? { t: s2.t, src: "hinweis", sure: s2.sure, why: s2.why }
      : null;
  if (!r) continue;
  out[b.id] = r;
  rows.push({
    id: b.id,
    autor: [b.author_first, b.author_last].filter(Boolean).join(" "),
    titel: b.title,
    jahr: b.pub_year,
    verlag: b.publisher,
    thema: LABEL.get(r.t),
    stufe: r.src === "katalog" ? "1 Katalog" : "2 Hinweis",
    sicher: r.sure ? "ja" : "nein",
    begruendung: r.why,
  });
}
if (!SAMPLE) {
  fs.writeFileSync(path.join(PUB, "themen_auto.json"), JSON.stringify(out));
  fs.writeFileSync(
    path.join(ROOT, "data", "themen_auto.csv"),
    "﻿" + toCSV(rows.sort((x, y) => x.id - y.id)),
  );
}
const c = (f) => rows.filter(f).length;
console.log(
  `Stufe 1 (Katalog): ${c((r) => r.stufe[0] === "1")} · Stufe 2 sicher: ${c((r) => r.stufe[0] === "2" && r.sicher === "ja")} · nur Vorschlag: ${c((r) => r.sicher === "nein")} · weiter unbekannt: ${open.length - c((r) => r.sicher === "ja")} von ${open.length}`,
);
const byT = {};
for (const r of rows.filter((r) => r.sicher === "ja"))
  byT[r.thema] = (byT[r.thema] ?? 0) + 1;
console.log(byT);
if (SAMPLE)
  for (const r of rows)
    console.log(
      `${r.stufe} ${r.sicher.padEnd(4)} ${r.thema.padEnd(24)} | ${r.titel.slice(0, 60)} | ${r.autor} | ${r.begruendung.slice(0, 140)}`,
    );
