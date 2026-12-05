// Hilfsfunktionen für die Anreicherungs-Pipeline: CSV, HTTP mit Disk-Cache, Parallelisierung.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const CACHE_DIR = path.join(ROOT, "data", "cache");
const UA =
  "verbannte-buecher-enrichment/0.1 (Open-Data-Berlin Datavis; nodejs)";

export function parseCSV(text, sep = ";") {
  const rows = [];
  let row = [],
    f = "",
    q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(f);
      f = "";
    } else if (c === "\n") {
      row.push(f);
      rows.push(row);
      row = [];
      f = "";
    } else if (c !== "\r") f += c;
  }
  if (f || row.length) {
    row.push(f);
    rows.push(row);
  }
  const header = rows.shift();
  return rows
    .filter((r) => r.length > 1)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

export function toCSV(objs, sep = ";") {
  const cols = Object.keys(objs[0]);
  const esc = (v) => {
    const s = v == null ? "" : Array.isArray(v) ? v.join(" | ") : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return (
    [
      cols.join(sep),
      ...objs.map((o) => cols.map((c) => esc(o[c])).join(sep)),
    ].join("\n") + "\n"
  );
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET/POST mit Datei-Cache und Retry (429/5xx). Gibt geparstes JSON zurück. */
export async function fetchJSON(url, { body, headers = {}, raw = false } = {}) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const key = crypto
    .createHash("sha1")
    .update(url + (body ?? ""))
    .digest("hex");
  const file = path.join(CACHE_DIR, key + ".json");
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(90000),
        method: body ? "POST" : "GET",
        body,
        headers: { "User-Agent": UA, Accept: "application/json", ...headers },
      });
      if (res.status === 429 || res.status >= 500) {
        const wait = Math.min(
          Number(res.headers.get("retry-after")) * 1000 || 2000 * 2 ** attempt,
          60000,
        );
        console.warn(
          `  [${res.status}] Retry in ${wait / 1000}s: ${url.slice(0, 80)}`,
        );
        await sleep(wait);
        continue;
      }
      if (res.status === 404) {
        fs.writeFileSync(file, "null");
        return null;
      }
      if (!res.ok) throw new Error(`${res.status} ${url.slice(0, 120)}`);
      const json = raw ? { xml: await res.text() } : await res.json();
      fs.writeFileSync(file, JSON.stringify(json));
      return json;
    } catch (e) {
      console.warn(`  [Fehler] ${e.message.slice(0, 120)}`);
      if (attempt === 5) throw e;
      await sleep(1500 * 2 ** attempt);
    }
  }
}

export async function sparql(query) {
  return fetchJSON("https://query.wikidata.org/sparql", {
    body: new URLSearchParams({ query, format: "json" }).toString(),
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/sparql-results+json",
    },
  });
}

/** Führt fn über items mit begrenzter Parallelität aus. */
export async function pool(items, n, fn, label = "") {
  const out = new Array(items.length);
  let i = 0,
    done = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
        if (label && ++done % 100 === 0)
          process.stdout.write(`  ${label}: ${done}/${items.length}\r`);
      }
    }),
  );
  if (label) console.log(`  ${label}: ${items.length}/${items.length}`);
  return out;
}

export const chunk = (arr, n) =>
  Array.from({ length: Math.ceil(arr.length / n) }, (_, i) =>
    arr.slice(i * n, i * n + n),
  );

/** Varianten für transliterierte Umlaute (Mueller → Müller). */
export function umlautVariants(s) {
  const out = new Set([s]);
  const map = { ae: "ä", oe: "ö", ue: "ü", Ae: "Ä", Oe: "Ö", Ue: "Ü" };
  const re = /(?<![aeqAEQ])(ae|oe|ue|Ae|Oe|Ue)/g;
  const hits = [...s.matchAll(re)];
  if (!hits.length || hits.length > 3) return [...out];
  for (let mask = 1; mask < 1 << hits.length; mask++) {
    let r = "",
      last = 0;
    hits.forEach((h, j) => {
      r += s.slice(last, h.index) + ((mask >> j) & 1 ? map[h[0]] : h[0]);
      last = h.index + 2;
    });
    out.add(r + s.slice(last));
  }
  return [...out];
}

export const norm = (s) =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const yearOf = (s) => {
  const m = String(s ?? "").match(/^-?(\d{3,4})/);
  return m ? Number(m[1]) : null;
};
