// Bereinigung der Titel und Zusatzinfos aus der Originalliste (1938).

// ---------------------------------------------------------------------------------------------
// Tilde auflösen: „Ordnungswort, Rest mit ~“ → Rest, in dem ~ durch das Ordnungswort ersetzt ist.
//   „Sinne, Die fünf ~. Ihr Einfluss …“   → „Die fünf Sinne. Ihr Einfluss …“
//   „Sowjetunion, 15 Jahre ~.“             → „15 Jahre Sowjetunion“
//   „Roda-Roda. --~ und die 40 Schurken“   → „Roda-Roda und die 40 Schurken“
//   „Sämtliche Schriften von und über ~“   → ~ steht für den Namen der Autor*in
// ---------------------------------------------------------------------------------------------
function resolveTilde(title, authorName) {
  if (!title.includes("~")) return title;
  let t;
  const m = title.match(/^(.+?)(?:,\s*|\.\s*-+\s*)(.*~.*)$/);
  if (/^sämtliche/i.test(title) && authorName)
    t = title.replace("~", authorName);
  else if (m) {
    const [, keyword, rest] = m;
    // Leerzeichen um ~ ergänzen, wo sie in der Vorlage fehlen („Die~ der“, „grosse~für“)
    t = rest.replace(
      /(\S)?~(\S)?/,
      (_, a, b) =>
        (a ? a + " " : "") +
        keyword.trim() +
        (b ? (/[.,;:!?)]/.test(b) ? b : " " + b) : ""),
    );
  } else return title;
  t = t.replace(/\s+/g, " ").trim();
  // „~.“ am Ende: Der Punkt gehört zur Listenzeile, nicht zum Titel
  if (/~\.\s*$/.test(title)) t = t.replace(/\.$/, "");
  return t;
}

// ---------------------------------------------------------------------------------------------
// Transliterierte Umlaute zurückwandeln (Fuehrer → Führer, Oesterreich → Österreich).
// Nur an Positionen, die keine echten Buchstabenfolgen sind, plus Ausnahmeliste.
// ---------------------------------------------------------------------------------------------
const KEEP = new Set([
  // Namen und Lehnwörter mit echtem ae/oe/ue
  "israel",
  "jisrael",
  "michael",
  "raphael",
  "samuel",
  "manuel",
  "caesar",
  "caesaren",
  "aeiou",
  "poesie",
  "poet",
  "poeten",
  "poetik",
  "goethe",
  "goethes",
  "goebbels",
  "goetz",
  "oboe",
  "joel",
  "noel",
  "autoemanzipation",
  "buenos",
  "nues",
  "muenzer",
  // französisch / niederländisch / englisch
  "guerre",
  "vague",
  "prague",
  "margueritte",
  "bruinboek",
  "bloedmystiek",
  "boek",
  "boeken",
  "blue",
  "true",
]);
const MAP = {
  ae: "ä",
  oe: "ö",
  ue: "ü",
  Ae: "Ä",
  Oe: "Ö",
  Ue: "Ü",
  AE: "Ä",
  OE: "Ö",
  UE: "Ü",
};

export function fixUmlauts(text) {
  return text.replace(/[A-Za-zÄÖÜäöüß]+/g, (word) => {
    const lw = word.toLowerCase();
    if (KEEP.has(lw) || KEEP.has(lw.replace(/s$/, ""))) return word;
    if (word.length > 2 && word === word.toUpperCase()) return word; // Abkürzungen
    return (
      word
        // ue: nicht nach Vokal (Feuer, Bauer, neue), q/g (Quelle, guerre) und nicht in „-uel(l)“ (sexuell, Duell)
        .replace(
          /(?<![aeiouäöüqgAEIOUÄÖÜQG])(ue|Ue|UE)(?!ll|l\b|le?n?\b)/g,
          (m) => MAP[m],
        )
        // ae/oe: nicht nach Vokal (z. B. „Aero“ in Komposita bleibt über KEEP)
        .replace(/(?<![aeiouäöüAEIOUÄÖÜ])(ae|oe|Ae|Oe|AE|OE)/g, (m) => MAP[m])
    );
  });
}

export function cleanTitle(title, authorName) {
  if (!title) return title;
  return fixUmlauts(resolveTilde(title.trim(), authorName));
}

// ---------------------------------------------------------------------------------------------
// Verbotsumfang und Zusatzinfos
// ---------------------------------------------------------------------------------------------
/** 'Gesamtwerk' (sämtliche Schriften einer Person) | 'Sämtliche Ausgaben' (des Titels) | 'Einzeltitel' */
export function banScope(title, info) {
  if (
    /^sämtliche (schriften|werke|veröffentlichungen)/i.test(title ?? "") ||
    /^sämtliche (schriften|veröffentlichungen)/i.test(info ?? "")
  )
    return "Gesamtwerk";
  if (/sämtl(\.|iche) ausgaben/i.test(info ?? "")) return "Sämtliche Ausgaben";
  return "Einzeltitel";
}

/** Einschränkung des Verbots, z. B. „aus Freidenker- u. SPD.-Verlagen“ */
export const banNote = (info) =>
  info?.match(/sämtl(?:\.|iche) ausgaben (aus .+)$/i)?.[1] ?? null;

/** Tarnschrift: Exilschrift unter harmlosem Titel */
export const isCamouflage = (info) => /tarn/i.test(info ?? "");

/** Mitwirkende aus den Zusatzinfos: „mit Walter Tezlaff“, „u. Werner Jansen“, „Hrsg. von Elga Kern.“ */
export function contributors(info) {
  const m = (info ?? "").match(/^(?:mit|u\.|und)\s+(.+?)\.?$/i);
  if (m) return { role: "Mitautor*in", name: m[1].trim() };
  const h = (info ?? "").match(/hrsg\.? von\s+(.+?)\.?$/i);
  if (h) return { role: "Herausgeber*in", name: h[1].trim() };
  return null;
}

/** Reihenangabe: „(= Das grosse Abenteuer. Teil 3.)“, „(Miniaturbibliothek, 481—483.)“ */
export const series = (info) =>
  info?.match(/\(=?\s*([^)]+?)\.?\)/)?.[1] ?? null;
