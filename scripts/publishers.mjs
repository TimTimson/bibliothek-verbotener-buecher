// Verlagsnamen ausschreiben: Die Liste kürzt Verlagsnamen bibliothekarisch ab („Internat. psychoanalyt. Verl.“,
// „Verl. f. Lit. u. Politik“). expandPublisher() löst die Abkürzungen auf:
//   1. feste Einträge (EXACT) für Namen, deren Grammatik die Regeln nicht treffen,
//   2. Wortbausteine (Verl., Buchh., Anst., Ges., Nachf., f., u., d. …),
//   3. abgekürzte Adjektive mit Endung nach dem folgenden Substantiv (Genus/Kasus), z. B. „Dt. Verlagsanst.“ → „Deutsche Verlagsanstalt“.
// Personeninitialen („S. Fischer“, „A. de Lange“) bleiben stehen. Was nicht sicher aufzulösen ist, bleibt unverändert.

// Ganze Namen (nach Vereinheitlichung von Leerzeichen); Schlüssel = Originalschreibweise
const EXACT = {
  "Verlagsgen. ausländ. Arbeiter":
    "Verlagsgenossenschaft ausländischer Arbeiter",
  "Verlagsgen, ausländ. Arbeiter":
    "Verlagsgenossenschaft ausländischer Arbeiter",
  "Verl. mod. Lektüre": "Verlag moderner Lektüre",
  "Neuer dt. Verl.": "Neuer deutscher Verlag",
  "Leipziger graph. Werke": "Leipziger graphische Werke",
  "»Unter d. Wort«": "»Unter dem Wort«",
  "Editions nouv. internat.": "Éditions nouvelles internationales",
  "Ed. Nouv. Internat.": "Éditions nouvelles internationales",
  "Vereinigung internat. Verl.-Anst.":
    "Vereinigung internationaler Verlagsanstalten",
  "Vereinigung internat. Verl.Anst.":
    "Vereinigung internationaler Verlagsanstalten",
  "Allg. dt. Gewerkschaftsbund": "Allgemeiner Deutscher Gewerkschaftsbund",
  "Allg. Dt. Gewerkschaftsbund": "Allgemeiner Deutscher Gewerkschaftsbund",
  "Allgem. dt. Gewerkschaftsbund": "Allgemeiner Deutscher Gewerkschaftsbund",
  "Kommun. Partei Deutschlands": "Kommunistische Partei Deutschlands",
  "Dt. Sozialdemokrat. Arbeiterpartei":
    "Deutsche Sozialdemokratische Arbeiterpartei",
  "Bekennende evang.-luth. Kirche": "Bekennende evangelisch-lutherische Kirche",
  "Verl. d. Sozialist. Monatshefte": "Verlag der Sozialistischen Monatshefte",
  "Verb. d. Sozialist. Jugend": "Verband der Sozialistischen Jugend",
  "Tschechoslow. Akad. d. Wissenschaften":
    "Tschechoslowakische Akademie der Wissenschaften",
  "Philosoph.-Anthropol. Verl.": "Philosophisch-Anthropologischer Verlag",
  "Histor.-polit. Verl.": "Historisch-politischer Verlag",
  "Sedal; (ab 2:) Éditions Prométhée.":
    "Sedal; (ab Band 2:) Éditions Prométhée",
  "Fischers mediz. Buchh.": "Fischers medizinische Buchhandlung",
  "Ursula-Berl.": "Ursula-Verlag",
  "Dt, Verlagsanst.": "Deutsche Verlagsanstalt",
  "Verl.Institut": "Verlagsinstitut",
  "Workers Libr. Publ.": "Workers Library Publishers",
  "Oxford Univ. Press": "Oxford University Press",
  "Inst. f. Lautforschung an d. Univ.":
    "Institut für Lautforschung an der Universität",
  "Nouv. Revue critique": "Nouvelle Revue critique",
  "Nouv. Revue française": "Nouvelle Revue française",
  "Lit. Comptoir": "Literarisches Comptoir",
  "Verl. d. »Kleinen Witzblatt«": "Verlag des »Kleinen Witzblatt«",
  "Deutsch-oesterr. Verl.": "Deutsch-Österreichischer Verlag",
  "Nákl. kola lužických spisovatelu": "Nákladem kola lužických spisovatelů",
  "Komm. Internationale": "Kommunistische Internationale",
  "Workers Librairie Publ.": "Workers Library Publishers",
  "Liga. f. Mutterschutz": "Liga für Mutterschutz",
  "Ver. Staatsverl. »Der Moskauer Arbeiter«":
    "Vereinigter Staatsverlag »Der Moskauer Arbeiter«",
  "Verl. d. Pers. öffentl. Dienste":
    "Verlag des Personals öffentlicher Dienste",
  "Ed. du SRI.": "Éditions du SRI",
  "Ed. soc. internat.": "Éditions sociales internationales",
  "Bergers Liter. Büro": "Bergers Literarisches Büro",
};

