# Bibliothek verbotener Bücher

**Website:** [verbotene-buecher.honigmitoe.de](https://verbotene-buecher.honigmitoe.de)

Interaktive Datenstory über die mehr als 4.000 Bücher, die während des NS-Regimes in Deutschland verboten wurden.
Grundlage ist die _Liste des schädlichen und unerwünschten Schrifttums_ (Stand 1938), die als offener Datensatz
[Liste der verbannten Bücher](https://daten.berlin.de/datensaetze/simple_search_wwwberlindeverbanntebuechersuche)
auf daten.berlin.de vorliegt (lokal: `buecher.csv`).

Beitrag zum Open-Data-Ideenwettbewerb Berlin 2026/27.

## Starten

Voraussetzung: Node.js 20 oder neuer.

```bash
npm install
npm run dev      # Entwicklungsserver, http://localhost:5173
npm run build    # statische Website nach dist/ (auf jedem Webserver lauffähig)
npm run preview  # gebaute Website lokal ansehen
npm run lint     # Code prüfen (oxlint)
npm run format   # Code formatieren (Prettier, Standard-Einstellungen)
```

Die aufbereiteten Daten liegen fertig in `public/data/`. Für die Website muss die Pipeline nicht laufen.

## Projektstruktur

```
buecher.csv                 Ausgangsdatensatz (daten.berlin.de)
scripts/                    Datenaufbereitung (Node.js)
data/                       Zwischenergebnisse als CSV zur Durchsicht; data/cache/ = HTTP-Cache (nicht im Repository)
public/data/                Daten für die Website (books.json, authors.json, themen_*.json)
public/img/                 Bilder: Hero-Cover, Papier-Texturen, Kartensymbole, Titelblatt der Liste 1935
src/                        Website (React)
METHODIK.md                 ausführliche Methodik: Quellen, Abgleich, Bewertung, Grenzen
```

## Datenaufbereitung

Die Pipeline reichert jeden Eintrag mit offenen Daten an. Alle HTTP-Antworten werden in `data/cache/` zwischengespeichert;
ein erneuter Lauf ist dadurch schnell und liefert dieselben Ergebnisse. Ohne Cache dauert ein Lauf etwa 15–30 Minuten.

```bash
npm run data:enrich   # Bereinigung, Wikidata/GND, Wikipedia, Kataloge (DNB, K10plus), Verlagsorte, Schwarze Listen 1933
npm run data:themes   # automatische Themen für Werke ohne passende Schlagwörter (lobid, B3Kat, Hinweise)
```

| Skript                   | Aufgabe                                                                                                         |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `scripts/enrich.mjs`     | Hauptskript: Autor\*innen mit Wikidata und GND (lobid) abgleichen, Wikipedia-Texte, Ausgabe nach `public/data/` |
| `scripts/clean.mjs`      | Titel und Zusatzinfos der Originalliste bereinigen (Tilden, Umlaute, Gesamtwerke)                               |
| `scripts/catalog.mjs`    | Katalogdaten der Erstausgaben: DNB und K10plus (Schlagwörter, Klassifikation, Gattung)                          |
| `scripts/burned.mjs`     | Abgleich mit den Schwarzen Listen 1933 (Wikipedia: Liste der 1933 verbrannten Bücher)                           |
| `scripts/places.mjs`     | Verlagsorte bereinigen und über Wikidata geokodieren                                                            |
| `scripts/publishers.mjs` | abgekürzte Verlagsnamen ausschreiben                                                                            |
| `scripts/themes.mjs`     | Themen aus weiteren Katalogen und Hinweisen ergänzen (läuft nach `enrich.mjs`)                                  |
| `scripts/lib.mjs`        | Hilfsfunktionen: CSV, HTTP mit Cache, Parallelisierung                                                          |

Mit `DEBUG="Vorname|Nachname" npm run data:enrich` werden die bestbewerteten Kandidaten einer Person ausgegeben.

### Händische Themen-Zuordnung

Im Entwicklungsserver öffnet `http://localhost:5173/#zuordnen` eine Arbeitsansicht (im öffentlichen Build nicht enthalten).
Dort lassen sich Werke einzeln einem Thema zuordnen. So können falsch zugeordnete Titel leicht bearbeitet und die Datenqualität verbessert werden.
Die Zuordnungen speichert der Dev-Server über `POST /api/themen` (siehe `vite.config.js`) nach `public/data/themen_manuell.json`;
sie gehen allen automatischen Zuordnungen vor.

## Aufbau der Website

| Datei                | Inhalt                                                                             |
| -------------------- | ---------------------------------------------------------------------------------- |
| `src/main.jsx`       | Einstieg; `#zuordnen` nur im Dev-Server                                            |
| `src/Story.jsx`      | Seite: Hero, Intro, Scrollytelling, Erkundung, Methodik und Quellen                |
| `src/ShelfStage.jsx` | Bücherregal: Canvas für die Gesamtübersicht, DOM für die Nahansicht, Übergänge     |
| `src/BookFlip.jsx`   | umgedrehtes Buch: Lebensdaten, Wikipedia-Text, Karte                               |
| `src/groupings.js`   | Daten für das Regal vorbereiten, Reihenfolge, Gruppierungen „Geordnet nach“        |
| `src/clusters.js`    | Themen: Schlagwort-Regeln, Farben, Rangfolge händisch → Schlagwörter → automatisch |
| `src/places.js`      | Ortsnamen auf die Stadt kürzen                                                     |
| `src/data.js`        | lädt die JSON-Dateien einmal und teilt sie zwischen den Ansichten                  |
| `src/Zuordnen.jsx`   | Arbeitsansicht für die Themen-Zuordnung                                            |
| `src/index.css`      | Farben, Schriftgrößen und Abstände als CSS-Variablen (hell/dunkel)                 |
| `src/shelf.css`      | Styles der Seite                                                                   |
| `src/zuordnen.css`   | Styles der Arbeitsansicht                                                          |

### Häufige Anpassungen

- **Texte und Schritte des Scrollytellings:** `STEPS` in `src/Story.jsx`; Beispielbücher über ihre ID in `EXAMPLES`.
- **Quellenverweise im Text:** Quelle in `NOTES` (`src/Story.jsx`) eintragen, im Text `<Fn k="…" />` setzen; mehrere Quellen mit `k={["a", "b"]}`.
- **Hero-Cover:** Bild nach `public/img/hero/`, Lage für Desktop und Handy in `HERO_BOOKS`.
- **Themen:** Schlagwort-Regeln und Farben in `src/clusters.js`, Farbwerte (`--th-*`) in `src/index.css`.
- **Gruppierungen „Geordnet nach“:** `GROUPINGS` in `src/groupings.js`.
- **Andere Liste oder anderer Datensatz:** `buecher.csv` ersetzen (gleiche Spalten), Pipeline laufen lassen.

## Werkzeuge

- **Datenaufbereitung:** Node.js-Skripte (ESM), ohne weitere Abhängigkeiten
- **Website:** React 19, d3 7 (Karten, Projektionen), topojson-client und world-atlas (Kartengrundlage), Vite 8 (Build und Dev-Server), reines CSS
- **Codequalität:** oxlint, Prettier
- **Bilder:** Freisteller und Zuschnitte der Cover mit Python/PIL; die Papier-Texturen der Buchcover (`public/img/burned.jpg`, `burned-1.jpg`, `standard.jpg`) sind eigene Arbeit

## Einsatz von KI

Beim Programmieren der Website und der Aufbereitungsskripte, bei Vorschlägen für die automatische Themenzuordnung und
bei der Suche nach Belegen für die Texte wurde Claude (Anthropic) über Claude Code eingesetzt. Fragestellung,
Auswahl der Daten und Beispiele, Gestaltung und Texte wurden selbst entschieden und verfasst; die Ergebnisse wurden
geprüft (siehe Abschnitt „Werkzeuge und KI“ auf der Website).

## Lizenzen

- **Quellcode:** [MIT](LICENSE)
- **Texte, Grafiken und Visualisierungen:** [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.de), Namensnennung: Tim Hönig
- **Daten:**
  - Liste der verbannten Bücher, BerlinOnline GmbH / Berlin.de, [daten.berlin.de](https://daten.berlin.de/datensaetze/simple_search_wwwberlindeverbanntebuechersuche): CC BY
  - Wikidata, GND/lobid, DNB, K10plus, B3Kat: CC0
  - Texte aus der deutschsprachigen Wikipedia: CC BY-SA 4.0
  - Natural Earth: gemeinfrei
- **Bilder:** einzeln nachgewiesen auf der Website unter „Bildnachweise“; Papier-Texturen: eigene Arbeit (CC BY-SA 4.0 wie die übrigen Inhalte)
- **Bibliotheken:**
  - [React](https://react.dev) – MIT
  - [d3](https://d3js.org) – ISC
  - [topojson-client](https://github.com/topojson/topojson-client) – ISC
  - [world-atlas](https://github.com/topojson/world-atlas) (Natural Earth 1:110m) – ISC
  - [Vite](https://vite.dev) mit @vitejs/plugin-react – MIT
  - [oxlint](https://oxc.rs) (nur Entwicklung) – MIT
- **Schriften:**
  - [Jost](https://fonts.google.com/specimen/Jost) von Owen Earl – SIL Open Font License 1.1
  - [Material Symbols](https://fonts.google.com/icons) von Google – Apache 2.0
