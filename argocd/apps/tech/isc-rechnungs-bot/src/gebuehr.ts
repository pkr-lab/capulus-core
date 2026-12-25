const EINSATZ_BEREICHE = new Set([
  "boot",
  "einsatz",
  "erste-hilfe",
  "fernerkundung",
  "iuk",
  "katastrophenschutz",
  "medizin",
  "rettungshunde",
  "strömungsrettung",
  "tauchen",
  "wasserrettungsdienst",
]);

const EINSATZKRAFT = /(^|[^\p{L}])(RL|EG|JET|Einsatz\p{L}*|Riegenleit\p{L}*)($|[^\p{L}])/u;
const EINSATZKRAFT_OG = "andernach";
const TEILNAHMEGEBUEHR = /^teilnahmegebühr$/i;
const EXTERN = /^externe\b/i;
const NICHTMITGLIED = /^nichtmitglied/i;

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
    .replace(/(^|[^\p{L}])(Mitglied|Ortsgruppe|DLRG|OG)(?=$|[^\p{L}])/gu, "$1 ")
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
  const einsatzkraft = gebuehren.filter((g) => EINSATZKRAFT.test(g));
  if (og === EINSATZKRAFT_OG && einsatzkraft.length > 0) {
    if (!istEinsatz(fachbereich)) {
      return { grund: `Gebühr manuell anlegen: ${einsatzkraft.map(ohneBetrag).join(" oder ")} im Bereich Ausbildung prüfen` };
    }
    if (einsatzkraft.length > 1) return { grund: "mehrere Gebühren für Einsatzkräfte vorhanden" };
    return { gebuehr: einsatzkraft[0] as string, grund: `Einsatzseminar, Gliederung ${gliederung}` };
  }
  const uebrige = gebuehren.filter((g) => !EINSATZKRAFT.test(g));
  const passend = og ? uebrige.filter((g) => gehoertZu(g, og)) : [];
  if (passend.length > 1) return { grund: `mehrere Gebühren passen zur Gliederung ${gliederung}` };
  if (passend[0]) return { gebuehr: passend[0], grund: `passend zur Gliederung ${gliederung}` };
  let standard = uebrige.filter((g) => TEILNAHMEGEBUEHR.test(ohneBetrag(g)));
  if (standard.length === 0 && og !== EINSATZKRAFT_OG) standard = uebrige.filter((g) => EXTERN.test(ohneBetrag(g)));
  if (standard.length === 0 && !og) standard = uebrige.filter((g) => NICHTMITGLIED.test(ohneBetrag(g)));
  if (standard.length !== 1 || !standard[0]) return { grund: "keine Gebühr zugeordnet und keine eindeutige Teilnahmegebühr vorhanden" };
  return { gebuehr: standard[0], grund: gliederung ? `keine Gebühr für Gliederung ${gliederung}` : "keine Gliederung angegeben" };
}