// Wortbausteine: [Muster, Ersatz]; Reihenfolge zählt (längere zuerst)
const TOKENS = [
  [/\bVerl\.\s?-?\s?Anst\./g, "Verlagsanstalt"],
  [/\bVerl\.Anst\./g, "Verlagsanstalt"],
  [/([Vv])erlagsanst\./g, "$1erlagsanstalt"],
  [/([Vv])erlagsgenoss?\./g, "$1erlagsgenossenschaft"],
  [/([Vv])erlagsgen\./g, "$1erlagsgenossenschaft"],
  [/([Vv])erlagsges\./g, "$1erlagsgesellschaft"],
  [/Verlags-Ges\./g, "Verlagsgesellschaft"],
  [/([Vv])erlagsdr\./g, "$1erlagsdruckerei"],
  [/([Bb])uchdr\./g, "$1uchdruckerei"],
  [/([Vv])ereinsbuchdr\./g, "$1ereinsbuchdruckerei"],
  [/([Ss])ocietätsdr\./g, "$1ocietätsdruckerei"],
  [/-Druck\./g, "-Druckerei"],
  [/([a-zäöüß])verl\./g, "$1verlag"],
  [/\bVerl\.-\s/g, "Verlags- "],
  [/\bVerl\./g, "Verlag"],
  [/\bVerl\b(?!\.)/g, "Verlag"],
  [/-Verl\b\.?/g, "-Verlag"],
  [/\bVerlag\./g, "Verlag"],
  [/([a-zäöüß])buchh\./g, "$1buchhandlung"],
  [/\bBuchh\./g, "Buchhandlung"],
  [/-Buchh\./g, "-Buchhandlung"],
  [/([a-zäöüß])anst\./g, "$1anstalt"],
  [/-Anst\./g, "-Anstalt"],
  [/\bAnst\./g, "Anstalt"],
  [/([a-zäöüß])ges\./g, "$1gesellschaft"],
  [/-Ges\./g, "-Gesellschaft"],
  [/\bGes\./g, "Gesellschaft"],
  [/([a-zäöüß])verb\./g, "$1verband"],
  [/\bVerb\./g, "Verband"],
  [/\bNachf\./g, "Nachfolger"],
  [/\bInst\./g, "Institut"],
  [/\bUniv\.-?\s?/g, "Universitäts-"],
  [/\bLit\./g, "Literatur"],
  [/([Vv])olkslit\./g, "$1olksliteratur"],
  [/\bLiter\./g, "Literarisches"],
  [/\bSozialwiss\./g, "Sozialwissenschaft"],
  [/\bSexualwiss\./g, "Sexualwissenschaft"],
  [/\bMissionswiss\./g, "Missionswissenschaft"],
  [/\bBibliogr\./g, "Bibliographisches"],
  [/\bZs\./g, "Zeitschrift"],
  [/\bin Komm\./g, "in Kommission"],
  [/,?\s*\bo\.\s?J\.?$/g, ""],
  [/\bA\.\s?-?G\.?(?=\s|$)/g, "AG"],
  [/\bAG\./g, "AG"],
  [/\bf\.(?=\s)/g, "für"],
  [/\bu\.(?=\s)/g, "und"],
  [/\bDeutschi\./g, "Deutschlands"],
  [/\bSimpl\.-/g, "Simplicissimus-"],
  [/\bBerl\.(?=\s)/g, "Berliner"],
  [/\bFrankf\.(?=\s)/g, "Frankfurter"],
  // fremdsprachige Verlagsbezeichnungen
  [/^Ed\.(?=\s)/g, "Éditions"],
  [/\bWyd\./gi, "Wydawnictwo"],
  [/\bNakl\./g, "Nakładem"],
  [/\bUitg\./g, "Uitgeverij"],
  [/-Mij\./g, "-Maatschappij"],
  [/\bKsieg\./g, "Księgarnia"],
  [/\bTow\./g, "Towarzystwo"],
  [/\bImpr\./g, "Imprimerie"],
  [/\bLibr\./g, "Librairie"],
];

