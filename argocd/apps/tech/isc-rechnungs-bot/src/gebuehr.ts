const EINSATZ_BEREICHE = new Set([
  "boot",
  "einsatz",
  "fernerkundung",
  "iuk",
  "katastrophenschutz",
  "medizin",
  "rettungshunde",
  "strömungsrettung",
  "tauchen",
  "wasserrettungsdienst",
]);

const NUR_EINSATZ = /(^|[^\p{L}])(RL|EG|JET|Einsatz\p{L}*)($|[^\p{L}])/u;
const TEILNAHMEGEBUEHR = /^teilnahmegebühr$/i;

export type GebuehrWahl = { gebuehr?: string; grund: string };

export function istEinsatz(fachbereich: string): boolean {
  return EINSATZ_BEREICHE.has(fachbereich.replace(/\(zentral\)/i, "").trim().toLocaleLowerCase("de-DE"));
}

function ohneBetrag(gebuehr: string): string {
  return gebuehr.replace(/\([^()]*€\)\s*$/, "").trim();
}

export function ortsName(text: string): string {
  return ohneBetrag(text)
    .replace(/e\.\s?V\./gi, " ")
    .replace(/(^|[^\p{L}])(Einsatzgruppenmitglied|Ortsgruppe|DLRG|OG|RL|EG|JET)(?=$|[^\p{L}])/gu, "$1 ")
    .replace(/^[\s/]+|[\s/]+$/g, "")
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("de-DE");
}

function gehoertZu(gebuehr: string, og: string): boolean {
  const name = ortsName(gebuehr);
  return name === og || name.startsWith(`${og}-`);
}

export function waehleGebuehr(gebuehren: string[], gliederung: string, fachbereich: string): GebuehrWahl {
  const og = ortsName(gliederung);
  const einsatz = istEinsatz(fachbereich);
  const passend = og ? gebuehren.filter((g) => (einsatz || !NUR_EINSATZ.test(g)) && gehoertZu(g, og)) : [];
  if (passend.length > 1) return { grund: `mehrere Gebühren passen zur Gliederung ${gliederung}` };
  if (passend[0]) return { gebuehr: passend[0], grund: `passend zur Gliederung ${gliederung}` };
  const standard = gebuehren.filter((g) => TEILNAHMEGEBUEHR.test(ohneBetrag(g)));
  if (standard.length !== 1 || !standard[0]) return { grund: "keine Gebühr zugeordnet und keine eindeutige Teilnahmegebühr vorhanden" };
  return { gebuehr: standard[0], grund: gliederung ? `keine Gebühr für Gliederung ${gliederung}` : "keine Gliederung angegeben" };
}
