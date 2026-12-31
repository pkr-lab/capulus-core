import { ValidationError } from "./errors.js";

export type Person = { vorname: string; nachname: string };
export type Anfrage = { email: string; personen: Person[] };

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>.]+(\.[^\s@,;<>.]+)+$/;
const NAME = /^\p{L}[\p{L}\p{M} .'’-]{0,59}$/u;
const MAX_PERSONEN = 3;

export function falte(text: string): string {
  return text
    .normalize("NFC")
    .toLocaleLowerCase("de-DE")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[\s-]+/g, " ")
    .trim();
}

export function passtName(gesucht: Person, vorname: string, nachname: string): boolean {
  return falte(gesucht.nachname) === falte(nachname) && falte(gesucht.vorname).split(" ")[0] === falte(vorname).split(" ")[0];
}

export function gleicheEmail(gesucht: string, hinterlegt: string[]): boolean {
  const ziel = gesucht.trim().toLowerCase();
  return hinterlegt.some((adresse) => adresse.trim().toLowerCase() === ziel);
}

export function validiereAnfrage(body: unknown): Anfrage {
  const eingabe = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const fehler: string[] = [];
  if (Object.keys(eingabe).some((feld) => feld !== "email" && feld !== "personen")) fehler.push("Erlaubt sind nur email und personen");
  const email = typeof eingabe.email === "string" ? eingabe.email.trim() : "";
  if (!EMAIL.test(email)) fehler.push("email muss eine Adresse sein");
  const roh = Array.isArray(eingabe.personen) ? eingabe.personen : [];
  if (roh.length < 1 || roh.length > MAX_PERSONEN) fehler.push(`personen muss 1 bis ${MAX_PERSONEN} Einträge haben`);
  const personen = roh.slice(0, MAX_PERSONEN).map((eintrag) => {
    const person = (eintrag ?? {}) as Record<string, unknown>;
    return { vorname: String(person.vorname ?? "").trim(), nachname: String(person.nachname ?? "").trim() };
  });
  if (personen.some((p) => !NAME.test(p.vorname) || !NAME.test(p.nachname))) fehler.push("vorname und nachname müssen Namen sein");
  if (fehler.length > 0) throw new ValidationError("Ungültige Anfrage für /auskunft", fehler);
  return { email, personen };
}
