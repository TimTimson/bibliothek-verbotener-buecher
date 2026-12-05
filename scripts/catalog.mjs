// Katalogdaten der Erstausgaben:
//   DNB (SRU, MARC21-xml, CC0)      → Titelnachweis, Seitenzahl, IDN, Digitalisat-Link
//   K10plus (GBV/SWB, SRU, CC0)     → Basisklassifikation (BK), RVK, DDC, GND-Schlagwörter, Gattung
//   DANTE (GBV, JSKOS)              → Klartexte der BK-Notationen
import { fetchJSON, norm, chunk } from "./lib.mjs";
import { fixUmlauts } from "./clean.mjs";

const STOP = new Set([
  "der",
  "die",
  "das",
  "und",
  "ein",
  "eine",
  "des",
  "den",
  "dem",
  "von",
  "vom",
  "zur",
  "zum",
  "im",
  "in",
  "an",
  "auf",
  "für",
  "mit",
  "aus",
  "bei",
  "über",
  "wie",
  "ist",
  "als",
  "oder",
  "the",
  "of",
  "and",
  "le",
  "la",
  "les",
  "de",
  "du",
  "et",
  "u",
]);

// Sachgruppen der DNB (DDC-basiert)
export const SACHGRUPPEN = {
  "000": "Allgemeines, Wissenschaft",
  "004": "Informatik",
  "010": "Bibliografien",
  "020": "Bibliotheks- und Informationswissenschaft",
  "030": "Enzyklopädien",
  "050": "Zeitschriften, fortlaufende Sammelwerke",
  "060": "Organisationen, Museumswissenschaft",
  "070": "Nachrichtenmedien, Journalismus, Verlagswesen",
  "080": "Allgemeine Sammelwerke",
  "090": "Handschriften, seltene Bücher",
  100: "Philosophie",
  130: "Parapsychologie, Okkultismus",
  150: "Psychologie",
  200: "Religion, Religionsphilosophie",
  220: "Bibel",
  230: "Theologie, Christentum",
  290: "Andere Religionen",
  300: "Sozialwissenschaften, Soziologie",
  310: "Statistik",
  320: "Politik",
  330: "Wirtschaft",
  333.7: "Natürliche Ressourcen, Energie, Umwelt",
  340: "Recht",
  350: "Öffentliche Verwaltung",
  355: "Militär",
  360: "Soziale Probleme, Sozialdienste",
  370: "Erziehung, Bildung",
  380: "Handel, Kommunikation, Verkehr",
  390: "Bräuche, Etikette, Folklore",
  400: "Sprache, Linguistik",
  420: "Englisch",
  430: "Deutsch",
  439: "Andere germanische Sprachen",
  440: "Französisch, romanische Sprachen",
  450: "Italienisch, Rumänisch",
  460: "Spanisch, Portugiesisch",
  470: "Latein",
  480: "Griechisch",
  490: "Andere Sprachen",
  491.8: "Slawische Sprachen",
  500: "Naturwissenschaften",
  510: "Mathematik",
  520: "Astronomie, Kartografie",
  530: "Physik",
  540: "Chemie",
  550: "Geowissenschaften",
  560: "Paläontologie",
  570: "Biowissenschaften, Biologie",
  580: "Pflanzen (Botanik)",
  590: "Tiere (Zoologie)",
  600: "Technik",
  610: "Medizin, Gesundheit",
  620: "Ingenieurwissenschaften, Maschinenbau",
  621.3: "Elektrotechnik, Elektronik",
  624: "Ingenieurbau, Umwelttechnik",
  630: "Landwirtschaft, Veterinärmedizin",
  640: "Hauswirtschaft, Familienleben",
  650: "Management",
  660: "Technische Chemie",
  670: "Industrielle Fertigung",
  690: "Hausbau, Bauhandwerk",
  700: "Künste, Bildende Kunst allgemein",
  710: "Landschaftsgestaltung, Raumplanung",
  720: "Architektur",
  730: "Plastik, Numismatik, Keramik",
  740: "Grafik, angewandte Kunst",
  741.5: "Comics, Cartoons, Karikaturen",
  750: "Malerei",
  760: "Druckgrafik, Drucke",
  770: "Fotografie, Video",
  780: "Musik",
  790: "Freizeitgestaltung, Darstellende Kunst",
  791: "Öffentliche Darbietungen, Film, Rundfunk",
  792: "Theater, Tanz",
  793: "Spiel",
  796: "Sport",
  800: "Literatur, Rhetorik, Literaturwissenschaft",
  810: "Englische Literatur Amerikas",
  820: "Englische Literatur",
  830: "Deutsche Literatur",
  839: "Literatur in anderen germanischen Sprachen",
  840: "Französische Literatur",
  850: "Italienische, rumänische Literatur",
  860: "Spanische, portugiesische Literatur",
  870: "Lateinische Literatur",
  880: "Griechische Literatur",
  890: "Literatur in anderen Sprachen",
  891.8: "Slawische Literatur",
  900: "Geschichte",
  910: "Geografie, Reisen",
  914.3: "Geografie, Reisen (Deutschland)",
  920: "Biografie, Genealogie, Heraldik",
  930: "Alte Geschichte, Archäologie",
  940: "Geschichte Europas",
  943: "Geschichte Deutschlands",
  950: "Geschichte Asiens",
  960: "Geschichte Afrikas",
  970: "Geschichte Nordamerikas",
  980: "Geschichte Südamerikas",
  990: "Geschichte der übrigen Welt",
  B: "Belletristik",
  K: "Kinder- und Jugendliteratur",
  S: "Schulbücher",
};

