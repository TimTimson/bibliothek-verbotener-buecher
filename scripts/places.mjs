// Verlagsorte bereinigen und geokodieren (Wikidata, CC0).
//   „Frankfurt a/M.“ → Frankfurt am Main, „Zürich-Paris“ → Zürich (erster Ort), „— Berlin“ → Berlin
import { sparql, chunk } from "./lib.mjs";

// Mehrdeutige, abgekürzte oder historische Ortsnamen → eindeutige Wikidata-Bezeichnung
const ALIAS = {
  Frankfurt: "Frankfurt am Main",
  "Frankfurt a/M": "Frankfurt am Main",
  "Frankfurt a M": "Frankfurt am Main",
  "Frankfurt a. M": "Frankfurt am Main",
  "Frankfurt/Oder": "Frankfurt (Oder)",
  Freiburg: "Freiburg im Breisgau",
  "Freiburg i/Br": "Freiburg im Breisgau",
  "Freiburg i. Br": "Freiburg im Breisgau",
  "Freiburg/Schweiz": "Freiburg im Üechtland",
  Halle: "Halle (Saale)",
  "Halle a/S": "Halle (Saale)",
  "Halle a. S": "Halle (Saale)",
  Strassburg: "Straßburg",
  Strasburg: "Straßburg",
  Pressburg: "Bratislava",
  Reichenberg: "Liberec",
  "'-Ostrau'": "Ostrava",
  "-Ostrau": "Ostrava",
  "Mährisch-Ostrau": "Ostrava",
  "Mähr.-Ostrau": "Ostrava",
  "'-Leipa'": "Česká Lípa",
  "-Leipa": "Česká Lípa",
  "'-Münden'": "Hann. Münden",
  "-Münden": "Hann. Münden",
  "Buenos-Aires": "Buenos Aires",
  "Landsberg a. W": "Gorzów Wielkopolski",
  Mülhausen: "Mülhausen",
  "Wuppertal-Barmen": "Wuppertal",
  "Wuppertal-Ronsdorf": "Wuppertal",
  "Horw-Luzern": "Horw",
  "Schlieren-Zürich": "Schlieren",
  Stutgartt: "Stuttgart",
  "Baden/Schweiz": "Baden AG",
  "Laufenburg a/Rh": "Laufenburg (Baden)",
  "Limburg Lahn": "Limburg an der Lahn",
  "s'Hertogenbosch": "'s-Hertogenbosch",
  Haag: "Den Haag",
  Genf: "Genf",
  Zlin: "Zlín",
  Elberfeld: "Wuppertal",
  Ostrau: "Ostrava",
  Leipa: "Česká Lípa",
  Münden: "Hann. Münden",
  Moskau: "Moskau",
  Wien: "Wien",
  Prag: "Prag",
  Kiew: "Kiew",
  Charkow: "Charkiw",
  Lemberg: "Lwiw",
  Bern: "Bern",
  Basel: "Basel",
  London: "London",
  Paris: "Paris",
  Berlin: "Berlin",
  Hamburg: "Hamburg",
  Bautzen: "Bautzen",
  Jena: "Jena",
  Plauen: "Plauen",
  Graz: "Graz",
  Luzern: "Luzern",
};
// Feste Wikidata-IDs, wo die Suche über den Namen unsicher ist
const QID = {
  "Frankfurt am Main": "Q1794",
  "Frankfurt (Oder)": "Q4024",
  "Freiburg im Breisgau": "Q2833",
  "Halle (Saale)": "Q2814",
  Straßburg: "Q6602",
  Bratislava: "Q1780",
  Berlin: "Q64",
  Wien: "Q1741",
  Moskau: "Q649",
  Paris: "Q90",
  London: "Q84",
  Prag: "Q1085",
  Bern: "Q70",
  Basel: "Q78",
  Luzern: "Q4191",
  Hamburg: "Q1055",
  München: "Q1726",
  Leipzig: "Q2079",
  Dresden: "Q1731",
  Stuttgart: "Q1022",
  Zürich: "Q72",
  Amsterdam: "Q727",
  Köln: "Q365",
  Hannover: "Q1715",
  Potsdam: "Q1711",
  Warschau: "Q270",
  Graz: "Q13298",
  Innsbruck: "Q1735",
  Düsseldorf: "Q1718",
  "New York": "Q60",
  Breslau: "Q1799",
  Nürnberg: "Q2090",
  Stockholm: "Q1754",
  Wuppertal: "Q2107",
  Bautzen: "Q14835",
  Kiew: "Q1899",
  Mülhausen: "Q79815",
  "Freiburg im Üechtland": "Q36378",
  "Gorzów Wielkopolski": "Q104731",
  "Buenos Aires": "Q1486",
  Charkiw: "Q42308",
  Lwiw: "Q36036",
};

