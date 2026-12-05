// Abgleich mit den „Schwarzen Listen“ von Wolfgang Herrmann (1933), der Grundlage der Bücherverbrennungen
// im Mai/Juni 1933. Quelle: de.wikipedia „Liste der 1933 verbrannten Bücher“ (CC BY-SA 4.0).
//
// Wichtig: Die Listen nennen, was ausgesondert und verbrannt werden sollte. Welche Bücher in welcher
// Stadt tatsächlich verbrannt wurden, ist nicht titelgenau überliefert.
import { fetchJSON, norm } from "./lib.mjs";

const stripMarkup = (s) =>
  s
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1") // [[Ziel|Text]] → Text
    .replace(/'''?/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, "")
    .trim();

/** Titel aus einer **-Zeile: alle ''kursiven'' Abschnitte */
const titlesIn = (line) =>
  [...line.matchAll(/''(?!')(.+?)''(?!')/g)]
    // „''[[Biene Maja]], [[Himmelsvolk]], [[Indienfahrt]]''“ = drei Titel in einem kursiven Block
    .flatMap((m) =>
      /\]\],\s*\[\[/.test(m[1]) ? m[1].split(/(?<=\]\]),\s*(?=\[\[)/) : [m[1]],
    )
    .map((t) =>
      stripMarkup(t)
        .replace(/[.,;:]+$/, "")
        .trim(),
    )
    .filter(Boolean);

/** Liest die Listen in Einträge: { category, persons: [{target, display}], label, scope, titles, except } */
export async function loadBurnLists() {
  const url =
    "https://de.wikipedia.org/w/api.php?" +
    new URLSearchParams({
      action: "parse",
      page: "Liste der 1933 verbrannten Bücher",
      prop: "wikitext",
      format: "json",
      formatversion: "2",
    });
  const text = (await fetchJSON(url)).parse.wikitext;
  const body = text.slice(
    text.indexOf("== Die Listen des Bibliothekars Herrmann"),
    text.indexOf("== Literatur =="),
  );
  const entries = [];
  let category = null,
    cur = null;
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    const h = line.match(/^===\s*(.+?)\s*===$/);
    if (h) {
      category = h[1];
      cur = null;
      continue;
    }
    if (/^\*\*/.test(line)) {
      if (!cur) continue;
      const t = titlesIn(line);
      if (/^\*\*\s*\(außer/.test(line)) cur.except.push(...t);
      else if (/^\*\*\s*\(z\.\s*(&nbsp;)?\s*B\.\)/.test(line))
        cur.examples.push(...t);
      else cur.titles.push(...t);
      continue;
    }
    if (/^\*/.test(line)) {
      const persons = [
        ...line.matchAll(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g),
      ].map(([, target, display]) => ({
        target: target.trim(),
        display: (display ?? target).trim(),
      }));
      const all = /'''\s*(alles|sämtliche schriften)/i.test(line);
      const only = /'''\s*nur\s*'''/i.test(line);
      // Ohne Link und ohne „Name, Vorname“-Muster: Sammelwerk/Titel (z. B. „Anthologie jüngster Lyrik“)
      const plain = stripMarkup(line.replace(/^\*\s*/, "")).replace(
        /\s*[–-]\s*(alles|sämtliche schriften).*$/i,
        "",
      );
      cur = {
        category,
        persons,
        label: plain,
        all,
        only,
        titles: [],
        examples: [],
        except: [],
        isWork:
          !persons.length &&
          !/^[^,]+,\s*[A-ZÄÖÜ][a-zäöü]*\.?(\s|$)/.test(plain) &&
          !/:$/.test(plain),
      };
      entries.push(cur);
    }
  }
  // Umfang je Eintrag
  for (const e of entries) {
    e.scope = e.isWork
      ? "Titel"
      : e.only || (e.titles.length && !e.all)
        ? "Titel"
        : "Gesamtwerk";
  }
  return entries;
}

/** Wikipedia-Artikel → Wikidata-ID (inkl. Weiterleitungen) */
export async function resolveQids(targets) {
  const out = {};
  const list = [...new Set(targets)];
  for (let i = 0; i < list.length; i += 50) {
    const batch = list.slice(i, i + 50);
    const url =
      "https://de.wikipedia.org/w/api.php?" +
      new URLSearchParams({
        action: "query",
        titles: batch.join("|"),
        prop: "pageprops",
        ppprop: "wikibase_item",
        redirects: "1",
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
    const qid = new Map(
      (r?.query?.pages ?? []).map((p) => [p.title, p.pageprops?.wikibase_item]),
    );
    for (const t of batch) {
      let k = t;
      for (let j = 0; j < 3 && alias.has(k); j++) k = alias.get(k);
      if (qid.get(k)) out[t] = qid.get(k);
    }
  }
  return out;
}

const tnorm = (t) => norm(t).replace(/^(der|die|das|ein|eine) /, "");
export function sameTitle(a, b) {
  const x = tnorm(a),
    y = tnorm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  return s.length >= 8 && l.startsWith(s);
}
