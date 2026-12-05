// Aufbereitung für das Bücherregal: Bücher mit Thema und Autor*in, feste Reihenfolge
// (Thema → Jahr → Autor*in) und die Gruppierungen für „Geordnet nach …“.
import { ALL_CLUSTERS, themeSource } from "./clusters.js";

export const OK = new Set(["hoch", "mittel"]); // sichere Zuordnung der Autor*in
export const onBurnList = (b) => !!b.burn_list && b.burn_list !== "ausgenommen";
export const ORDER = new Map(ALL_CLUSTERS.map(([k], i) => [k, i]));
export const COLOR = new Map(ALL_CLUSTERS.map(([k, , c]) => [k, c]));

/** Anführungszeichen in Texten aus den Daten als Guillemets: „…“ / “…” / "…" → »…«, ‚…‘ → ›…‹ */
const guill = (t) =>
  typeof t !== "string"
    ? t
    : t
        .replace(/“([^“”„]*)”/g, "»$1«")
        .replace(/„/g, "»")
        .replace(/[“”]/g, "«")
        .replace(/‚/g, "›")
        .replace(/‘/g, "‹")
        .replace(/"([^"\n]+)"/g, "»$1«");
const guillAll = (o, keys) => {
  const r = { ...o };
  for (const k of keys) r[k] = guill(o[k]);
  return r;
};

/** Alle Bücher mit Autor*in (a), Thema (cl) und Herkunft der Zuordnung (src), sortiert nach Thema, Jahr, Autor*in */
export function prepareBooks(data) {
  const aBy = new Map(
    data.authors
      .filter((a) => OK.has(a.match_confidence))
      .map((a) => [a.author_key, guillAll(a, ["bio", "description"])]),
  );
  return data.books
    .map((b) => {
      const [cl, src] = themeSource(b, data.manual, data.auto);
      return {
        ...guillAll(b, ["title", "publisher", "description"]),
        a: aBy.get(b.author_key),
        cl,
        src,
        manual: src === "manual",
      };
    })
    .sort(
      (x, y) =>
        ORDER.get(x.cl) - ORDER.get(y.cl) ||
        (x.pub_year ?? 9999) - (y.pub_year ?? 9999) ||
        (x.author_last ?? "~").localeCompare(y.author_last ?? "~", "de"),
    );
}

const TOP_PLACES = 14;
const fixedGroups = (B, defs, keyOf) =>
  defs.map(([key, label]) => ({
    key,
    label,
    books: B.filter((b) => keyOf(b) === key),
  }));
const lastName = (b) =>
  (b.a?.last_name ?? b.author_last ?? "").replace(/^(von|van|de|zu)\s+/i, "");
const initial = (b) => {
  const l = lastName(b);
  return l ? l[0].toUpperCase().normalize("NFD")[0] : null;
};

// Gruppierungen: [Bezeichnung, (Bücher in Grundreihenfolge) → [{ key, label, books }]].
// Die Reihenfolge hier ist die Reihenfolge in der Auswahl „Geordnet nach“.
export const GROUPINGS = {
  author: [
    "Autor*in A–Z",
    (B) => {
      const keys = [...new Set(B.map(initial).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "de"),
      );
      const byName = (x, y) =>
        lastName(x).localeCompare(lastName(y), "de") ||
        x.title.localeCompare(y.title, "de");
      return fixedGroups(
        B,
        [...keys.map((k) => [k, k]), ["–", "ohne Autor*in"]],
        (b) => initial(b) ?? "–",
      ).map((g) => ({ ...g, books: g.books.slice().sort(byName) }));
    },
  ],
  theme: ["Thema", (B) => fixedGroups(B, ALL_CLUSTERS, (b) => b.cl)],
  // 1939 ist das letzte Erscheinungsjahr im Datensatz und bekommt eine eigene Gruppe („nach 1939“ bleibt leer)
  year: [
    "Erscheinungsjahr",
    (B) => {
      const ys = [
        ...new Set(
          B.map((b) => b.pub_year).filter((y) => y >= 1900 && y <= 1939),
        ),
      ].sort((a, b) => a - b);
      const keyOf = (b) =>
        b.pub_year == null
          ? "ohne"
          : b.pub_year < 1900
            ? "vor"
            : b.pub_year > 1939
              ? "nach"
              : String(b.pub_year);
      return fixedGroups(
        B,
        [
          ["vor", "vor 1900"],
          ...ys.map((y) => [String(y), String(y)]),
          ["nach", "nach 1939"],
          ["ohne", "ohne Jahr"],
        ],
        keyOf,
      );
    },
    "regal",
  ],
  place: [
    "Verlagsort",
    (B) => {
      const n = new Map();
      for (const b of B)
        if (b.place_qid) n.set(b.place_qid, (n.get(b.place_qid) ?? 0) + 1);
      const top = [...n]
        .sort((a, b) => b[1] - a[1])
        .slice(0, TOP_PLACES)
        .map(([q]) => q);
      const name = new Map(
        B.filter((b) => b.place_qid).map((b) => [b.place_qid, b.place_name]),
      );
      return fixedGroups(
        B,
        [
          ...top.map((q) => [q, name.get(q)]),
          ["__more", "weitere Orte"],
          ["__none", "ohne Ortsangabe"],
        ],
        (b) =>
          !b.place_qid
            ? "__none"
            : top.includes(b.place_qid)
              ? b.place_qid
              : "__more",
      );
    },
  ],
  burn: [
    "Bücherverbrennung",
    (B) =>
      fixedGroups(
        B,
        [
          ["ja", "auf den Schwarzen Listen 1933"],
          ["nein", "nicht auf den Listen"],
        ],
        (b) => (onBurnList(b) ? "ja" : "nein"),
      ),
  ],
  scope: [
    "Gesamtwerk",
    (B) =>
      fixedGroups(
        B,
        [
          ["ges", "Gesamtwerk verboten"],
          ["einzel", "einzelne Titel / sämtliche Ausgaben"],
        ],
        (b) => (b.ban_scope === "Gesamtwerk" ? "ges" : "einzel"),
      ),
  ],
};
