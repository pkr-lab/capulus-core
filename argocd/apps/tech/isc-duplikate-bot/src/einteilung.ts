export type ListenZeile = {
  id: string;
  name: string;
  geburtsdatum: string;
  wohnort: string;
  gliederungen: string[];
};

export type Person = ListenZeile & { eigenesMitglied: boolean; fremdeGliederung: boolean };

export type Gruppe = { personen: Person[]; gruende: string[] };

export type Einteilung = { kandidaten: Gruppe[]; pruefen: Gruppe[]; ignoriert: number };

export const PLATZHALTER_DATUM = "01.01.1900";

export function glatt(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("de-DE");
}

function namensteile(name: string): { nachname: string; vorname: string } {
  const [nachname = "", vorname = ""] = glatt(name).split(",", 2);
  return { nachname: nachname.trim(), vorname: vorname.trim() };
}

function ersterTeil(text: string): string {
  return text.split(/[ -]/)[0] ?? "";
}

function schluessel(zeile: ListenZeile): string {
  const { nachname, vorname } = namensteile(zeile.name);
  return `${ersterTeil(nachname)}|${ersterTeil(vorname)}|${zeile.geburtsdatum}`;
}

export function anschrift(text: string): string {
  return glatt(text)
    .replace(/straße|strasse|str\./g, "str")
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

export function istPlatzhalterAnschrift(text: string, platzhalter: string[]): boolean {
  const gesucht = anschrift(text);
  return platzhalter.some((p) => gesucht.includes(anschrift(p)));
}

export function istInstitution(zeile: ListenZeile): boolean {
  return /\bdlrg\b/.test(glatt(zeile.name));
}

export function alsPerson(zeile: ListenZeile, gliederungName: string): Person {
  const mitglied = zeile.gliederungen.filter((g) => !/kein mitglied/i.test(g));
  const eigen = glatt(gliederungName);
  return {
    ...zeile,
    eigenesMitglied: mitglied.some((g) => glatt(g).includes(eigen)),
    fremdeGliederung: mitglied.some((g) => !glatt(g).includes(eigen)),
  };
}

function nurZweitname(personen: Person[]): boolean {
  const [a, b, ...weitere] = personen;
  if (!a || !b || weitere.length > 0) return false;
  const teile = (text: string) => text.split(/[ -]+/);
  const eins = namensteile(a.name);
  const zwei = namensteile(b.name);
  const [kurz, lang] = [teile(eins.vorname), teile(zwei.vorname)].sort((x, y) => x.length - y.length) as [string[], string[]];
  return (
    teile(eins.nachname).join(" ") === teile(zwei.nachname).join(" ") &&
    kurz.every((teil, i) => teil === lang[i]) &&
    anschrift(a.wohnort) !== "" &&
    anschrift(a.wohnort) === anschrift(b.wohnort)
  );
}

export function pruefGruende(personen: Person[]): string[] {
  const gruende: string[] = [];
  if (personen.length > 2) gruende.push(`${personen.length} Datensätze`);
  if (personen.some((p) => p.geburtsdatum === PLATZHALTER_DATUM || p.geburtsdatum === "")) gruende.push("kein echtes Geburtsdatum");
  if (new Set(personen.map((p) => glatt(p.name))).size > 1 && !nurZweitname(personen)) gruende.push("Namen weichen ab");
  if (new Set(personen.map((p) => anschrift(p.wohnort)).filter((a) => a !== "")).size > 1) gruende.push("Anschriften weichen ab");
  if (personen.some((p) => p.fremdeGliederung)) gruende.push("Mitglied in anderer Gliederung");
  if (!personen.some((p) => p.eigenesMitglied)) gruende.push("kein Datensatz mit eigener Mitgliedschaft");
  return gruende;
}

export function teileEin(zeilen: ListenZeile[], gliederungName: string, platzhalter: string[] = []): Einteilung {
  const gruppen = new Map<string, Person[]>();
  let ignoriert = 0;
  for (const zeile of zeilen) {
    if (istInstitution(zeile)) {
      ignoriert += 1;
      continue;
    }
    const key = schluessel(zeile);
    const bereinigt = istPlatzhalterAnschrift(zeile.wohnort, platzhalter) ? { ...zeile, wohnort: "" } : zeile;
    gruppen.set(key, [...(gruppen.get(key) ?? []), alsPerson(bereinigt, gliederungName)]);
  }
  const ergebnis: Einteilung = { kandidaten: [], pruefen: [], ignoriert };
  for (const personen of gruppen.values()) {
    if (personen.length < 2) {
      ergebnis.ignoriert += personen.length;
      continue;
    }
    const sortiert = [...personen].sort(vorrang);
    const gruende = pruefGruende(sortiert);
    (gruende.length === 0 ? ergebnis.kandidaten : ergebnis.pruefen).push({ personen: sortiert, gruende });
  }
  return ergebnis;
}

export function vorrang(a: Person, b: Person): number {
  return (
    Number(b.eigenesMitglied) - Number(a.eigenesMitglied) ||
    Number(b.wohnort !== "") - Number(a.wohnort !== "") ||
    Number(a.id) - Number(b.id)
  );
}