/** Rohangabe → bereinigter Ortsname (oder null, wenn unbrauchbar) */
export function cleanPlace(raw) {
  if (!raw) return null;
  let p = raw.trim();
  if (/^o\.\s*O\.?$/i.test(p)) return null;
  p = p.replace(/^.*\?\]?\s*/, ""); // „?] Prag“, Titelreste mit „?“
  p = p.replace(/^['"‚‘()[\]—–\-,>\s]+/, "").replace(/['"’()[\]\s,;:]+$/, ""); // „'- Strassburg'“, „) Berlin“, „Frankfurt a/M,“
  p = p
    .replace(/\s*<[^>]*>\s*/g, " ")
    .replace(/,\s*[A-ZÄÖÜ][a-zäöü]+\.?$/, "")
    .replace(/\s+\d{4}$/, "")
    .trim(); // „<Schweiz>“, „, Ostpr.“, Jahreszahl
  if (ALIAS[p.replace(/\.$/, "")]) return ALIAS[p.replace(/\.$/, "")];
  // Mehrere Orte („Zürich-Paris“, „Leipzig-Wien“): erster Ort, sofern beide Teile groß geschrieben sind
  const multi = p.match(
    /^([A-ZÄÖÜ][\wäöüßéèâ.]+(?: [A-Za-zäöü.]+)?)-([A-ZÄÖÜ][\wäöüßéèâ]+.*)$/,
  );
  if (
    multi &&
    !/^(Baden|Bad|Gross|Groß|Klein|Sankt|St|Neu|Alt|Ober|Nieder|Hohen)$/.test(
      multi[1],
    )
  )
    p = multi[1];
  p = p.replace(/\.$/, "");
  if (ALIAS[p]) return ALIAS[p];
  // Fragmente („M.“, „T.“, „Thür.“) und erkennbare Nicht-Orte (Personen-/Verlagsreste aus der OCR)
  if (
    p.length < 3 ||
    /^(Thür|Schwarzw|Legien|Felicien|Coop\. Etoile|Korst|Wisconsin)$/i.test(p)
  )
    return null;
  return p;
}

/** Geokodiert eine Liste bereinigter Ortsnamen → { name: {qid, lat, lon, label, country} } */
export async function geocodePlaces(names) {
  const out = {};
  const fixed = names.filter((n) => QID[n]),
    free = names.filter((n) => !QID[n]);
  const inEurope = (row) => {
    const [lon, lat] =
      row.c.value
        .match(/Point\(([-\d.]+) ([-\d.]+)\)/)
        ?.slice(1)
        .map(Number) ?? [];
    return lon > -12 && lon < 45 && lat > 34 && lat < 72;
  };
  // 1. Feste IDs
  for (const batch of chunk(fixed, 150)) {
    const r =
      await sparql(`SELECT ?item ?c ?label ?cl WHERE { VALUES ?item { ${batch.map((n) => "wd:" + QID[n]).join(" ")} }
      ?item wdt:P625 ?c . OPTIONAL { ?item rdfs:label ?label FILTER(LANG(?label)="de") }
      OPTIONAL { ?item wdt:P17 ?co . ?co rdfs:label ?cl FILTER(LANG(?cl)="de") } }`);
    for (const row of r.results.bindings) {
      const q = row.item.value.split("/").pop();
      // Sicherung: feste ID nur übernehmen, wenn die Bezeichnung zum Ortsnamen passt
      for (const n of batch.filter((n) => QID[n] === q)) {
        if (
          (row.label?.value ?? "")
            .toLowerCase()
            .startsWith(n.toLowerCase().slice(0, 4))
        )
          out[n] ??= toPlace(row, q);
        else free.push(n);
      }
    }
  }
  // 2. Übrige über die deutsche oder englische Bezeichnung; bei mehreren Treffern der bekannteste Ort
  for (const batch of chunk(free, 60)) {
    const values = batch
      .flatMap((n) =>
        ["de", "en", "mul"].map((l) => `${JSON.stringify(n)}@${l}`),
      )
      .join(" ");
    const r =
      await sparql(`SELECT ?name ?item ?c ?label ?cl ?sl WHERE { VALUES ?name { ${values} }
      ?item rdfs:label|skos:altLabel ?name ; wdt:P625 ?c ; wikibase:sitelinks ?sl .
      ?item wdt:P31 ?type . FILTER(?type NOT IN (wd:Q5, wd:Q4167410, wd:Q13442814, wd:Q482994, wd:Q7366))
      OPTIONAL { ?item rdfs:label ?label FILTER(LANG(?label)="de") }
      OPTIONAL { ?item wdt:P17 ?co . ?co rdfs:label ?cl FILTER(LANG(?cl)="de") } }`);
    // bei gleichnamigen Orten der bekannteste (Wikipedia-Sprachversionen), europäische Orte 5-fach gewichtet
    const best = {};
    for (const row of r.results.bindings) {
      const n = row.name.value,
        sl = Number(row.sl.value) * (inEurope(row) ? 5 : 1);
      if (!best[n] || sl > best[n].sl) best[n] = { row, sl };
    }
    for (const [n, { row }] of Object.entries(best))
      out[n] = toPlace(row, row.item.value.split("/").pop());
  }
  return out;
}

function toPlace(row, qid) {
  const [lon, lat] =
    row.c.value
      .match(/Point\(([-\d.]+) ([-\d.]+)\)/)
      ?.slice(1)
      .map(Number) ?? [];
  return {
    qid,
    lat,
    lon,
    label: row.label?.value ?? null,
    country: row.cl?.value ?? null,
  };
}
