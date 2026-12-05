// Schlagwort-Cluster: GND-Schlagwörter der Kataloge (DNB/K10plus) → sechs inhaltliche Gruppen.
// Jedes Schlagwort zählt für das erste Cluster (in PRIORITY-Reihenfolge), dessen Muster es trifft.
// Das Cluster mit den meisten Treffern gewinnt; bei Gleichstand entscheidet ebenfalls PRIORITY.
// Allgemeine Länder- und Kontextbegriffe zählen halb, Sprach- und Rahmenangaben gar nicht.
// Farben = Cover-Palette aus dem Design (--th-<key> in index.css), Schrift darauf --th-<key>-ink.
// Händische Zuordnungen mit dem Schlüssel 'rel' (Religion) zählen zu 'culture' (Kultur, Philosophie & Religion).

export const CLUSTERS = [
  [
    "lit",
    "Belletristik",
    "var(--th-lit)",
    /^(Prosa|Satirische Prosa|Lyrik|Drama|Kurzepik|Roman|Erzählung|Novelle|Ballade|Gedicht|Kriegsliteratur|Jüdische Literatur|Kinderliteratur|Jugendliteratur|Motiv|Stoff|Autobiografie|Anthologie|Märchen|Mundartliteratur)$/,
  ],
  [
    "culture",
    "Kultur, Philosophie & Religion",
    "var(--th-culture)",
    /^(Kunst|Malerei|Fotografie|Theater|Musik|Film|Architektur|Kokoschka, Oskar|Philosophie|.*[Pp]hilosophie|Ethik|Leben|Welt|Glück|Nietzsche, Friedrich|Kultur|Naturwissenschaften|Wissenschaftliches Arbeiten|Weltgeschichte|Aberglaube|Wahrsagen|Astrologie|Okkultismus|Spiritismus|Kritik|Theorie|Denken|Zoologie|Ästhetik|Antike|Altertumswissenschaft|Bleistiftzeichnung|Beethoven, Ludwig van|Aufführung|Theologie|Religion|Juden|Judentum|Christ|Christentum|Kirche.*|.*[Kk]irche|Katholizismus|Protestantismus|Bibel.*|Apologetik|Exegese|Mystik|Jüdische Philosophie|Predigt|Homiletik|Orden|Heiliger|Dogmatik|Pastoraltheologie|Ritus|Kult|Freimaurer.*|Geheimbund|Zionismus|Palästina|Islam|Dogma|Polemik|Gegner|Moral|Sittlichkeit)$/,
  ],
  [
    "war",
    "Staat & Krieg",
    "var(--th-war)",
    /^(Politik|Partei|Staat.*|Politische (?!Philosophie).*|Außenpolitik|Weltpolitik|Diplomatie|Verwaltung|Verfassung|Parlament.*|Demokratie|Monarchie|Wahl|Reichstag|Weimarer Republik|Hindenburg, Paul von|Hohenzollern|Bismarck.*|Rathenau, Walther|Herrschaft|Imperialismus|Militarismus|Erster Weltkrieg|Militär.*|.*[Kk]rieg.*|Friede|Pazifismus|Marine|Soldat|Westfront|Ostfront|Spionage|Versailler Vertrag|Versailles|Kriegsschuldfrage|Kriegsschauplatz|Heer|Offizier|Rüstung|Abrüstung)$/,
  ],
  [
    "sex",
    "Familie, Körper & Psyche",
    "var(--th-sex)",
    /^(Sexual.*|Sexualität|Homosexualität|Homosexuellenbewegung|Prostitution|Geschlecht.*|.*[Gg]eschlechtsorgan|Gynäkologie|Schwangerschaft.*|Kindestötung|Empfängnisverhütung|Ehe|Liebe|Frau|Weibliche Heranwachsende|Medizin|Krankheit|Heilung|Therapie|Physiologie|Anatomie|Nervensystem|Zentralnervensystem|Nerv|Psych.*|Vererbung|Genetik|Anthropologie|Mensch|Hygiene|Kleidung|Homöopathie|Fortpflanzung|Persönlichkeit)$/,
  ],
  [
    "ns",
    "NS & Faschismus",
    "var(--th-ns)",
    /^(Nationalsozialis.*|Drittes Reich|Hitler, Adolf|Röhm, Ernst|Darré, Walther|Hugenberg, Alfred|Goebbels, Joseph|Göring, Hermann|Faschismus|Mussolini, Benito|Dollfuß, Engelbert|Nationalismus|Völkische Bewegung|Antisemitismus|Rassismus|Rassenkunde|Rassenhygiene|Eugenik|Nationalbolschewismus|Judenverfolgung|Konzentrationslager|Reichstagsbrand|Arier|Thule-Gesellschaft|Völkisch.*)$/,
  ],
  [
    "kom",
    "Kommunismus & Sowjetunion",
    "var(--th-kom)",
    /^(Russland|Sowjetunion|Ukraine|Kasachstan|Sozialismus|Kommunismus|Anarchismus|Marxismus.*|Marx, Karl|Engels, Friedrich|Lenin.*|Stalin.*|Trockij.*|Lassalle.*|Sozialdemokrat.*|Arbeiter.*|Klassenkampf|Ideologie|.*[Rr]evolution|.*[Rr]äterepublik|Thälmann, Ernst|Luxemburg, Rosa|Liebknecht, Karl|Hoelz, Max|Sozialisierung|Volkswirtschaftsplan|Umsturz|.*[Ss]yndikalismus|Antifaschismus|Internationale|Bolschewismus|Kollektivierung|Fünfjahresplan)$/,
  ],
];
// Zuordnungs- und Gleichstand-Reihenfolge: Gattung vor Thema, NS/Kommunismus vor allgemeiner Politik
const PRIORITY = ["lit", "ns", "kom", "war", "sex", "culture"];
const BY_KEY = new Map(CLUSTERS.map((c) => [c[0], c]));
// „Sonstige“: Gesamtwerk-Verbote („Sämtliche Schriften“ – kein Thema bestimmbar; Vorrang vor Schlagwörtern
// und händischer Zuordnung), Werke ohne oder nur mit sonstigen Schlagwörtern und händisch „unbekannt“.
export const REST = ["rest", "Sonstige", "var(--th-rest)"];
const GES_TITLE =
  /^S[äa]mtliche Schriften\.?$|[Gg]esammelte (Werke|Schriften)|Sämtliche Veröffentlichungen/;
