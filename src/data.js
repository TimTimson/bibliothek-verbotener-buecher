// Gemeinsamer Daten-Loader: lädt books.json, authors.json, themen_manuell.json und themen_auto.json einmal und teilt sie zwischen den Ansichten.
import { useEffect, useState } from "react";

let cache = null;
function load() {
  if (!cache) {
    const base = import.meta.env.BASE_URL;
    cache = Promise.all([
      fetch(`${base}data/books.json`).then((r) => r.json()),
      fetch(`${base}data/authors.json`).then((r) => r.json()),
      // händische Themen-Zuordnung { buch-id: cluster } (siehe Ansicht #zuordnen)
      fetch(`${base}data/themen_manuell.json`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})),
      // automatische Zuordnung { buch-id: { t, src, sure, why } } (scripts/themes.mjs)
      fetch(`${base}data/themen_auto.json`)
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})),
    ]).then(([books, authors, manual, auto]) => ({
      books,
      authors,
      manual,
      auto,
    }));
  }
  return cache;
}

export function useData() {
  const [data, setData] = useState(null);
  useEffect(() => {
    load().then(setData);
  }, []);
  return data;
}

/** Händische Themen-Zuordnung im geteilten Cache ersetzen (andere Ansichten sehen sie beim nächsten Öffnen) */
export function updateManual(manual) {
  cache?.then((d) => {
    d.manual = manual;
  });
}