// abgekürzte Adjektive → Stamm (ohne Endung)
const ADJ = {
  dt: "deutsch",
  jungdt: "jungdeutsch",
  westdt: "westdeutsch",
  nationaldt: "nationaldeutsch",
  volksdt: "volksdeutsch",
  "deutsch-oesterr": "deutsch-österreichisch",
  internat: "international",
  psychoanalyt: "psychoanalytisch",
  ausländ: "ausländisch",
  mod: "modern",
  sozialist: "sozialistisch",
  sozialdemokrat: "sozialdemokratisch",
  sozialdemokr: "sozialdemokratisch",
  kommunist: "kommunistisch",
  kommun: "kommunistisch",
  evang: "evangelisch",
  ev: "evangelisch",
  kath: "katholisch",
  christl: "christlich",
  christi: "christlich",
  israelit: "israelitisch",
  österr: "österreichisch",
  oesterr: "österreichisch",
  niederösterr: "niederösterreichisch",
  thüring: "thüringisch",
  thür: "thüringisch",
  hanseat: "hanseatisch",
  fränk: "fränkisch",
  rhein: "rheinisch",
  oberbad: "oberbadisch",
  nordböhm: "nordböhmisch",
  schweiz: "schweizerisch",
  europ: "europäisch",
  tschechoslow: "tschechoslowakisch",
  holland: "holländisch",
  vaterländ: "vaterländisch",
  vaterland: "vaterländisch",
  theosoph: "theosophisch",
  philosoph: "philosophisch",
  anthropol: "anthropologisch",
  soziolog: "soziologisch",
  histor: "historisch",
  polit: "politisch",
  kulturpolit: "kulturpolitisch",
  wirtschaftspolit: "wirtschaftspolitisch",
  graph: "graphisch",
  polygraph: "polygraphisch",
  typograph: "typographisch",
  geograph: "geographisch",
  mediz: "medizinisch",
  allg: "allgemein",
  allgem: "allgemein",
  öffentl: "öffentlich",
  akad: "akademisch",
  demokr: "demokratisch",
  proletar: "proletarisch",
  wissenschaftl: "wissenschaftlich",
  zeitgeschichtl: "zeitgeschichtlich",
  sexualkundl: "sexualkundlich",
  neuzeitl: "neuzeitlich",
  pfarrgemeindl: "pfarrgemeindlich",
  ethnol: "ethnologisch",
  marian: "marianisch",
  kl: "klein",
  nouv: "nouvelle",
  luth: "lutherisch",
  mar: "marianisch",
  liter: "literarisch",
  berl: "berlin",
  frankf: "frankfurt",
  simpl: "simplicissimus",
};
// Genus des Substantivs nach seinem letzten Bestandteil
const FEM =
  /(ion|ung|heit|keit|schaft|ik|tät|arbeit|kultur|literatur|ei|synode|sorge|anstalt|handlung|gesellschaft|genossenschaft|druckerei|bibliothek|hilfe|partei|kirche|gemeinschaft|akademie|vereinigung|zentrale|union|liga|bewegung|schule|zeitung|presse|front|jugend|mission|kanzlei|werkstatt|vereinsdruckerei|internationale|kammer|bühne|stelle|lektüre)$/i;
const NEUT =
  /(institut|haus|leben|amt|archiv|bureau|büro|kontor|blatt|werk|heim|kommissariat|sekretariat|zentrum)$/i;
const PLURAL =
  /(nachrichten|werke|werkstätten|arbeiter|blätter|hefte|monatshefte|bücher|kreise)$/i;