export const isGesamtwerk = (b) =>
  b.ban_scope === "Gesamtwerk" || GES_TITLE.test(b.title ?? "");

// Halb gewichtet (meist nur Kontext). Sprach-, Orts- und Rahmenangaben zählen gar nicht.
const HALF =
  /^(Asien|Amerika|USA|Jugend|Kind|Mensch|Leben|Welt|Polemik|Gegner|Kritik|Theorie|Frau|Politik|Ideologie|Partei|Staat|Staatslehre)$/;
const IGNORE =
  /^(Literatur|Deutsch|Deutschland|Deutsches .*|Deutsches Reich|Preußen|Bayern|Berlin|Wien|Provinz .*|Ostpreußen|Geschichte|Europa|Osteuropa|Österreich.*|Spanien|Italien|Frankreich|Großbritannien|Schweiz|Tschechoslowakei|Böhmen|Ungarn|Bulgarien|Donauländer|Französisch|Englisch|Russisch|Ungarisch|Polnisch|Tschechisch|Spanisch|Italienisch|Niederländisch|Slowakisch|Jiddisch|Hebräisch|Dänisch|Schwedisch|Norwegisch|Amerikanisch)$/;

/** Buch → Themen-Schlüssel: Gesamtwerk (→ Sonstige) > händisch (manual[id]) > Schlagwort-Cluster > automatisch sicher (auto[id], scripts/themes.mjs) */
export function themeOf(b, manual, auto) {
  return themeSource(b, manual, auto)[0];
}

/** [Thema, Herkunft]; Herkunft: 'ges' | 'manual' | 'schlagwort' | 'katalog' | 'hinweis' | null */
const MERGED = { rel: "culture" };
const norm = (k) => MERGED[k] ?? k;
export function themeSource(b, manual, auto) {
  if (isGesamtwerk(b)) return ["rest", "ges"];
  if (manual?.[b.id]) return [norm(manual[b.id]), "manual"];
  const k = clusterOf(b);
  if (k !== "none" && k !== "rest") return [k, "schlagwort"];
  const a = auto?.[b.id];
  if (a?.sure) return [norm(a.t), a.src];
  return ["rest", null];
}

/** Buch → Cluster-Schlüssel aus den Schlagwörtern ('none' = keine, 'rest' = nur sonstige) */
export function clusterOf(b) {
  const sw = b.schlagwoerter;
  if (!sw?.length) return "none";
  const score = new Map();
  for (const s of sw) {
    if (IGNORE.test(s)) continue;
    const w = HALF.test(s) ? 0.5 : 1;
    for (const k of PRIORITY)
      if (BY_KEY.get(k)[3].test(s)) {
        score.set(k, (score.get(k) ?? 0) + w);
        break;
      }
  }
  // Nur „Literatur“ + Sprache (z. B. „Literatur, Deutsch“) → Belletristik
  if (!score.size) return sw.includes("Literatur") ? "lit" : "rest";
  let best = null,
    bs = 0;
  for (const k of PRIORITY)
    if ((score.get(k) ?? 0) > bs) {
      best = k;
      bs = score.get(k);
    }
  return best;
}

export const ALL_CLUSTERS = [...CLUSTERS.map(([k, l, c]) => [k, l, c]), REST];

/** Schriftfarbe auf der Themenfarbe */
export const inkVar = (k) => `var(--th-${k}-ink)`;
