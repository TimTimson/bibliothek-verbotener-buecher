# Bibliothek verbotener Bücher

**Website:** [verbotene-buecher.honigmitoe.de](https://verbotene-buecher.honigmitoe.de)

Interaktive Datenstory über die mehr als 4.000 Bücher, die während des NS-Regimes in Deutschland verboten wurden.
Grundlage ist die *Liste des schädlichen und unerwünschten Schrifttums* (Stand 1938), die als offener Datensatz
[Liste der verbannten Bücher](https://daten.berlin.de/datensaetze/simple_search_wwwberlindeverbanntebuechersuche)
auf daten.berlin.de vorliegt (lokal: `buecher.csv`).

Beitrag zum Open-Data-Ideenwettbewerb Berlin 2026/27.

## Starten

Voraussetzung: Node.js 20 oder neuer.

```bash
npm install
npm run dev      # Entwicklungsserver, http://localhost:5173
npm run build    # statische Website nach dist/ (auf jedem Webserver lauffähig)
```

Die aufbereiteten Daten liegen fertig in `public/data/`. Für die Website muss die Pipeline nicht laufen.

## Datenaufbereitung

Die Pipeline reichert jeden Eintrag mit offenen Daten an. Alle HTTP-Antworten werden in `data/cache/` zwischengespeichert,
ein erneuter Lauf ist dadurch schnell.

```bash
node scripts/enrich.mjs     # Bereinigung, Wikidata/GND, Wikipedia, Kataloge (DNB, K10plus), Verlagsorte, Schwarze Listen 1933
node scripts/themes.mjs     # automatische Themen für Werke ohne passende Schlagwörter (lobid, B3Kat, Hinweise)
node scripts/basemap.mjs    # Landflächen für die Karten (Natural Earth über world-atlas)
```

| Skript | Aufgabe |
|---|---|
| `scripts/clean.mjs` | Titel und Zusatzinfos der Originalliste bereinigen (Tilden, Umlaute, Gesamtwerke) |
| `scripts/enrich.mjs` | Autor*innen mit Wikidata und GND (lobid) abgleichen, Kurzbiografien aus Wikipedia, Ausgabe nach `public/data/` |
| `scripts/catalog.mjs` | Katalogdaten der Erstausgaben: DNB und K10plus (Schlagwörter, Klassifikation, Gattung) |
| `scripts/burned.mjs` | Abgleich mit den Schwarzen Listen 1933 (Wikipedia: Liste der 1933 verbrannten Bücher) |
| `scripts/places.mjs` | Verlagsorte bereinigen und über Wikidata geokodieren |
| `scripts/publishers.mjs` | abgekürzte Verlagsnamen ausschreiben |
| `scripts/themes.mjs` | Themen aus weiteren Katalogen und Hinweisen ergänzen |
| `scripts/basemap.mjs` | Kartengrundlage erzeugen |

Ausführliche Beschreibung von Quellen, Abgleich, Bewertung und Grenzen: **[METHODIK.md](METHODIK.md)**.

### Händische Themen-Zuordnung

Im Entwicklungsserver (`npm run dev`) öffnet `#zuordnen` eine Arbeitsansicht; im öffentlichen Build ist sie nicht enthalten. Dort lassen sich Werke einzeln einem Thema zuordnen.
Die Zuordnungen werden nach `public/data/themen_manuell.json` gespeichert und gehen den automatischen Zuordnungen vor.

## Aufbau der Website

| Datei | Inhalt |
|---|---|
| `src/Story.jsx` | Seite: Einstieg, Scrollytelling, Erkundung, Methodik und Quellen |
| `src/ShelfStage.jsx` | Bücherregal (Canvas für die Übersicht, DOM für die Nahansicht) |
| `src/BookFlip.jsx` | umgedrehtes Buch mit Lebensdaten, Wikipedia-Text und Karte |
| `src/groupings.js`, `src/clusters.js` | Gruppierungen und Themen |
| `src/Zuordnen.jsx` | Arbeitsansicht für die Themen-Zuordnung |

## Werkzeuge

- **Datenaufbereitung:** Node.js-Skripte (ESM) ohne weitere Abhängigkeiten außer d3 und topojson-client für die Kartengrundlage
- **Website:** React 19, d3 7 (Karten, Projektionen), Vite 8 (Build und Dev-Server), reines CSS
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