// --- MARC21-xml minimal parsen -------------------------------------------------------------------
// Nichtsortierzeichen (MARC: U+0098 … U+009C, z. B. „¬Die¬ Untersten“) und Zeichenreferenzen auflösen
const unxml = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
      String.fromCharCode(parseInt(n, 16)),
    )
    .replace(/[\u0098\u009c]/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
export function parseRecords(xml) {
  return [
    ...xml.matchAll(
      /<record[^>]*xmlns="http:\/\/www\.loc\.gov\/MARC21\/slim"[^>]*>([\s\S]*?)<\/record>/g,
    ),
  ].map(([, rec]) => {
    const fields = [];
    for (const [, tag, body] of rec.matchAll(
      /<datafield[^>]*\btag="(\d{3})"[^>]*>([\s\S]*?)<\/datafield>/g,
    )) {
      fields.push({
        tag,
        subs: [
          ...body.matchAll(
            /<subfield[^>]*\bcode="(.)"[^>]*>([\s\S]*?)<\/subfield>/g,
          ),
        ].map(([, c, v]) => [c, unxml(v)]),
      });
    }
    const ctrl = Object.fromEntries(
      [
        ...rec.matchAll(
          /<controlfield[^>]*\btag="(\d{3})"[^>]*>([\s\S]*?)<\/controlfield>/g,
        ),
      ].map(([, t, v]) => [t, v]),
    );
    const get = (tag, code) =>
      fields
        .filter((f) => f.tag === tag)
        .flatMap((f) => f.subs.filter(([c]) => c === code).map(([, v]) => v));
    const sub2 = (f, code) => f.subs.find(([c]) => c === code)?.[1] ?? "";
    return {
      idn: ctrl["001"],
      title: [get("245", "a")[0], get("245", "b")[0]]
        .filter(Boolean)
        .join(" : ")
        .replace(/\s*[/:;]\s*$/, ""),
      year:
        Number(
          (get("264", "c")[0] ?? get("260", "c")[0] ?? "").match(/\d{4}/)?.[0],
        ) || null,
      place: get("264", "a")[0] ?? get("260", "a")[0] ?? "",
      publisher: get("264", "b")[0] ?? get("260", "b")[0] ?? "",
      extent: get("300", "a")[0] ?? null,
      lang: get("041", "a"),
      translatedFrom: get("041", "h"),
      sachgruppen: fields
        .filter((f) => f.tag === "082" && /sdnb/.test(sub2(f, "2")))
        .flatMap((f) => f.subs.filter(([c]) => c === "a").map(([, v]) => v)),
      subjects: [
        ...new Set(
          [
            ...fields.filter(
              (f) => f.tag === "650" && /gnd/.test(sub2(f, "2")),
            ),
            ...fields.filter((f) => f.tag === "689"),
          ]
            .filter((f) => !f.subs.some(([c]) => c === "A")) // Zeitschlagwort-Platzhalter „Geschichte“ o. ä. ohne GND
            .map((f) => sub2(f, "a"))
            .filter(Boolean),
        ),
      ],
      bk: fields
        .filter((f) => f.tag === "084" && sub2(f, "2") === "bkl")
        .flatMap((f) => f.subs.filter(([c]) => c === "a").map(([, v]) => v)),
      rvk: fields
        .filter((f) => f.tag === "084" && sub2(f, "2") === "rvk")
        .flatMap((f) => f.subs.filter(([c]) => c === "a").map(([, v]) => v)),
      ddc: get("082", "a").filter((v) => /^\d{3}/.test(v)),
      genres: fields
        .filter((f) => f.tag === "655" && /gnd/.test(sub2(f, "2")))
        .map((f) => sub2(f, "a"))
        .filter(Boolean),
      digital:
        fields
          .filter(
            (f) =>
              f.tag === "856" &&
              /Langzeitarchivierung|Resolving/.test(sub2(f, "x")),
          )
          .map((f) => sub2(f, "u"))[0] ?? null,
      toc:
        fields
          .filter(
            (f) => f.tag === "856" && /Inhaltsverzeichnis/.test(sub2(f, "3")),
          )
          .map((f) => sub2(f, "u"))[0] ?? null,
    };
  });
}

/** Seitenzahl aus „VII, 238 S.“, „212 S., 4 Bl.“ → größte arabische Zahl vor „S.“ */
export function pagesOf(extent) {
  if (!extent || /\b(bd|bde|band|teile?)\b/i.test(extent)) return null;
  const m = [...extent.matchAll(/(\d+)\s*S\b/g)].map((x) => Number(x[1]));
  return m.length ? Math.max(...m) : null;
}

const sru = (query) =>
  "https://services.dnb.de/sru/dnb?" +
  new URLSearchParams({
    version: "1.1",
    operation: "searchRetrieve",
    query,
    recordSchema: "MARC21-xml",
    maximumRecords: "20",
  });
const sruK10 = (query) =>
  "https://sru.k10plus.de/opac-de-627?" +
  new URLSearchParams({
    version: "1.1",
    operation: "searchRetrieve",
    query,
    recordSchema: "marcxml",
    maximumRecords: "30",
  });

export async function fetchText(url) {
  // fetchJSON speichert nur JSON; XML wird als {xml} gecacht
  const r = await fetchJSON(url, {
    headers: { Accept: "application/xml" },
    raw: true,
  });
  return r?.xml ?? "";
}

// Suchwörter mit echten Umlauten (der DNB-Index normalisiert ä/ae nicht zuverlässig)
export const titleWords = (t) =>
  fixUmlauts(t)
    .toLowerCase()
    .split(/[^a-zäöüßàâçéèêëîïôûùüÿñæœ]+/)
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
export const cqlEsc = (s) => s.replace(/["\\]/g, "");

export function scoreRecord(rec, book) {
  const a = norm(fixUmlauts(book.title)).replace(
    /^(der|die|das|ein|eine) /,
    "",
  );
  const b = norm(rec.title).replace(/^(der|die|das|ein|eine) /, "");
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  const titleOk =
    a === b ||
    (s.length >= 6 && l.startsWith(s)) ||
    (titleWords(book.title).length >= 2 &&
      titleWords(book.title).every((w) => b.includes(norm(w))));
  if (!titleOk) return -Infinity;
  let score = a === b ? 3 : 1;
  if (book.pub_year && rec.year)
    score +=
      rec.year === book.pub_year
        ? 4
        : Math.abs(rec.year - book.pub_year) <= 1
          ? 2
          : -6;
  if (
    book.place &&
    rec.place &&
    norm(rec.place).includes(norm(book.place).split(" ")[0])
  )
    score += 2;
  if (
    book.publisher &&
    rec.publisher &&
    norm(rec.publisher).includes(norm(book.publisher).split(" ")[0])
  )
    score += 1;
  if (rec.translatedFrom.length) score -= 2;
  if (rec.extent) score += /online-ressource/i.test(rec.extent) ? -2 : 0.5; // gedruckte Ausgabe bevorzugen
  return score;
}

/** Sucht die Erstausgabe eines Buchs. lastNames: mögliche Schreibungen des Nachnamens. */
export async function findDnb(book, lastNames) {
  const words = titleWords(book.title)
    .sort((x, y) => y.length - x.length)
    .slice(0, 5);
  if (!words.length) return null;
  const tit = `tit=(${words.map(cqlEsc).join(" and ")})`;
  const per = lastNames.length
    ? ` and (${lastNames.map((n) => `per="${cqlEsc(n)}"`).join(" or ")})`
    : "";
  const yr = book.pub_year
    ? ` and jhr>=${book.pub_year - 1} and jhr<=${book.pub_year + 1}`
    : "";
  const attempts = [tit + per + yr];
  if (yr) attempts.push(tit + per);
  if (per && yr) attempts.push(tit + yr);
  for (const q of attempts) {
    const recs = parseRecords(await fetchText(sru(q)));
    const scored = recs
      .map((r) => ({ r, s: scoreRecord(r, book) }))
      .filter((x) => x.s > -Infinity)
      .sort((x, y) => y.s - x.s);
    if (scored.length) {
      const { r, s } = scored[0];
      return {
        ...r,
        score: s,
        query: q,
        confidence: s >= 7 ? "hoch" : s >= 4 ? "mittel" : "niedrig",
      };
    }
  }
  return null;
}

/** Alle passenden K10plus-Datensätze (verschiedene Bibliotheken) eines Titels: Erschließung zusammenführen */
export async function findK10(book, lastNames) {
  const words = titleWords(book.title)
    .sort((x, y) => y.length - x.length)
    .slice(0, 4);
  if (!words.length) return null;
  const tit = `pica.tit="${words.map(cqlEsc).join(" ")}"`;
  const per = lastNames.length
    ? ` and (${lastNames.map((n) => `pica.per="${cqlEsc(n)}"`).join(" or ")})`
    : "";
  for (const q of per ? [tit + per, tit] : [tit]) {
    const recs = parseRecords(await fetchText(sruK10(q)));
    // nur zeitgenössische Ausgaben (Jahr ±1 oder ohne Jahr, dann Ort/Verlag passend)
    const ok = recs
      .map((r) => ({ r, s: scoreRecord(r, book) }))
      .filter(
        ({ r, s }) =>
          s >= 2 &&
          (!book.pub_year ||
            (r.year ? Math.abs(r.year - book.pub_year) <= 1 : s >= 3)),
      );
    if (!ok.length) continue;
    const uniq = (xs) => [...new Set(xs)];
    const best = ok.sort((x, y) => y.s - x.s)[0];
    return {
      records: ok.length,
      ppn: best.r.idn,
      extent: ok.map(({ r }) => r.extent).find(Boolean) ?? null,
      bk: uniq(ok.flatMap(({ r }) => r.bk)),
      rvk: uniq(ok.flatMap(({ r }) => r.rvk)),
      ddc: uniq(ok.flatMap(({ r }) => r.ddc)),
      subjects: uniq(ok.flatMap(({ r }) => r.subjects)),
      genres: uniq(ok.flatMap(({ r }) => r.genres)),
      score: best.s,
      query: q,
    };
  }
  return null;
}

/** Klartexte für BK-Notationen (inkl. Hauptklassen) aus DANTE */
export async function bkLabels(notations) {
  const all = [
    ...new Set(notations.flatMap((n) => [n, n.split(".")[0]])),
  ].sort();
  const out = {};
  for (const batch of chunk(all, 40)) {
    const url =
      "https://api.dante.gbv.de/data?" +
      new URLSearchParams({
        uri: batch
          .map((n) => `http://uri.gbv.de/terminology/bk/${n}`)
          .join("|"),
        properties: "prefLabel,notation",
      });
    for (const c of (await fetchJSON(url)) ?? [])
      if (c.notation?.[0]) out[c.notation[0]] = c.prefLabel?.de ?? null;
  }
  return out;
}

/** DDC-Notation → DNB-Sachgruppe: erst Sondergruppen mit Punkt (741.5), dann 943 → 940 → 900 */
export function ddcToSachgruppe(ddc) {
  const d = String(ddc).trim();
  for (const k of Object.keys(SACHGRUPPEN).filter((k) => k.includes(".")))
    if (d.startsWith(k)) return SACHGRUPPEN[k];
  const three = d.slice(0, 3);
  for (const k of [three, three.slice(0, 2) + "0", three[0] + "00"])
    if (SACHGRUPPEN[k]) return SACHGRUPPEN[k];
  return null;
}
