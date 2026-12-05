# Methodik der Datenanreicherung

**Projekt:** Bibliothek verbotener Bücher ([verbotene-buecher.honigmitoe.de](https://verbotene-buecher.honigmitoe.de)) · **Stand:** 05.12.2026

Wie der Ausgangsdatensatz mit offenen Daten zu Autor\*innen und Büchern angereichert wurde und wie verlässlich die Ergebnisse sind. Code: `scripts/` (Pipeline), `src/clusters.js` (Themen). Aufbau der Website und Bedienung: siehe [README](README.md).

## 1. Ausgangsdaten

[Liste der verbannten Bücher](https://daten.berlin.de/datensaetze/simple_search_wwwberlindeverbanntebuechersuche) (daten.berlin.de, CC BY), lokal `buecher.csv`: die „Liste des schädlichen und unerwünschten Schrifttums“, Stand 1938. 4.764 Titel, 3.377 verschiedene Namensschreibungen; 536 Titel ohne Autor\*in, 639 ohne Erscheinungsjahr.

Besonderheiten: IDs laufen in Dreierschritten (1, 4, 7 … 14.290); Umlaute in Nachnamen sind transliteriert („Mueller“); Jahre sind teils Zeiträume („1927/31“, verwendet wird das erste); Namen folgen der historischen Liste, mit Pseudonymen und Tippfehlern.

## 2. Datenquellen

| Quelle                                    | Lizenz       | Verwendet für                                            |
| ----------------------------------------- | ------------ | -------------------------------------------------------- |
| Wikidata (SPARQL)                         | CC0          | Personen, Lebensdaten, Orte, Berufe, Werke, Geokodierung |
| GND über lobid-gnd                        | CC0          | zweite Kandidatenquelle, Namensvarianten und Pseudonyme  |
| DNB-Katalog, K10plus, DANTE (SRU, MARC21) | CC0          | Titelnachweis, Seitenzahl, Klassifikation, Schlagwörter  |
| lobid-resources, B3Kat                    | CC0          | weitere Schlagwörter für Werke ohne Thema                |
| Wikipedia (de, für Werke ersatzweise en)  | CC BY-SA 4.0 | Kurzbiografien, Werkbeschreibungen, Schwarze Listen 1933 |
| Wikimedia Commons                         | je Bild      | Porträts mit Urheber und Lizenz                          |

Nicht verwendet: kommerzielle Quellen und KI-generierte Inhaltsbeschreibungen.

## 3. Ablauf

`node scripts/enrich.mjs` erzeugt `data/*.csv` (zur Durchsicht) und `public/data/*.json` (Website), danach ergänzt `node scripts/themes.mjs` Themen. Alle HTTP-Antworten liegen in `data/cache/`; mit Cache ist ein Lauf reproduzierbar und dauert Sekunden, ohne Cache 15–30 Minuten. `DEBUG="Vorname|Nachname"` gibt die bestbewerteten Kandidaten einer Person aus.

### 3.1 Bereinigung (`clean.mjs`)

- **Entfernt** (protokolliert in `data/entfernte_eintraege.csv`): 6 leere Zeilen, 1 exakte Dublette, 1 Dublette über Namensvarianten (Helmut Herzfeld = John Heartfield). Es bleiben **4.756 Einträge**.
- **Tilde aufgelöst:** Die Liste stellt ein Ordnungswort voran und ersetzt es im Titel durch „~“ („Sinne, Die fünf ~“ → „Die fünf Sinne“, 269 Titel).
- **Umlaute zurückgewandelt** („Oesterreich“ → „Österreich“), mit Ausnahmen nach Vokal, nach q/g, in „-uel(l)“, für Abkürzungen und eine Liste von Namen und Fremdwörtern. 308 Titel weichen so vom Original ab (`title_original`).
- **Verbotsumfang** (`ban_scope`): Einzeltitel 4.161, Sämtliche Ausgaben eines Titels 33, Gesamtwerk („Sämtliche Schriften“) 562. Gesamtwerke haben weder Jahr noch Verlag.
- **Verlagsnamen ausgeschrieben** (`publishers.mjs`): „Verl. f. Lit. u. Politik“ → „Verlag für Literatur und Politik“ (643 von 1.611 Schreibweisen); das Original steht in `publisher_raw`.

### 3.2 Personen zuordnen

Abgeglichen werden nur Namen mit Vor- und Nachname, in allen Umlaut-Varianten („Kaestner“ → „Kästner“) und ohne Mittelinitialen.

- **Kandidaten:** Wikidata-Menschen mit exakt gleicher Bezeichnung oder exakt gleichem Alias sowie GND-Personen, deren Vorzugsname oder Variante genau „Nachname, Vorname“ lautet. Die GND findet auch Pseudonyme („Paul Krantz“ → Ernst Erich Noth).
- **Daten:** Geschlecht, Geburt und Tod (Datum, Ort, Koordinaten), Todesursache, Staatsangehörigkeit, Berufe, GND-Nummer, Bild, Wikipedia-Artikel. Die GND dient als Ersatz, wo Wikidata keine Angabe hat.
- **Bewertung:**
  - +3, wenn ein Titel zu Lebzeiten ab 16 Jahren erschien
  - +2 für einen schreibenden Beruf
  - +2, wenn Wikidata und GND sich bestätigen
  - +1 für einen deutschen Wikipedia-Artikel
  - bis +2,5 für Bekanntheit, log₁₀ der Zahl der Sprachversionen
  - −2 ohne Geburtsjahr
  - −1, wenn alle Titel erst nach dem Tod erschienen
  - Verworfen werden Personen, die nach 1922 geboren wurden oder beim letzten Titel jünger als 14 waren.
- **Sicherheit** nach Punktzahl und Vorsprung vor dem zweitbesten Kandidaten:

  | Stufe   | Bedingung                          | Namensschreibungen |
  | ------- | ---------------------------------- | ------------------ |
  | hoch    | ab 3 Punkte und 3 Punkte Vorsprung | 1.909              |
  | mittel  | ab 2 Punkte und 1,5 Vorsprung      | 203                |
  | niedrig | übrige Treffer                     | 545                |
  | keine   | kein Kandidat oder nur Nachname    | 720                |

  Verwendet werden nur die Stufen hoch und mittel (2.112 Namensschreibungen = 63 %). „Niedrig“ betrifft vor allem häufige Namen („Anton Fischer“: 32 Kandidaten) und Namensgleichheit mit historischen Personen.

- **Personen-ID:** Namensvarianten mit derselben Wikidata- oder GND-ID werden zusammengeführt. So werden aus 3.377 Schreibungen 3.358 Personen (`person_id`, `name_variants`).

### 3.3 Sterbeort, Biografie, Porträt

- **Sterbeort** (`death_context`):
  - **Lager/Haft:** Tod 1933–1945 an einem Ort, der in Wikidata als Lager, Ghetto, Gefängnis oder Hinrichtungsstätte geführt wird oder auf einer festen Liste von Lager-, Deportations- und sowjetischen Haftorten steht.
  - **Heimat:** Tod im Geburtsland oder in Deutschland/Österreich.
  - **Exil:** jeder andere Sterbeort.
  - Historische Staaten werden auf heutige abgebildet, z. B. Preußen → Deutschland.
  - Ergebnis: Heimat 1.121, Exil 562, Lager/Haft 51. Die Kategorie beschreibt nur den Sterbeort, nicht die Biografie. „Lager/Haft“ umfasst auch stalinistische Verfolgung.
- **Kurzbiografie:** Die Einleitung des deutschen Wikipedia-Artikels wird an einer Satzgrenze auf rund 900 Zeichen gekürzt.
- **Porträt:** Hauptbild (P18) von Wikimedia Commons mit Urheber und Lizenz. 883 Personen haben eines, meist gemeinfrei, sonst CC BY bzw. CC BY-SA. In Einzelfällen zeigt das Bild ein Grab oder eine Gedenktafel.

### 3.4 Werke und Katalogdaten (`catalog.mjs`)

- **Werkbeschreibungen:** Buchtitel werden mit den Wikidata-Werken der Person abgeglichen; der Titel wird dafür normalisiert, ein Untertitel darf fehlen. 83 Treffer, davon 41 mit Wikipedia-Beschreibung. Die übrigen Titel sind meist Broschüren ohne eigenen Artikel.
- **Erstausgabe:** Für die 4.194 Einzeltitel wird über Titelwörter, Nachname und Jahr ±1 in der DNB und im K10plus gesucht. Treffer werden bewertet:
  - Titel gleich +3, Titel ähnlich +1
  - Jahr gleich +4, Jahr ±1 +2, Jahr weiter entfernt −6
  - Ort +2, Verlag +1
  - Übersetzung −2

  Aus dem K10plus werden alle zeitgenössischen Datensätze zusammengeführt. Die DNB hat ihre Altbestände kaum inhaltlich erschlossen, deshalb werden beide Kataloge kombiniert.

- **Felder:**
  - Seitenzahl
  - Sachgruppe: häufigste Hauptklasse der Basisklassifikation, sonst aus der DDC. BK 17.97 und 18 sowie DDC 810–899 gelten als Belletristik.
  - GND-Schlagwörter
  - Gattung
  - Katalognachweise
- **Abdeckung:**

  | Merkmal                    | Anteil |
  | -------------------------- | ------ |
  | DNB-Treffer                | 83 %   |
  | K10plus-Treffer            | 73 %   |
  | Seitenzahl (Median 128 S.) | 85 %   |
  | Sachgruppe                 | 58 %   |
  | Schlagwörter               | 55 %   |

  Die Sachgruppe ist eine nachträgliche Katalogerschließung und nennt nicht den Grund des Verbots.

### 3.5 Schwarze Listen 1933 (`burned.mjs`)

Abgeglichen wird mit der Wikipedia-[Liste der 1933 verbrannten Bücher](https://de.wikipedia.org/wiki/Liste_der_1933_verbrannten_B%C3%BCcher), der Wiedergabe der Listen von Wolfgang Herrmann.

- **Gelesen** werden 360 Einträge: ganzes Werk, einzelne Titel, Ausnahmen wie Bonsels' „Biene Maja“ und Anthologien.
- **Zugeordnet** werden die Personen über ihre Wikidata-ID oder ihren normalisierten Namen.
- **Ergebnis:** 250 Personen. Auf der Liste von 1938 betrifft das 337 Einträge: 59 Titel direkt, 129 über das Gesamtwerk, 149 über eine Person mit anderen Titeln.
- **Protokoll:** `data/schwarze_listen_1933_abgleich.csv`.

Welche Bücher wo tatsächlich verbrannt wurden, ist nicht titelgenau überliefert. Korrekt ist daher nur „stand auf den Schwarzen Listen“.

### 3.6 Verlagsorte (`places.mjs`)

352 Schreibweisen werden bereinigt: OCR-Reste und Zusätze entfernt, Abkürzungen aufgelöst („Frankfurt a/M.“), historische Namen abgebildet („Pressburg“). Bei Doppelorten wie „Zürich-Paris“ zählt der erste. Danach werden die Orte über Wikidata geokodiert. Bei gleichnamigen Orten gewinnt der bekannteste, europäische Orte werden bevorzugt, häufige Orte sind fest hinterlegt. 4.101 Einträge an 280 Orten haben Koordinaten, 655 Einträge haben keine Ortsangabe.

### 3.7 Themen (`src/clusters.js`, `scripts/themes.mjs`)

Die über 1.100 GND-Schlagwörter werden sechs Themen zugeordnet; was keinem zugeordnet wird, steht unter „Sonstige“.

**Regel:** Jedes Schlagwort zählt für das Thema, dessen Muster es trifft; es gewinnt das Thema mit den meisten Treffern.

- **Halb** zählen allgemeine Begriffe wie „Politik“ oder „Frau“.
- **Gar nicht** zählen Länder, Sprachen und „Geschichte“.
- **Bei Gleichstand** gilt die Reihenfolge Belletristik → NS → Kommunismus → Staat → Familie → Kultur.
- **Russland und die Sowjetunion** gehören zu Kommunismus & Sowjetunion.

**Rangfolge der Quellen:**

1. **Gesamtwerk** (immer „Sonstige“)
2. **händisch:** `public/data/themen_manuell.json`, 730 Werke, in der Arbeitsansicht `#zuordnen` einzeln gesetzt
3. **Schlagwörter**
4. **automatisch:** `public/data/themen_auto.json`, 680 Werke

Die automatische Zuordnung behandelt die 1.708 Werke, die danach noch offen waren, in zwei Stufen:

1. **Kataloge:**
   - **Quellen:** Schlagwörter aus lobid und B3Kat, nur zeitgenössische Treffer. Fehlen sie, entscheiden Basisklassifikation, Sachgruppe und Gattung (z. B. BK 89.21 Faschismus → NS & Faschismus).
   - **Widerspruch:** Widerspricht ein eindeutiges Titelwort, bleibt es ein Vorschlag.
   - **Ergebnis:** 190 Werke sicher.
2. **Hinweise:**
   - **Punkte:**
     - Titelwörter: 2 Punkte
     - Autor\*in mit mindestens zwei Dritteln gleicher Themen: 1 Punkt
     - Verlag mit mindestens 70 % von mindestens 5 Werken: 1 Punkt
     - Partei laut Wikidata, also KPD/SPD/USPD bzw. NSDAP: 1 Punkt
   - **Schwelle:** Sicher ist eine Zuordnung ab 2 Punkten ohne Widerspruch.
   - **Ergebnis:** 490 Werke sicher, 211 nur als Vorschlag, 1.048 weiterhin offen.

In einer Stichprobe von 45 sicheren Zuordnungen waren etwa 40 plausibel.

**Ergebnis:**

| Thema                           | Einträge |
| ------------------------------- | -------- |
| Belletristik                    | 796      |
| Kultur, Philosophie & Religion  | 536      |
| Staat & Krieg                   | 363      |
| Familie, Körper & Psyche        | 485      |
| NS & Faschismus                 | 319      |
| Kommunismus & Sowjetunion       | 635      |
| Sonstige (davon 567 Gesamtwerk) | 1.622    |

Die Themen sind eine redaktionelle Einordnung, keine Normdaten-Klassifikation. Alle Schlagwörter mit Häufigkeit stehen in `data/schlagwoerter.csv`.

## 4. Abdeckung

Basis: 2.112 Namensschreibungen mit Zuordnung hoch oder mittel.

| Merkmal                    | Anteil |
| -------------------------- | ------ |
| Wikidata-Objekt            | 97 %   |
| Geschlecht                 | 98 %   |
| Geburtsjahr                | 99 %   |
| Sterbejahr                 | 94 %   |
| Sterbeort eingeordnet      | 82 %   |
| Todesursache oder Todesart | 11 %   |
| Kurzbiografie              | 74 %   |
| Porträt                    | 42 %   |

## 5. Grenzen

- **Personen** sind automatisch über Namen und Plausibilitätsregeln zugeordnet und nicht einzeln geprüft; auch bei „hoch“ sind Fehler möglich.
- **Rund 37 % der Namen** ließen sich nicht verlässlich zuordnen, vor allem wenig bekannte Verfasser\*innen kleiner Schriften. Angereicherte Merkmale beschreiben daher eher die bekannteren Autor\*innen. Frauen sind in Normdaten historisch schlechter erfasst.
- **Todesursachen** sind zu lückenhaft für Anteilsaussagen.
- **Pseudonyme** werden nur aufgelöst, wenn die GND sie kennt.
- **Wikidata und GND** ändern sich laufend. Ohne Cache kann ein neuer Lauf leicht abweichen.

## 6. Ergebnisdateien

| Datei                           | Inhalt                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------- |
| `data/buecher_angereichert.csv` | je Eintrag: bereinigte und originale Felder, Verbotsumfang, Person, Katalog, Ort, Liste |
| `data/autorinnen.csv`           | je Namensschreibung: Zuordnung, Lebensdaten, Orte, Berufe, Biografie, Porträt           |
| `data/entfernte_eintraege.csv`  | entfernte Einträge mit Grund                                                            |
| `data/themen_auto.csv`          | automatische Themen mit Begründung                                                      |
| `public/data/*.json`            | dieselben Daten für die Website                                                         |

CSV mit Semikolon, mehrwertige Felder mit `|` getrennt.

## 7. Quellennachweis für Weiterverwendungen

> Datengrundlage: Liste der verbannten Bücher, BerlinOnline GmbH / Berlin.de, daten.berlin.de (CC BY).
> Angereichert mit Wikidata, GND (lobid.org), Katalogdaten von DNB, K10plus, lobid-resources und B3Kat (alle CC0)
> sowie Texten der Wikipedia (CC BY-SA 4.0). Personen und Themen sind überwiegend automatisch zugeordnet.
