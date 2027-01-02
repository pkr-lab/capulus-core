import type { Hit } from "../sewobe/search.js";

export type Urteil =
  | { art: "mitglied" }
  | { art: "nichtMehr" }
  | { art: "abweichend"; sewobe: string; aktiv: boolean }
  | { art: "nichtGefunden" };

function schluessel(text: string): string {
  return text
    .normalize("NFC")
    .toLocaleLowerCase("de-DE")
    .replace(/\([^)]*\)/g, " ")
    .replace(/-/g, " ")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/\s+/g, " ")
    .trim();
}

function grob(text: string): string {
  return schluessel(text).replace(/([aou])e/g, "$1");
}

function teile(company: string): [string, string] {
  const komma = company.indexOf(",");
  return komma < 0 ? [company, ""] : [company.slice(0, komma), company.slice(komma + 1)];
}

function gleich(hit: Hit, vorname: string, nachname: string): boolean {
  const [nach, vor] = teile(hit.company);
  return schluessel(nach) === schluessel(nachname) && schluessel(vor) === schluessel(vorname);
}

function aehnlich(hit: Hit, vorname: string, nachname: string): boolean {
  const [nach, vor] = teile(hit.company);
  return grob(nach) === grob(nachname) && `${grob(vor)} `.startsWith(`${grob(vorname)} `);
}

export function beurteile(hits: Hit[], vorname: string, nachname: string): Urteil {
  const exakt = hits.filter((hit) => gleich(hit, vorname, nachname));
  if (exakt.length > 0) return { art: exakt.some((hit) => hit.active) ? "mitglied" : "nichtMehr" };
  const nah = hits.filter((hit) => aehnlich(hit, vorname, nachname));
  const treffer = nah.find((hit) => hit.active) ?? nah[0];
  return treffer ? { art: "abweichend", sewobe: treffer.company, aktiv: treffer.active } : { art: "nichtGefunden" };
}
