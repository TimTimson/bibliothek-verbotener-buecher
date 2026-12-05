# Methodik der Datenanreicherung

**Projekt:** Verbannte Bücher – Datavis auf Basis von Open Data Berlin
**Stand:** 30.11.2026
**Umsetzung:** `scripts/enrich.mjs` (Hilfsfunktionen in `scripts/lib.mjs`)

Dieses Dokument beschreibt, wie der Ausgangsdatensatz mit zusätzlichen Informationen zu Autor\*innen und Büchern angereichert wurde. Es zeigt auch, wo die Grenzen der Anreicherung liegen und wie verlässlich die Ergebnisse sind.

---

## 1. Ausgangsdaten

**Quelle:** [Liste der verbannten Bücher](https://daten.berlin.de/datensaetze/simple_search_wwwberlindeverbanntebuechersuche), daten.berlin.de. Grundlage ist die „Liste der schädlichen und unerwünschten Schriften“ aus der NS-Zeit (Stand 1938). Lokal liegt der Datensatz als `buecher.csv` vor.

| Kennzahl                                          | Wert  |
| ------------------------------------------------- | ----- |
| Titel                                             | 4.764 |
| Titel ohne Autor\*in                              | 556   |
| Titel ohne Erscheinungsjahr                       | 639   |
| Unterschiedliche Autor\*innen (Vor- und Nachname) | 3.377 |
| … davon mit Vor- **und** Nachnamen                | 3.053 |

**Felder des Datensatzes:** Vor- und Nachname, Titel, Verlag, Verlagsort und Erscheinungsjahr der Erst- und Zweitausgabe, Zusatzinformationen.

**Besonderheiten:**

- **Die IDs laufen in Dreierschritten (1, 4, 7 … 14.290).** Die höchste ID ist daher 14.290, obwohl der Datensatz nur 4.764 Einträge hat. Lücken oder fehlende Datensätze sind das nicht.
- **Umlaute in Nachnamen sind transliteriert,** z. B. „Mueller“, „Vorlaender“, „Lichtenstaedter“. Im übrigen Text stehen echte Umlaute.
- **Erscheinungsjahre sind teils Zeiträume,** z. B. „1927/31“. Verwendet wird dann das erste Jahr.
- **Die Namen geben die Schreibweise der historischen Liste wieder.** Dazu gehören Pseudonyme, abweichende Schreibungen und Tippfehler.

---

## 2. Verwendete offene Datenquellen

| Quelle                                                             | Zugriff                                        | Lizenz                                        | Verwendet für                                                       |
| ------------------------------------------------------------------ | ---------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------- |
| **Wikidata**                                                       | SPARQL-Endpoint `query.wikidata.org`           | CC0                                           | Personenkandidaten, Lebensdaten, Orte, Todesursachen, Berufe, Werke |
| **Gemeinsame Normdatei (GND)** der Deutschen Nationalbibliothek    | [lobid-gnd](https://lobid.org/gnd) (hbz)       | CC0                                           | zweite Kandidatenquelle, v. a. für weniger bekannte Personen        |
| **Wikimedia Commons**                                              | API `commons.wikimedia.org` (`prop=imageinfo`) | je Bild (Public Domain, CC0, CC BY, CC BY-SA) | Porträts mit Urheber und Lizenz                                     |
| **Deutsche Nationalbibliothek – Katalog**                          | SRU `services.dnb.de/sru/dnb`                  | CC0                                           | Titelnachweis, Seitenzahl der Erstausgabe                           |
| **K10plus** (GBV/SWB) und **DANTE**                                | SRU `sru.k10plus.de`, `api.dante.gbv.de`       | CC0                                           | Basisklassifikation/Sachgruppe, GND-Schlagwörter, Gattung           |
| **Liste der 1933 verbrannten Bücher** (de.wikipedia)               | MediaWiki API                                  | CC BY-SA 4.0                                  | Schwarze Listen von W. Herrmann (Bücherverbrennung)                 |
| **Deutsche Wikipedia** (ersatzweise englische Wikipedia für Werke) | MediaWiki Action API (`prop=extracts`)         | CC BY-SA 4.0                                  | Kurzbiografien, Werkbeschreibungen                                  |

Bewusst **nicht** verwendet wurden kommerzielle Quellen und KI-generierte Texte. Inhaltsbeschreibungen für Bücher ohne eigenen Wikipedia-Artikel wurden nicht erzeugt. Für die meist unbekannten Titel wären sie weitgehend erfunden.

---

## 3. Ablauf der Anreicherung

```
buecher.csv
   │
   ├─ 0. Bereinigung               (leere Zeilen, Dubletten, Titel, Verbotsumfang)
   ├─ 1. Autor*innen extrahieren (Vor- + Nachname, Titel, Erscheinungsjahre)
   ├─ 2. Kandidatensuche Wikidata  (exakter Name / Alias, nur Menschen)
   ├─ 3. Kandidatensuche GND       (Vorzugs- und Namensvarianten)
   ├─ 4. Personendaten laden       (Wikidata, ergänzt um GND)
   ├─ 5. Kandidaten zusammenführen, bewerten, besten auswählen
   ├─ 6. Sterbeort einordnen       (Heimat / Exil / Lager)
   ├─ 7. Kurzbiografien            (de.wikipedia)
   ├─ 7b. Porträts mit Lizenz      (Wikimedia Commons)
   ├─ 8. Werke abgleichen + Beschreibungen (Wikidata → Wikipedia)
   ├─ 9. Katalogdaten der Erstausgabe (DNB + K10plus + DANTE)
   ├─ 10. Schwarze Listen 1933 abgleichen (Bücherverbrennung)
   └─ 11. Verlagsorte bereinigen und geokodieren
   │
   ├─ data/buecher_angereichert.csv · data/autorinnen.csv
   └─ public/data/books.json · public/data/authors.json
```

### 3.0 Bereinigung der Ausgangsdaten

Umgesetzt in `scripts/clean.mjs` und am Anfang von `scripts/enrich.mjs`. Die Originalschreibweise bleibt jeweils erhalten.

**Entfernte Einträge** (protokolliert in `data/entfernte_eintraege.csv`):

| Grund                                                            | Anzahl | IDs                                                |
| ---------------------------------------------------------------- | ------ | -------------------------------------------------- |
| leere Zeile (weder Titel noch Name)                              | 6      | 874, 1348, 1351, 3484, 7339, 9430                  |
| exakte Dublette (alle Felder außer ID gleich)                    | 1      | 9799 (= 5215)                                      |
| Dublette über Namensvarianten (gleiche Person, gleicher Eintrag) | 1      | 5977 „Helmut Herzfeld“ (= 13420 „John Heartfield“) |

Danach bleiben **4.756 Einträge**.

**Titel: Tilde auflösen.** Die gedruckte Liste von 1938 ist nach einem Ordnungswort sortiert. Dieses steht vorn, im Titel steht dafür „~“. Die Pipeline setzt das Ordnungswort an die Stelle der Tilde (269 Titel):

| Original                           | bereinigt                                               |
| ---------------------------------- | ------------------------------------------------------- |
| Sinne, Die fünf ~. Ihr Einfluss …  | Die fünf Sinne. Ihr Einfluss …                          |
| Sowjetunion, 15 Jahre ~.           | 15 Jahre Sowjetunion                                    |
| Blutarbeit, Die~ der Schwarzhemden | Die Blutarbeit der Schwarzhemden                        |
| Roda-Roda. --~ und die 40 Schurken | Roda-Roda und die 40 Schurken                           |
| Sämtliche Schriften von und über ~ | Sämtliche Schriften von und über _[Name der Autor\*in]_ |

Fehlende Leerzeichen um die Tilde werden ergänzt. Ein Punkt direkt nach der Tilde am Ende („~.“) gehört zur Listenzeile und wird entfernt.

**Titel: Umlaute zurückwandeln.** Vor allem das Ordnungswort, aber auch Teile des übrigen Titels sind transliteriert („Gefaehrdung“, „Oesterreich“, „Fuehrer“). Umgewandelt wird nach diesen Regeln:

- **„ue“** bleibt nach einem Vokal (Feuer, Bauer, neue), nach q/g (Quelle, guerre) und in „-uel(l)“ (sexuell, Duell).
- **„ae“/„oe“** bleiben nach einem Vokal.
- **Abkürzungen in Großbuchstaben** bleiben unverändert.
- **Eine Ausnahmeliste** schützt Namen und fremdsprachige Wörter (Israel, Michael, Poesie, Goethe, Goebbels, französische und niederländische Wörter).

Geändert werden so 47 verschiedene Wörter (z. B. Göring, Österreich, Märchen, Fünfjahresplan). Insgesamt weichen 308 Titel von der Originalschreibweise ab, sie steht in `title_original`. Die Namen der Autor\*innen werden nicht umgewandelt: Für den Abgleich werden Umlaut-Varianten erzeugt (3.1), und für zugeordnete Personen liefert Wikidata die korrekte Schreibweise (`name_label`).

**Verbotsumfang** (`ban_scope`), abgeleitet aus Titel und Zusatzinfos:

| Wert                 | Bedeutung                                                                                                                  | Anzahl |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------ |
| `Einzeltitel`        | dieser Titel                                                                                                               | 4.161  |
| `Sämtliche Ausgaben` | alle Ausgaben dieses Titels („Sämtl. Ausgaben“), ggf. eingeschränkt (`ban_note`, z. B. „aus Freidenker- u. SPD.-Verlagen“) | 33     |
| `Gesamtwerk`         | alle Schriften einer Person („Sämtliche Schriften“) – **kein einzelnes Buch**                                              | 562    |

Gesamtwerk-Verbote zählen im Dashboard nicht als Titel: Sie fehlen in Erscheinungsjahren, Verlagen, Verlagsorten und „Titel nach Geschlecht“.

**Weitere Zusatzinfos:**

- **Tarnschriften** (`camouflage`): 2 Einträge, Exilschriften unter harmlosem Titel.
- **Mitwirkende** (`contributor`): Mitautoren und Herausgeberin, z. B. „Walter Tezlaff (Mitautor\*in)“. Sie werden bisher nicht angereichert.
- **Reihen** (`series`).

**Personen-ID** (`person_id`): Namensvarianten und Pseudonyme, die auf dieselbe Person zeigen (gleiche Wikidata- bzw. GND-ID, Zuordnung hoch/mittel), erhalten dieselbe ID. Aus 3.377 Namensschreibungen werden so **3.358 Personen**, z. B. Konrad Heiden = „Klaus Bredow“, Herwarth Walden = „Walter Sturm“, „Konstantin Fin“ = „Konstantin Finn“. Alle Varianten einer Person stehen in `name_variants`. Personenbezogene Zahlen im Dashboard zählen jede Person einmal.

> **Hinweis zu den Zahlen in diesem Dokument:** Die Abschnitte 3.5–3.9 und 4 zählen _Namensschreibungen_ (3.377). Das Dashboard zählt _Personen_ (3.358). Die Werte weichen daher leicht ab, z. B. 2.112 zugeordnete Namensschreibungen gegenüber 2.093 Personen.

### 3.1 Autor\*innen extrahieren

Jede Kombination aus Vorname und Nachname bildet eine Autor\*in, der Schlüssel ist `Vorname|Nachname`. Zu jeder Autor\*in werden ihre Titel und Erscheinungsjahre gesammelt.

Abgeglichen werden nur Autor\*innen mit Vor- **und** Nachnamen. Ein Nachname allein (z. B. „Wahrmund“) ist zu mehrdeutig. Pseudonyme dieser Art werden nicht aufgelöst.

**Umlaut-Varianten:** Für jeden Namen werden alle Schreibweisen mit zurückgewandelten Umlauten erzeugt („Mueller“ → „Müller“; „Kaestner“ → „Kästner“). Es werden alle Kombinationen gesucht, da eine Rückwandlung nicht immer korrekt ist (z. B. „Bauer“).

### 3.2 Kandidatensuche in Wikidata

Gesucht wird nach Wikidata-Objekten, die Menschen sind (`P31 = Q5`) und deren Bezeichnung oder Alias **exakt** einer Namensvariante entspricht, auf Deutsch, Englisch oder sprachneutral. Die Abfragen laufen gebündelt mit 80 Namen je SPARQL-Anfrage.

Die exakte Suche verhindert, dass ähnlich klingende Namen gefunden werden. Abweichende Schreibungen in Wikidata werden dadurch nicht gefunden, etwa „Victoria Wolff“ statt „Victoria Wolf“. Diese Lücke schließt die GND.

### 3.3 Kandidatensuche in der GND

Je Autor\*in wird über lobid-gnd nach individualisierten Personen (`DifferentiatedPerson`) gesucht. Treffer sind Personen, deren Vorzugsname oder eine Namensvariante „Nachname, Vorname“ lautet.

Die GND verzeichnet zahlreiche Namensvarianten, Pseudonyme und Geburtsnamen. So wird z. B. „Paul Krantz“ als Ernst Erich Noth gefunden und „Peter Mendelssohn“ als Peter de Mendelssohn.

Ein Treffer zählt nur, wenn die Variante **genau** aus Nachname und Vorname besteht. Varianten wie „Mann, Thomas, Frau“ (= Katia Mann) werden so nicht als „Thomas Mann“ gewertet.

### 3.4 Personendaten laden

Für alle Kandidaten (9.151 Wikidata-Objekte) werden diese Eigenschaften geladen:

| Feld                                          | Wikidata          | GND (Ersatz, falls Wikidata leer)                 |
| --------------------------------------------- | ----------------- | ------------------------------------------------- |
| Geschlecht                                    | P21               | `gender`                                          |
| Geburtsdatum (mit Genauigkeit Tag/Monat/Jahr) | P569              | `dateOfBirth`                                     |
| Sterbedatum                                   | P570              | `dateOfDeath`                                     |
| Geburtsort, Sterbeort (+ Koordinaten P625)    | P19, P20          | `placeOfBirth`, `placeOfDeath` (ohne Koordinaten) |
| Todesursache                                  | P509              | –                                                 |
| Todesart (z. B. Suizid, Tötungsdelikt)        | P1196             | –                                                 |
| Staatsangehörigkeit                           | P27               | –                                                 |
| Berufe                                        | P106              | `professionOrOccupation`                          |
| GND-Nummer                                    | P227              | `gndIdentifier`                                   |
| Bild                                          | P18               | –                                                 |
| Artikel in der deutschen Wikipedia            | Sitelink `dewiki` | –                                                 |

Zu Orten werden außerdem der **heutige Staat** (P17) und der **Ortstyp** (P31) geladen. Beides wird für die Sterbeort-Einordnung gebraucht (Abschnitt 3.6).

### 3.5 Zusammenführen und Bewerten der Kandidaten

Kandidaten aus Wikidata und GND werden zu einer Person zusammengeführt, wenn der GND-Eintrag auf das Wikidata-Objekt verweist (`sameAs`) oder das Wikidata-Objekt die GND-Nummer trägt (P227). Danach erhält jeder Kandidat Punkte:

| Kriterium                                                                                                                       | Punkte             |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Mindestens ein Titel erschien zu Lebzeiten, als die Person mindestens 16 Jahre alt war                                          | **+3**             |
| Schreibender oder publizierender Beruf (Schriftsteller\*in, Journalist\*in, Politiker\*in, Ärzt\*in, Wissenschaftler\*in u. a.) | **+2**             |
| Wikidata und GND bestätigen sich gegenseitig                                                                                    | **+2**             |
| Artikel in der deutschen Wikipedia vorhanden                                                                                    | **+1**             |
| Bekanntheit: log₁₀(1 + Anzahl Wikipedia-Sprachversionen)                                                                        | **0 bis ca. +2,5** |
| Kein Geburtsjahr bekannt                                                                                                        | **−2**             |
| Alle Titel erschienen erst nach dem Tod                                                                                         | **−1**             |

**Ausschlüsse:** Personen, die nach 1922 geboren wurden oder beim spätesten Erscheinungsjahr jünger als 14 waren, werden verworfen. Für Titel ohne Erscheinungsjahr (z. B. „Sämtliche Schriften“) gilt 1933 als Bezugsjahr.

**Auswahl und Zuordnungssicherheit:** Gewählt wird der Kandidat mit der höchsten Punktzahl. Die Sicherheit hängt von seinem Vorsprung vor dem zweitbesten Kandidaten ab:

| Stufe            | Bedingung                                                   | Anzahl |
| ---------------- | ----------------------------------------------------------- | ------ |
| **hoch**         | mindestens 3 Punkte **und** mindestens 3 Punkte Vorsprung   | 1.909  |
| **mittel**       | mindestens 2 Punkte **und** mindestens 1,5 Punkte Vorsprung | 203    |
| **niedrig**      | alle übrigen Treffer                                        | 545    |
| – (kein Treffer) | kein passender Kandidat oder nur Nachname bekannt           | 720    |

Gibt es nur einen Kandidaten, zählt der Vorsprung als unbegrenzt. Die Stufe richtet sich dann allein nach der Punktzahl.

**Typische Fälle für „niedrig“:**

- **Häufige Namen ohne klaren Favoriten:** „Anton Fischer“ hat 32 Kandidaten.
- **Einzeltreffer ohne Lebensdaten:** Ein GND-Eintrag enthält nur den Namen.
- **Verwandte gleichen Namens:** „Ignaz Zadek“ senior und junior.
- **Namensgleichheit mit historischen Personen:** „Georg Forster“, 1754–1794.

**Empfehlung:** Für Auswertungen werden nur Zuordnungen der Stufen **hoch** und **mittel** verwendet (zusammen 2.112 Autor\*innen, 63 %). Das Dashboard ist entsprechend voreingestellt.

### 3.6 Einordnung des Sterbeorts

Das Feld `death_context` ordnet den Sterbeort einer von drei Kategorien zu. Die Regeln werden in dieser Reihenfolge geprüft:

1. **Lager/Haft:** Die Person starb 1933–1945, und der Sterbeort ist einer der folgenden:
   - laut Wikidata-Ortstyp ein Konzentrations-, Vernichtungs-, Internierungs- oder Arbeitslager, ein Ghetto, Gefängnis, Zuchthaus oder eine Hinrichtungsstätte bzw. Tötungsanstalt,
   - ein bekannter Lager- oder Deportationsort laut einer festen Namensliste (z. B. Auschwitz/Oświęcim, Theresienstadt, Maly Trostinez, Sobibór, Kaunas, Riga, Łódź, Plötzensee),
   - ein sowjetischer Haft- oder Hinrichtungsort (z. B. Kommunarka, Butowo, Butyrka, Speziallager).
2. **Heimat:** Die Person starb im eigenen Geburtsland (heutiger Staat) oder in Deutschland bzw. Österreich.
3. **Exil/Ausland:** Die Person starb außerhalb des Geburtslands und außerhalb Deutschlands und Österreichs.

Kann keine Regel greifen, weil Sterbe- oder Geburtsland fehlt, bleibt das Feld leer.

**Historische Staaten** werden auf heutige abgebildet: Deutsches Reich, Preußen, DDR, Besatzungszonen → Deutschland; Österreich-Ungarn → Österreich; Sowjetunion, Russisches Kaiserreich → Russland; Tschechoslowakei → Tschechien; Jugoslawien → Serbien. Sonst würde z. B. jemand, der in Breslau (heute Polen) geboren wurde und in Berlin starb, als „Exil“ gezählt.

**Ergebnis** (Zuordnungen hoch/mittel): 1.734 von 1.764 Autor\*innen mit bekanntem Sterbeort sind eingeordnet:

| Kategorie    | Anzahl |
| ------------ | ------ |
| Heimat       | 1.121  |
| Exil/Ausland | 562    |
| Lager/Haft   | 51     |

**Wichtig:**

- **Die Kategorie „Lager/Haft“ umfasst nationalsozialistische wie stalinistische Verfolgung.** Ein Beispiel für Letztere sind die sieben Toten im Hinrichtungsort Kommunarka bei Moskau.
- **Die Einordnung beschreibt nur den Sterbeort, nicht die Biografie.** Wer emigrierte und später zurückkehrte, gilt als „Heimat“. Wer in Deutschland deportiert und andernorts ermordet wurde, ist nur erfasst, wenn Wikidata den Sterbeort kennt.

### 3.7 Kurzbiografien

Für zugeordnete Personen mit Artikel in der deutschen Wikipedia wird der Einleitungsabschnitt als Klartext geladen. Er wird auf etwa 900 Zeichen an einer Satzgrenze gekürzt. Weiterleitungen werden aufgelöst.

### 3.8 Porträts

**Herkunft:** Das Bild einer Person ist das Hauptbild ihres Wikidata-Objekts (P18). Es liegt als Datei auf Wikimedia Commons. Über die Commons-API werden für jedes Bild geladen:

- ein Vorschaubild mit 250 px Breite (`image_thumb`),
- die Dateiseite (`image_page`),
- der Urheber (`image_artist`),
- die Lizenz mit Link (`image_license`, `image_license_url`).

Ist kein Urheber angegeben oder steht dort nur „Unknown author“ o. ä., wird „unbekannt“ eingetragen. Geladen werden nur Porträts von Zuordnungen der Stufen hoch und mittel.

**Ergebnis:** 883 von 2.112 Autor\*innen haben ein Porträt (42 %). Alle Bilder auf Commons sind frei lizenziert.

| Lizenz                      | Anzahl |
| --------------------------- | ------ |
| Public Domain               | 656    |
| CC BY-SA (3.0, 3.0 de, 4.0) | 167    |
| CC0                         | 22     |
| CC BY (3.0, 4.0)            | 19     |
| sonstige freie Lizenzen     | 19     |

**Bildnachweis:** Bei CC-BY- und CC-BY-SA-Bildern müssen Urheber und Lizenz genannt werden. Das Dashboard zeigt den Nachweis deshalb direkt unter jedem Porträt.

**Einschränkung:** Das Hauptbild ist in Einzelfällen kein Porträt, sondern z. B. ein Grab oder eine Gedenktafel. Vor einer Veröffentlichung als Galerie sollte man stichprobenartig prüfen.

### 3.9 Werke und Buchbeschreibungen

1. **Werke laden:** Für alle zugeordneten Autor\*innen werden die Werke geladen, die in Wikidata mit ihnen als Autor\*in (P50) verknüpft sind.
2. **Titel abgleichen:** Ein Buch aus dem Datensatz gilt als identisch mit einem Werk, wenn die normalisierten Titel übereinstimmen. Normalisiert heißt: Kleinschreibung, ohne Akzente und Satzzeichen, ohne führenden Artikel. Bei Titeln ab 8 Zeichen genügt es, wenn ein Titel mit dem anderen beginnt (Untertitel).
3. **Beschreibung übernehmen:** Hat das Werk einen Wikipedia-Artikel, wird dessen Einleitung als Beschreibung übernommen. Bevorzugt wird die deutsche Fassung, sonst die englische. Die Quelle steht in `description_source`.

**Ergebnis:** 83 Bücher sind einem Wikidata-Werk zugeordnet, **41 haben eine Beschreibung.** Die übrigen rund 4.700 Titel sind überwiegend Broschüren, Pamphlete und Sachschriften ohne eigenen Wikipedia-Artikel. Für sie gibt es keine offene, belastbare Inhaltsbeschreibung.

### 3.10 Katalogdaten der Erstausgabe

Umgesetzt in `scripts/catalog.mjs`. Abgeglichen werden nur Einzeltitel, nicht die Gesamtwerk-Verbote (4.194 Titel).

**Quellen:**

| Quelle                               | Schnittstelle                                   | liefert                                                                     |
| ------------------------------------ | ----------------------------------------------- | --------------------------------------------------------------------------- |
| **Deutsche Nationalbibliothek**      | SRU `services.dnb.de/sru/dnb`, MARC21-xml (CC0) | Titelnachweis (IDN), Umfang/Seitenzahl, Digitalisat-Link; selten Sachgruppe |
| **K10plus** (Verbundkatalog GBV/SWB) | SRU `sru.k10plus.de`, MARC21-xml (CC0)          | Basisklassifikation (BK), RVK, DDC, GND-Schlagwörter, Gattung               |
| **DANTE** (Vokabulardienst des GBV)  | `api.dante.gbv.de`                              | Klartexte der BK-Notationen                                                 |

Die DNB hat ihre historischen Bestände (vor ca. 1945) kaum inhaltlich erschlossen. Sachgruppe und Schlagwörter fehlen dort fast immer (Stichprobe: 1 von 35 Treffern). Universitätsbibliotheken im K10plus haben dieselben Titel dagegen häufig klassifiziert. Deshalb werden beide Kataloge kombiniert.

**Suche:**

- **DNB:** die bis zu fünf längsten Titelwörter (ohne Füllwörter, mit echten Umlauten) und der Nachname in allen Schreibvarianten, eingeschränkt auf das Erscheinungsjahr ±1. Ohne Treffer wird zuerst die Jahresbeschränkung gelockert, dann der Name.
- **K10plus:** Titelwörter und Nachname.

**Auswahl der Erstausgabe:** Ein Katalogtitel muss zum Buchtitel passen: gleich, Präfix (Untertitel) oder alle Titelwörter enthalten. Dann wird bewertet:

| Kriterium                        | Punkte |
| -------------------------------- | ------ |
| Titel identisch                  | +3     |
| Titel ähnlich                    | +1     |
| Erscheinungsjahr gleich          | +4     |
| Erscheinungsjahr ±1              | +2     |
| Erscheinungsjahr weiter entfernt | −6     |
| Verlagsort passt                 | +2     |
| Verlag passt                     | +1     |
| Übersetzung (MARC 041 $h)        | −2     |

DNB-Treffer erhalten eine Sicherheit (`dnb_match`): ab 7 Punkten „hoch“, ab 4 „mittel“, sonst „niedrig“.

Bei K10plus werden **alle** zeitgenössischen Datensätze eines Titels zusammengeführt, also Jahr ±1 oder ohne Jahr bei passendem Ort/Verlag. Ein Buch ist dort oft von mehreren Bibliotheken unterschiedlich erschlossen. Spätere Nachdrucke und Sekundärliteratur gleichen Titels fallen über das Jahr heraus.

**Felder:**

| Feld                                | Herkunft                                                                                                                                                                                                                                                                      |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pages`, `extent`                   | Umfang aus MARC 300 (DNB, ersatzweise K10plus); `pages` = größte Zahl vor „S.“ (z. B. „VII, 238 S.“ → 238). Mehrbändige Werke ohne Seitenzahl.                                                                                                                                |
| `sachgruppe`                        | **Hauptklasse der Basisklassifikation**, die bei den K10plus-Datensätzen am häufigsten vorkommt (z. B. „Geschichte“, „Politikwissenschaft“). Ohne BK: DNB-Sachgruppe aus der DDC-Notation (z. B. 943 → „Geschichte Deutschlands“). Die Herkunft steht in `sachgruppe_quelle`. |
| `bk`                                | alle BK-Notationen mit Klartext, z. B. „89.21 Faschismus“                                                                                                                                                                                                                     |
| `schlagwoerter`                     | GND-Schlagwörter (MARC 650 mit $2 gnd und Schlagwortketten 689) aus DNB und K10plus                                                                                                                                                                                           |
| `gattung`                           | GND-Formschlagwörter (MARC 655), z. B. „Fiktionale Darstellung“                                                                                                                                                                                                               |
| `dnb_idn`, `k10_ppn`, `dnb_digital` | Katalognachweise und Digitalisat-Link der DNB (Zugang ggf. eingeschränkt)                                                                                                                                                                                                     |

**Belletristik:** BK 17.97 („Texte eines einzelnen Autors“, formal unter „Sprach- und Literaturwissenschaft“) und die Hauptklasse 18 („Einzelne Sprachen und Literaturen“) werden als **„Belletristik, Literatur“** zusammengefasst, ebenso DNB-Sachgruppe „B“ und DDC 810–899. Sonst stünden Romane unter „Sprach- und Literaturwissenschaft“.

**Auswahl bei der DNB:** Gedruckte Ausgaben werden gegenüber späteren Digitalisaten („Online-Ressource“) bevorzugt. Die Seitenzahl wird nur aus DNB-Treffern der Sicherheit hoch/mittel übernommen, sonst aus K10plus.

**Ergebnis** (4.194 Einzeltitel):

| Merkmal                               | Anzahl              | Anteil |
| ------------------------------------- | ------------------- | ------ |
| DNB-Treffer (hoch / mittel / niedrig) | 1.220 / 2.044 / 207 | 83 %   |
| K10plus-Treffer                       | 3.068               | 73 %   |
| Seitenzahl                            | 3.548               | 85 %   |
| Sachgruppe                            | 2.428               | 58 %   |
| GND-Schlagwörter                      | 2.288               | 55 %   |

Häufigste Sachgruppen: Geschichte (758), Belletristik/Literatur (637), Theologie/Religion (159), Medizin (128), Politikwissenschaft (118). Der Median liegt bei 128 Seiten. Einzelne Titel mit über 2.000 Seiten sind Kolportageromane, die in Lieferungen erschienen (z. B. „Christine von Schweden“, 2.520 S.).

**Hinweis:** Die Sachgruppe ist eine nachträgliche bibliothekarische Erschließung, oft Jahrzehnte nach Erscheinen. Sie beschreibt das Buch aus heutiger Katalogsicht, nicht die Begründung des Verbots.

### 3.11 Abgleich mit den Schwarzen Listen 1933 (Bücherverbrennung)

Umgesetzt in `scripts/burned.mjs`.

**Quelle:** [Liste der 1933 verbrannten Bücher](https://de.wikipedia.org/wiki/Liste_der_1933_verbrannten_B%C3%BCcher) (de.wikipedia, CC BY-SA 4.0). Sie gibt die „Schwarzen Listen“ des Bibliothekars Wolfgang Herrmann wieder, gegliedert in „Schöne Literatur“, „Geschichte“, „Kunst“, „Politik und Staatswissenschaften“, „Literaturgeschichte“ sowie „Religion, Philosophie, Pädagogik“. Diese Listen waren die Grundlage für die Auswahl der Bücher bei den Verbrennungen ab dem 10. Mai 1933.

> **Einschränkung:** Welche Bücher in welcher Stadt tatsächlich verbrannt wurden, ist nicht titelgenau überliefert. Korrekt ist daher „stand auf den Schwarzen Listen zur Bücherverbrennung“, nicht „wurde nachweislich verbrannt“.

**Einlesen der Liste** (360 Einträge):

| Eintrag in der Liste                              | Bedeutung                                                 |
| ------------------------------------------------- | --------------------------------------------------------- |
| Person ohne Titel                                 | gesamtes Werk                                             |
| Person mit „– alles“ bzw. „– Sämtliche Schriften“ | gesamtes Werk; „(z. B.)“-Titel sind nur Beispiele         |
| „(außer:) …“                                      | Ausnahmen vom gesamten Werk (z. B. Bonsels: „Biene Maja“) |
| Person mit einzelnen Titeln bzw. „nur“            | nur diese Titel                                           |
| Einträge ohne Person (Anthologien)                | als Titel abgeglichen                                     |

**Abgleich der Personen:** Für Namen mit Mittelinitialen („Alexandra M. Kollontay“) werden auch Varianten ohne Initialen gesucht. Das gilt ebenso für den allgemeinen Personenabgleich (3.1). Die verlinkten Wikipedia-Artikel werden in Wikidata-IDs aufgelöst und mit den Personen des Datensatzes verglichen (Zuordnung hoch/mittel). Für Personen ohne Link oder ohne Wikidata-Treffer wird der normalisierte Name („Döblin“ = „Doeblin“) verglichen.

**Status je Eintrag** (`burn_list`), bei mehreren Listeneinträgen gilt der genaueste:

| Wert          | Bedeutung                                          |
| ------------- | -------------------------------------------------- |
| `Titel`       | genau dieser Titel steht auf der Liste             |
| `Gesamtwerk`  | das gesamte Werk der Person steht auf der Liste    |
| `Person`      | die Person steht mit anderen Titeln auf der Liste  |
| `ausgenommen` | ausdrücklich ausgenommen (Ausnahme vom Gesamtwerk) |

Dazu kommt `burn_category`, die Teilliste, in der der Eintrag steht.

**Ergebnis:**

- **Listeneinträge:** 291 der 360 Einträge ließen sich Personen des Datensatzes zuordnen, das sind **250 Personen**.
- **Einträge der Verbotsliste:**

  | Status                             | Anzahl |
  | ---------------------------------- | ------ |
  | Titel genannt                      | 59     |
  | Gesamtwerk der Person gelistet     | 129    |
  | Person mit anderen Titeln gelistet | 149    |

  Zusammen sind das 337 Einträge, rund 7 % der Verbotsliste.

- **Nicht im Datensatz:** Einige bekannte Autor\*innen der Schwarzen Listen kommen im Datensatz von daten.berlin.de gar nicht vor, z. B. Irmgard Keun, Nelly Sachs, Ivan Olbracht und Waldemar Bonsels. Für Personen gibt es `burn_list` (Gesamtwerk/Titel) und `burn_categories`. Der Abgleich ist je Listeneintrag protokolliert in `data/schwarze_listen_1933_abgleich.csv`. Die Spalte `im_datensatz` zeigt, welche verbrannten Autor\*innen auf der Verbotsliste von 1938 **nicht** vorkommen.

### 3.12 Verlagsorte

Umgesetzt in `scripts/places.mjs`. Grundlage ist der Verlagsort der Erstausgabe. Er kommt in 352 verschiedenen Schreibweisen vor.

**Bereinigung:**

| Fall                          | Beispiel                                     | Behandlung                                           |
| ----------------------------- | -------------------------------------------- | ---------------------------------------------------- |
| Satzzeichen-Reste aus der OCR | „— Berlin“, „) Berlin“                       | entfernt                                             |
| Zusätze                       | „Wienacht <Schweiz>“, „Sensburg, Ostpr.“     | Zusatz entfernt                                      |
| Abkürzungen                   | „Frankfurt a/M.“, „Halle a/S.“               | per Aliasliste aufgelöst                             |
| Historische Namen             | „Pressburg“, „Strassburg“, „Mährisch-Ostrau“ | auf heutige Orte abgebildet                          |
| Mehrere Orte                  | „Zürich-Paris“, „Leipzig-Wien“               | **erster** Ort; Ausnahmen wie „Gross-…“ oder „Bad …“ |
| Unbrauchbare Fragmente        | „o. O.“, „M.“, „T.“, Namensreste             | verworfen                                            |

**Geokodierung über Wikidata:**

1. **Orte über den Namen:** deutsche, englische oder mehrsprachige Bezeichnung mit Koordinaten (P625), ohne Personen und Begriffsklärungen. Bei mehreren gleichnamigen Orten gewinnt der bekannteste (Zahl der Wikipedia-Sprachversionen), europäische Orte 5-fach gewichtet. So landet „Elberfeld“ nicht in den USA, „Chicago“ aber schon.
2. **Häufige und mehrdeutige Orte über feste Wikidata-IDs.** Jede feste ID wird gegen ihre Bezeichnung geprüft und nur bei Übereinstimmung verwendet.

**Ergebnis:** 4.101 Einträge an 280 Orten haben Koordinaten. Das sind 99,8 % der Einträge mit brauchbarer Ortsangabe; 655 Einträge haben gar keine Ortsangabe. Felder: `place_name`, `place_qid`, `place_lat`, `place_lon`, `place_country`.

Die Kartenansicht wurde inzwischen durch das Themen-Raster ersetzt (3.13). Die Ortsfelder bleiben in den Daten und erscheinen auf der Karteikarte.

### 3.13 Schlagwort-Cluster (Themen-Raster)

Umgesetzt in `src/clusters.js` (im Browser berechnet, nicht in der Pipeline). Die GND-Schlagwörter aus DNB/K10plus (3.10) kommen in über 1.100 Varianten vor. Für die Einfärbung werden sie zu sechs inhaltlichen Clustern zusammengefasst. (Religion war zunächst ein eigenes Cluster und ist mit Kultur & Philosophie zusammengelegt.) Alles andere steht unter „Sonstige“. Die Zahlen enthalten die händischen Zuordnungen (695 Werke) und die automatischen Zuordnungen (884 Werke, siehe unten):

| Thema                          | Beispiele für Schlagwörter                                                                                                                                                                    | Einträge |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Belletristik                   | Prosa, Lyrik, Drama, Kurzepik, Kriegsliteratur                                                                                                                                                | 786      |
| Kultur, Philosophie & Religion | Kunst, Fotografie, Theater, Philosophie, Ethik, Astrologie, Wahrsagen, Theologie, Kirche, Judentum, Freimaurer                                                                                | 556      |
| Staat & Krieg                  | Politik, Partei, Staatslehre, Verwaltung, Weimarer Republik, Diplomatie, Erster Weltkrieg, Militär, Pazifismus, Spanischer Bürgerkrieg                                                        | 395      |
| Familie, Körper & Psyche       | Sexualwissenschaft, Medizin, Psychologie, Frau, Ehe, Vererbung                                                                                                                                | 476      |
| NS & Faschismus                | Nationalsozialismus, Drittes Reich, Hitler, NSDAP, Faschismus, Dollfuß, Antisemitismus, Rassismus                                                                                             | 297      |
| Kommunismus & Sowjetunion      | Russland, Sowjetunion, Marxismus, Lenin, Sozialdemokratie, Arbeiter, Novemberrevolution                                                                                                       | 625      |
| Sonstige                       | Gesamtwerk-Verbote („Sämtliche Schriften“, 567), keine Schlagwörter, nur sonstige Schlagwörter (Recht, Schule, Volkswirtschaft, Reise; Länder/Orte) oder händisch „Sonstige“ (zusammen 1.054) | 1.621    |

Das frühere Cluster „Staat, Recht & Gesellschaft“ wurde auf Wunsch aufgelöst. Seine Staats- und Politik-Schlagwörter gehören jetzt zu „Staat & Krieg“, das Krieg & Frieden ersetzt. Recht, Gesellschaft, Bildung und Wirtschaft zählen wie der Völkerkunde-Teil von „Kultur“ zu „Sonstige“ und werden händisch zugeordnet.

**Gesamtwerk:** Alle Einträge mit `ban_scope` = Gesamtwerk (562, Titel „Sämtliche Schriften …“, auch „von und über …“) sowie fünf Einzeltitel, die ebenfalls das ganze Werk meinen („Samtliche Schriften“, „Gesammelte Werke/Schriften“, „Sämtliche Veröffentlichungen“). „Sämtliche Ausgaben“ eines einzelnen Titels zählt nicht dazu, ebenso wenig „Sämtliche Gewerkschaftsschriften“ und „Alaska Jim … Sämtl. Bände“ (thematisch bzw. eine Reihe). Diese Einträge zählen zu „Sonstige“ (zunächst eigene Kategorie „Gesamtwerk“, auf Wunsch mit „unbekannt“ zusammengelegt). Die Regel hat Vorrang vor Schlagwörtern und händischer Zuordnung, die Einträge tauchen in der Zuordnen-Ansicht nicht auf. Im Raster-Tooltip steht als Herkunft „Gesamtwerk“.

**Regel:** Jedes Schlagwort eines Buchs zählt für das Cluster, dessen Muster es trifft. Das Cluster mit den meisten Treffern gewinnt. Russland und Sowjetunion gehören bewusst zum Cluster Kommunismus & Sowjetunion, weil die Titel fast immer die Sowjetunion als politisches System behandeln. NS-Themen und kommunistische Themen sind getrennt. Allgemeine Begriffe („Politik“, „Partei“, „Staat“, „Ideologie“, „Frau“, „Jugend“, „Asien“) zählen halb, weil sie oft nur Kontext sind. Europäische Länder- und Ortsnamen sowie Sprach- und Rahmenangaben („Literatur“, „Deutsch“, „Deutschland“, „Österreich“, „Geschichte“) zählen gar nicht. Bei Gleichstand gilt die Reihenfolge Belletristik → NS & Faschismus → Kommunismus & Sowjetunion → Staat & Krieg → Familie, Körper & Psyche → Kultur, Philosophie & Religion. Beispiel: „Novemberrevolution, Prosa, Literatur, Deutsch“ → Belletristik.

**Händische Zuordnung:** Werke ohne Thema aus den Schlagwörtern (keine Schlagwörter oder nur Länder/Orte) lassen sich in der Ansicht `#zuordnen` einzeln einem Thema zuordnen. Die Zuordnungen stehen in `public/data/themen_manuell.json` (Buch-ID → Thema; `rest` = unbekannt). Sie haben Vorrang vor der automatischen Zuordnung und werden im Raster als „händisch“ gekennzeichnet. Vorschläge in der Ansicht (häufigstes Thema der anderen Werke derselben Autor\*in, Sachgruppe, Katalogkennzeichen Belletristik) sind nur Hilfen. Übernommen wird nur, was ausdrücklich gewählt wird.

**Automatische Zuordnung** (`scripts/themes.mjs`, Ergebnis in `public/data/themen_auto.json`, zur Durchsicht `data/themen_auto.csv`): Für die 1.708 Werke, die nach Schlagwörtern, Gesamtwerk und händischer Zuordnung noch offen waren, in zwei Stufen:

1. **Weitere Kataloge und vorhandene Klassifikation** (gilt als sicher):
   - Titel und Autor\*in werden in zwei weiteren Verbundkatalogen gesucht: lobid/hbz und B3Kat (Bayern). Treffer werden wie bei K10plus nur übernommen, wenn sie zeitgenössisch sind (3.10).
   - Gefundene GND-Schlagwörter laufen durch dieselben Cluster-Regeln wie oben. Treffer mit Schlagwörtern: B3Kat 151, lobid 60.
   - Ohne neue Schlagwörter entscheiden die schon vorliegende Basisklassifikation (z. B. 89.21 Faschismus → NS & Faschismus, 89.14/89.15 → Kommunismus & Sowjetunion, 11 → Kultur, Philosophie & Religion, 44/77 → Familie, Körper & Psyche, 17.97/18 → Belletristik), die Sachgruppe und die Gattung.
   - Widerspricht ein eindeutiges Titelwort dieser Klassifikation, gilt die Zuordnung nur als Vorschlag.
2. **Hinweise** (sicher nur ohne Widerspruch und mit mindestens 2 Punkten):
   - **Titelwörter** (2 Punkte), z. B. „Sowjet“, „Hitler“, „Rassen“, „Ehe“, „Kirche“, „Roman“, „Gedichte“.
   - **Autor\*in** (1 Punkt): mindestens zwei Drittel ihrer anderen Werke haben dasselbe Thema.
   - **Verlag** (1 Punkt): mindestens 70 % von mindestens 5 Werken haben dasselbe Thema.
   - **Partei laut Wikidata** (1 Punkt): KPD/SPD/USPD → Kommunismus & Sowjetunion, NSDAP → NS & Faschismus.

**Ergebnis:**

|                      | Werke |
| -------------------- | ----- |
| sicher über Kataloge | 190   |
| sicher über Hinweise | 490   |
| nur als Vorschlag    | 211   |
| weiterhin unbekannt  | 1.048 |

**Stichprobe:** 45 sichere Zuordnungen; etwa 40 davon sind plausibel. Fehler entstehen vor allem durch die Klassifikation, z. B. eine Kunst-Sachgruppe für ein politisches Buch (darum die Titelregel) oder durch Mehrdeutigkeiten wie „Front“.

**Rangfolge:** Gesamtwerk (→ Sonstige) → händisch → Schlagwörter → automatisch. Im Raster steht die Herkunft im Tooltip („automatisch: weitere Kataloge“ bzw. „automatisch: Titel/Autor\*in/Verlag“). In der Ansicht `#zuordnen` lassen sich die automatisch zugeordneten Werke unter „automatisch zugeordnet (prüfen)“ durchgehen. Eine händische Zuordnung überschreibt sie. Unsichere Vorschläge erscheinen dort als Vorschlag mit Begründung.

**Grenzen:** Gut die Hälfte der Einträge hat keine Schlagwörter, weil die Kataloge der 1920er/30er-Jahre oft nicht verschlagwortet sind. Die Cluster sind eine redaktionelle Zuordnung und keine Normdaten-Klassifikation. Die vollständige Schlagwortliste mit Häufigkeiten steht in `data/schlagwoerter.csv`.

**Darstellung:** Jeder Eintrag ist ein Rechteck im DIN-A-Seitenverhältnis (1 : √2, hochkant). Die Rechtecke sind nach Cluster und Erscheinungsjahr geordnet. Ihre Größe wird so berechnet, dass alle Einträge auf den Bildschirm passen. Ein Punkt markiert die Einträge auf den Schwarzen Listen 1933. Die Rechtecke lassen sich in Gruppen aufteilen:

- **Thema:** die Schlagwort-Cluster oben.
- **Verlagsort:** die 14 häufigsten Orte (3.12), dazu „weitere Orte“ und „ohne Ortsangabe“.
- **Bücherverbrennung:** auf den Schwarzen Listen 1933 oder nicht (3.11). Als „ausgenommen“ markierte Titel zählen als nicht gelistet.
- **Gesamtwerk:** `ban_scope` = Gesamtwerk gegenüber Einzeltiteln und sämtlichen Ausgaben.
- **Im Exil gestorben:** `death_context` der Autor\*in (3.6). „Exil/Ausland“ gegenüber Heimat oder Lager/Haft. „Sterbeort unbekannt“ umfasst Autor\*innen ohne sichere Zuordnung (niedrig), ohne bekannten Sterbeort und Einträge ohne Autor\*in.

Innerhalb jeder Gruppe gilt die Ordnung nach Thema und Jahr. Bei vielen Gruppen haben die Rechtecke eine Mindestgröße, das Raster wird dann länger als der Bildschirm. Filter blenden nicht passende Einträge ab, ihre Position bleibt dabei gleich. Die Themenfarben stammen aus dem Cover-Design (`--th-*` in `src/index.css`): Belletristik Blau, Kultur, Philosophie & Religion Türkis, Staat & Krieg Gelb, Familie, Körper & Psyche Rosa, NS & Faschismus Lila, Kommunismus & Sowjetunion Rot, Sonstige Creme. Sie gelten in heller und dunkler Darstellung gleich.

### 3.14 Bücherregal

Umgesetzt in `src/ShelfStage.jsx`. Das Regal zeigt alle Einträge als DIN-A-Rechtecke in den Themenfarben (3.13). Die Bücher stehen fortlaufend. Zwischen zwei Gruppen steht ein Trenner, eine neue Gruppe beginnt also nicht in einer neuen Zeile. Die Beschriftung des Trenners belegt keinen eigenen Platz, sondern liegt auf halbtransparentem Grund über der Reihe darüber. Sind zwei Trenner zu nah beieinander (z. B. bei einzelnen Jahren), wird nur die erste Beschriftung gezeigt. „Ordnen nach“: Thema, Erscheinungsjahr, Autor\*in A–Z, Verlagsort, Bücherverbrennung, Gesamtwerk, Im Exil gestorben. Innerhalb einer Gruppe gilt die Reihenfolge Thema → Jahr → Autor\*in, bei Autor\*in A–Z Nachname → Titel.

- **Gesamtübersicht:** Die Buchgröße wird so berechnet, dass das ganze Regal auf den Bildschirm passt. Der Rahmen unter dem Mauszeiger zeigt den Ausschnitt, den die Nahansicht öffnet.
- **Nahansicht:** derselbe Regalplan, vergrößert. Zeilen, Positionen und Abstände (je 0,12 Buchbreiten zwischen Büchern und Reihen) sind identisch, nur der Maßstab ändert sich. Der Maßstab richtet sich nach der Bildschirmbreite: Es sind etwa fünf Bücher nebeneinander zu sehen (Cover 150–480 px breit), Schrift und Porträt wachsen mit. Jedes Cover zeigt oben Autor\*in und Titel (linksbündig, Titel in Versalien), unten links den Verlagsort und unten rechts das Erscheinungsjahr, alles in der Schrift Jost (Google Fonts). Das Porträt der Autor\*in (3.8) steht, wenn vorhanden, mittig etwas unterhalb der Mitte; es ist als Duplex gefärbt: Die Graustufen des Fotos laufen von der dunklen zur hellen Cover-Farbe (Hintergrund bzw. Schrift), umgesetzt als SVG-Filter je Thema. Bewegen per Ziehen, Scrollen oder Pfeiltasten. Die Übersichtskarte in der Ecke zeigt die Position im Regal und ist selbst anklickbar.
- **Suche:** blendet nicht passende Bücher ab. Enter springt in der Nahansicht zum nächsten Treffer.

Die Schriftfarbe ist je Thema festgelegt (`--th-*-ink`): ein heller Ton derselben Farbe auf Blau und Lila, sonst ein dunkler.

---

### 3.15 Aufbau der Seite (Scrollytelling)

Umgesetzt in `src/Story.jsx`. Die Website ist eine einzige Seite; Dashboard und Themen-Raster werden nicht mehr gezeigt (`src/App.jsx`, `src/Raster.jsx` und `src/charts.jsx` sind noch im Projekt, aber nicht eingebunden). Die Arbeitsansicht `#zuordnen` bleibt erreichbar. Schriften: Überschriften und Bedienelemente Jost, Fließtext Libre Baskerville (beide Google Fonts).

1. **Hero:** Titel-Schriftzug „Bibliothek verbotener Bücher“ als SVG in der Mitte, darunter Linie, Unterzeile und Pfeil; an den Ecken vier freigestellte, gedrehte und teils angeschnittene Buchumschläge mit demselben Schatten wie die Bücher der Nahansicht (Dateien in `public/img/hero/`, Lage in `HERO_BOOKS`).
2. **Intro** als schmale, zentrierte Textspalte mit dem Titelblatt der ersten Verbotsliste der Reichsschrifttumskammer (Liste 1, Oktober 1935; Digitalisat ULB Münster, Public Domain Mark 1.0, `public/img/liste-schaedliches-schrifttum-1935.jpg`).
3. **Geschichte in acht Schritten** über dem festgehaltenen Regal (volle Breite, randlos). Zuerst erscheint nur die Grafik; die Textkarten kommen beim Weiterscrollen und stehen mittig über den Gesamtübersichten, links neben den Nahansichten. Oben links steht „Geordnet nach …“ mit der jeweiligen Ordnung als Text, mittig erscheinen ab der Einführung der Themen die Themen-Chips. Schritte: Gesamtübersicht nach Autor\*in A–Z ohne Farben → eingefärbt nach Thema → Nahansichten mit je einem hervorgehobenen Buch (alle anderen abgeblendet): Kommunismus & Sowjetunion (Heinrich Vogeler, „Reise durch Russland“), Familie, Körper & Psyche auf den Schwarzen Listen (Ben B. Lindsey, „Die Revolution der modernen Jugend“), Belletristik (Ödön von Horváth, „Jugend ohne Gott“), Gesamtwerk (Bertolt Brecht, „Sämtliche Schriften“) → Gesamtübersicht nach Thema → nach Verlagsort. Zwischen zwei Nahansichten gleitet das Regal direkt zum nächsten Buch. Die Beispielbücher stehen als IDs in `EXAMPLES`; alle Zahlen in den Texten werden aus den Daten berechnet.
4. **Selbst entdecken:** eigene, gleich aufgebaute Grafik nach dem Scrollytelling, voll bedienbar: „Geordnet nach“ als Auswahl, Suche über einen runden Knopf (öffnet sich in derselben Zeile über den Chips; Enter springt zum nächsten Treffer; Umlaute werden wie im Datensatz transliteriert, „Kästner“ findet „Kaestner“), Klick auf einen Chip zeigt nur die Werke dieses Themas. In der Nahansicht führt der Knopf „Gesamtübersicht“ links oben (oder Esc) zurück.
5. **Methodik und Quellen** unter der Erkundung: Daten, Anreicherung, Themen (Zahlen je Herkunft aus den Daten berechnet), Grenzen, Bildnachweise und Schriften.

**Buchrückseiten** (`src/BookFlip.jsx`): In der Erkundung lassen sich Bücher der Nahansicht anklicken, wenn ein Werktext (Wikipedia), eine Kurzbiografie oder Geburts-/Sterbeort der Autor*in bekannt sind (rund 2.500 Einträge); beim Überfahren werden sie etwas größer und werfen einen weiteren Schatten. Das Buch hebt sich aus dem Regal, wird vergrößert und dreht sich auf die Rückseite (nur Jost, Farben und Textur wie die Vorderseite). Sie zeigt nur den Text zur Autor*in und/oder zum Werk (mit Quellenlink) und eine Karte mit Geburtsort (Ring) und Sterbeort (Punkt) auf Ländergrenzen als Linien (Natural Earth 1:110m über world-atlas; Ausschnitt mindestens ca. 34° × 20°, damit Nachbarländer erkennbar bleiben). Ohne Biografie steht stattdessen ein Satz: „[Name] wurde [Jahr] in [Ort] geboren und verstarb [Jahr] in [Ort].“ (nur mit den bekannten Teilen). Die Porträt-Nachweise stehen gesammelt im Abschnitt „Methodik und Quellen“.

Trenner belegen im Regal einen Buchplatz, damit jede Zeile gleich viele Plätze hat und das Regal rechts eine gerade Kante bildet. Auf den Covern steht unten links der Verlagsort, unten rechts das Jahr. Über jedem Cover liegt eine Papier-Textur im Modus „Multiplizieren“ (`public/img/`): Bücher auf den Schwarzen Listen 1933 (3.11) zeigen zufällig, aber je Buch fest, eine von zwei Texturen mit Brandspuren (`burned.jpg`, `burned-1.jpg`), alle übrigen `standard.jpg`.

Übergänge: Umsortieren, Einfärben und Abblenden gleiten in der Gesamtübersicht von der alten zur neuen Lage. Der Wechsel in die Nahansicht ist ein Zoom auf die Zielstelle; der Rückweg ist leichter: Die Gesamtübersicht setzt nur leicht vergrößert an und blendet auf, während die Nahansicht zurückweicht. Seitenhintergrund `#EAEAEA`; Bücher ohne Themenfarbe `--book-plain`.

### 3.16 Verlagsnamen ausgeschrieben

Umgesetzt in `scripts/publishers.mjs` (Aufruf in `enrich.mjs`). Die Liste kürzt Verlagsnamen bibliothekarisch ab („Internat. psychoanalyt. Verl.“, „Verl. f. Lit. u. Politik“). Das Feld `publisher` enthält den ausgeschriebenen Namen („Internationaler psychoanalytischer Verlag“, „Verlag für Literatur und Politik“), `publisher_raw` die Schreibweise der Liste. Aufgelöst werden Wortbausteine (Verl., Buchh., Anst., Ges., Nachf., f., u., d. …), abgekürzte Adjektive mit der zum folgenden Substantiv passenden Endung („Dt. Verlagsanst.“ → „Deutsche Verlagsanstalt“) und fremdsprachige Bezeichnungen (Ed., Wyd., Uitg. …); grammatische Sonderfälle stehen als feste Einträge im Skript. Betroffen sind 643 von 1.611 unterschiedlichen Verlagsangaben (1.860 Einträge). Personeninitialen („S. Fischer“), „& Co.“, „Dr.“ und „St.“ bleiben stehen; offensichtliche Tippfehler der Liste („Jugendinternatjonale“) werden nicht korrigiert.

## 4. Abdeckung im Überblick

Basis: 2.112 Autor\*innen mit Zuordnungssicherheit hoch oder mittel.

| Merkmal                                   | Anzahl | Anteil |
| ----------------------------------------- | ------ | ------ |
| Wikidata-Objekt vorhanden                 | 2.052  | 97 %   |
| nur GND (kein Wikidata-Objekt)            | 60     | 3 %    |
| Geschlecht                                | 2.072  | 98 %   |
| Geburtsjahr                               | 2.102  | 99 %   |
| Sterbejahr                                | 1.975  | 94 %   |
| Sterbeort                                 | 1.764  | 84 %   |
| Sterbeort mit Koordinaten                 | 1.741  | 82 %   |
| Sterbeort eingeordnet (Heimat/Exil/Lager) | 1.734  | 82 %   |
| Todesursache oder Todesart                | 237    | 11 %   |
| Kurzbiografie (Wikipedia)                 | 1.567  | 74 %   |
| Porträt mit Lizenzangabe (Commons)        | 883    | 42 %   |

Bezogen auf **alle** 3.377 Autor\*innen ist für rund 37 % keine verlässliche Zuordnung möglich. Diese Gruppe ist nicht zufällig verteilt: Es fehlen vor allem wenig bekannte Verfasser\*innen kleiner Schriften. Auswertungen über die angereicherten Merkmale beschreiben daher eher die **bekannteren** Autor\*innen der Liste.

---

## 5. Grenzen und bekannte Verzerrungen

- **Automatischer Abgleich:** Alle Zuordnungen beruhen auf Namensgleichheit und Plausibilitätsregeln. Auch bei Sicherheit „hoch“ sind einzelne Fehlzuordnungen möglich, eine manuelle Prüfung hat nicht stattgefunden.
- **Geschlecht:** Übernommen wird die Angabe aus Wikidata bzw. GND. Sie ist für bekannte Personen gut gepflegt. Unter den nicht zugeordneten Autor\*innen könnte der Frauenanteil anders liegen, weil Frauen in Normdaten historisch schlechter erfasst sind.
- **Todesursache:** Sie ist in Wikidata nur lückenhaft erfasst (11 %) und eignet sich nicht für Anteilsaussagen, höchstens für Einzelbeispiele.
- **Pseudonyme und Sammelautorschaften:** Sie werden nur aufgelöst, wenn die GND die Variante kennt. Titel ohne Autor\*in (556) bleiben ohne Personendaten.
- **Datenstand:** Wikidata und GND ändern sich laufend. Ein neuer Lauf (nach Löschen des Caches) kann leicht abweichende Ergebnisse liefern.

---

## 6. Ergebnisdateien

| Datei                           | Inhalt                                                                                                                                                                                                                                                                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data/buecher_angereichert.csv` | ein Datensatz je Eintrag (4.756): bereinigter Titel und Originalschreibweise, Originalfelder, numerisches Erscheinungsjahr, Verbotsumfang, Tarnschrift, Mitwirkende, Reihe, Personen-ID, Geschlecht der Autor\*in (nur bei Sicherheit hoch/mittel), Wikidata-IDs von Person und Werk, Beschreibung mit Quelle               |
| `data/entfernte_eintraege.csv`  | bei der Bereinigung entfernte Einträge mit Grund                                                                                                                                                                                                                                                                            |
| `data/autorinnen.csv`           | ein Datensatz je Namensschreibung: Personen-ID und Namensvarianten, Zuordnungssicherheit, Anzahl Kandidaten, Wikidata-/GND-ID, Geschlecht, Geburt und Tod (Datum, Ort, Koordinaten, Land), Sterbeort-Einordnung, Todesursache und -art, Staatsangehörigkeit, Berufe, Kurzbiografie, Porträt (Vorschaubild, Urheber, Lizenz) |
| `public/data/*.json`            | dieselben Daten für das Frontend                                                                                                                                                                                                                                                                                            |

Mehrwertige Felder (z. B. Berufe) sind in den CSV-Dateien mit `|` getrennt. Trennzeichen der CSV ist das Semikolon.

---

## 7. Reproduzierbarkeit

```bash
node scripts/enrich.mjs
node scripts/themes.mjs   # automatische Themen-Zuordnung (nach enrich, nutzt themen_manuell.json)
```

- **Cache:** Alle Antworten der Datenquellen werden in `data/cache/` gespeichert. Ein erneuter Lauf mit Cache ist reproduzierbar und dauert Sekunden. Um den aktuellen Datenstand abzurufen, den Cache löschen.
- **Laufzeit ohne Cache:** etwa 15–30 Minuten, je nach Auslastung von Wikidata. Die Quellen drosseln Anfragen (HTTP 429), die Pipeline wiederholt sie automatisch.
- **Fehlersuche:** Mit `DEBUG="Vorname|Nachname" node scripts/enrich.mjs` werden die vier bestbewerteten Kandidaten einer Person samt Punktzahl ausgegeben.

---

## 8. Quellennachweis für Veröffentlichungen

> Datengrundlage: Liste der verbannten Bücher, Land Berlin / daten.berlin.de.
> Angereichert mit Wikidata (CC0), der Gemeinsamen Normdatei der Deutschen Nationalbibliothek via lobid.org (CC0)
> und Texten der Wikipedia (CC BY-SA 4.0). Personen wurden automatisch zugeordnet; Zuordnungen können fehlerhaft sein.
> Themen-Zuordnung zusätzlich über die Verbundkataloge lobid/hbz und B3Kat.
> Schrift der Buchcover: Jost (Google Fonts, SIL Open Font License).
> Bild im Intro: Liste 1 des schädlichen und unerwünschten Schrifttums, Reichsschrifttumskammer, Oktober 1935; Digitalisat ULB Münster (https://sammlungen.ulb.uni-muenster.de/hd/periodical/titleinfo/2539679), Public Domain Mark 1.0.
> Hero-Cover: Szittya „Das Selbstmörderbuch“ (1925) und Pinner „Tannerhütte“ (1932), Wikimedia Commons, gemeinfrei; Barth „Theologische Existenz heute“ (1933), Foto Concord, Wikimedia Commons, CC BY-SA 4.0 (freigestellt, Bearbeitung unter derselben Lizenz); Kafka „Amerika“ (1927), Foto H.-P. Haack, Wikimedia Commons, CC BY 3.0 (freigestellt).
> Schriften: Jost und Libre Baskerville (Google Fonts, SIL Open Font License).
