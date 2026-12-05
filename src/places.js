// Ortsnamen für die Rückseite (Karte und Lebensdaten): Stadtteile, Bezirke, Krankenhäuser und Adressen aus
// Wikidata werden auf die Stadt gekürzt („16. Arrondissement von Paris“ → „Paris“, „Berlin-Lichterfelde“ → „Berlin“).
// Lager, Haftanstalten und Hinrichtungsstätten bleiben stehen – sie sagen etwas über den Tod der Person.

// Einzelfälle, die sich nicht über ein Muster erkennen lassen
const FIXED = {
  "XII. Budapester Bezirk": "Budapest",
  "Stadtbezirk Gadderbaum": "Bielefeld",
  "Kreis 3": "Zürich",
  "London Borough of Bromley": "London",
  "University College Hospital": "London",
  "27 And 28, Hyde Park Gate Sw7": "London",
  "NewYork-Presbyterian Hospital": "New York",
  "Hospital Universitario Ramón y Cajal": "Madrid",
  "Jüdisches Krankenhaus Berlin": "Berlin",
  "Avenue des Champs-Élysées": "Paris",
  "Birth house of Alois Jirásek": "Hronov",
  "Adolf-Hitler-Geburtshaus": "Braunau am Inn",
  "S:t Görans church parish": "Stockholm",
  "Härnösands domkyrkoförsamling": "Härnösand",
  "Elmendorf Air Force Base": "Anchorage",
  "Justizvollzugsanstalt München": "München",
  "Melbourne-Heidelberg": "Melbourne",
  "Berlin (West)": "Berlin",
  "Ost-Berlin": "Berlin",
  "Washington, D.C.": "Washington",
};

/** Ortsname → Name der Stadt (unbekannte Muster unverändert) */
export function cityOf(name) {
  if (!name) return name;
  const n = name.trim();
  if (FIXED[n]) return FIXED[n];
  let m;
  // „16. Arrondissement von Paris“, „Ehemaliger 2. Arrondissement von Paris“, „6. Arrondissement von Lyon“
  if ((m = n.match(/^(?:Ehemaliger\s+)?\d+\.\s+Arrondissement\s+von\s+(.+)$/)))
    return m[1];
  // Berliner Ortsteile: „Berlin-Lichterfelde“, „Charlottenburg (Berlin)“, „Treptow (Berlin)“
  if (/^Berlin-/.test(n) || /\(Berlin\)$/.test(n)) return "Berlin";
  // englische/polnische Zusätze nach Komma: „San Diego, Calif.“, „Vernal, Utah“, „Lutówko, Kuyavian-Pomeranian Voivodeship“
  if ((m = n.match(/^([^,]+),\s*(?:[A-Z][a-z]+\.|Utah|.*Voivodeship)$/)))
    return m[1];
  // Landesangabe in Klammern: „De Steeg (Netherlands)“
  if ((m = n.match(/^(.+?)\s*\((?:Netherlands|Niederlande)\)$/))) return m[1];
  return n;
}