function ending(noun, afterArticle, afterFuer) {
  if (afterArticle) return "en"; // „der deutschen …“ (Genitiv/Dativ nach Artikel)
  if (afterFuer)
    return PLURAL.test(noun) || FEM.test(noun)
      ? "e"
      : NEUT.test(noun)
        ? "es"
        : "en"; // „für psychoanalytische Pädagogik“
  if (PLURAL.test(noun)) return "e";
  if (FEM.test(noun)) return "e";
  if (NEUT.test(noun)) return "es";
  return "er"; // Verlag, Bund, Verband, Dienst, Kreis …
}

/** Abgekürzte Adjektive (Wort mit Punkt, Stamm in ADJ) mit passender Endung ausschreiben.
 *  Substantiv = nächstes Wort ohne abschließenden Punkt (ganzes Kompositum, z. B. „Arbeiter-Verlag“ → Verlag). */
function expandAdjectives(s) {
  const words = s.split(" "),
    chain = new Set();
  for (let i = 0; i < words.length; i++) {
    const w = words[i],
      lead = w.match(/^[»„"(]*/)[0],
      body = w.slice(lead.length);
    const parts = body.split(/(?<=\.)-/); // „evang.-luth.“ → ['evang.', 'luth.']
    if (
      !parts.every(
        (p) => /^\p{L}+\.$/u.test(p) && ADJ[p.slice(0, -1).toLowerCase()],
      )
    )
      continue;
    let noun = null;
    for (let j = i + 1; j < words.length; j++) {
      const n = words[j].replace(/[»«„“"()]/g, "");
      if (!n || /\.$/.test(n) || /-$/.test(n) || /^(und|u\.)$/.test(n))
        continue;
      noun = n.split("-").pop();
      break;
    }
    // Kontext: vorangehendes Wort (über bereits ausgeschriebene Adjektive derselben Kette hinweg)
    let k0 = i - 1;
    while (k0 >= 0 && chain.has(k0)) k0--;
    const prev = (words[k0] ?? "").replace(/[»„"(]/g, "");
    const afterArticle = /^(der|des|dem|die|den)$/i.test(prev);
    const afterFuer = /^für$/i.test(prev);
    chain.add(i);
    const out = parts.map((p, k) => {
      const ab = p.slice(0, -1),
        stem = ADJ[ab.toLowerCase()];
      const city = /^(berlin|frankfurt|simplicissimus)$/.test(stem);
      let word = city
        ? stem
        : k < parts.length - 1
          ? stem
          : stem === "nouvelle"
            ? "nouvelles"
            : stem + (noun ? ending(noun, afterArticle, afterFuer) : "e");
      if (city && stem !== "simplicissimus") word = stem + "er";
      return (
        (/^\p{Lu}/u.test(ab) || (k > 0 && /^\p{Lu}/u.test(parts[0]))
          ? word[0].toUpperCase()
          : word[0]) + word.slice(1)
      );
    });
    words[i] = lead + out.join("-");
  }
  return words.join(" ");
}

/** „d.“ als Artikel: „des“, wenn das Substantiv (eines der nächsten drei Wörter) auf -es/-s endet, sonst „der“ */
function expandArticle(s) {
  return s.replace(/\bd\.(?=\s)((?:\s+[^\s]+){0,3})/gu, (_, rest) => {
    const ws = rest
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/[»«„“".,]/g, ""));
    const gen = ws.some(
      (w) =>
        /^\p{Lu}/u.test(w) && /(es|[^s]s)$/.test(w) && !/(nis|us|en)$/.test(w),
    );
    return (gen ? "des" : "der") + rest;
  });
}

export function expandPublisher(raw) {
  if (!raw) return raw;
  const t = raw.replace(/\s+/g, " ").trim();
  if (EXACT[t]) return EXACT[t];
  let s = t;
  for (const [re, rep] of TOKENS) s = s.replace(re, rep);
  s = expandArticle(s);
  s = expandAdjectives(s);
  // Schlusspunkt nach einem Namen (nicht nach „& Co.“ oder Initialen) entfernen
  s = s.replace(/(\p{L}{3,})\.$/u, (m, w) => (/^(Co|Ges)$/.test(w) ? m : w));
  return s
    .replace(/\s+/g, " ")
    .replace(/\s+([,;])/g, "$1")
    .trim();
}
