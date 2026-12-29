import { ValidationError } from "./basis.js";

export const STANDARD_TAGE = 180;
const MAX_TAGE = 730;
const MAX_IDS = 500;

export type AnwesenheitenQuery = { managerIds: string[]; tage: number; heute: string };

export function heuteInBerlin(jetzt: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(jetzt);
}

function istKalendertag(datum: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return false;
  const zeit = new Date(`${datum}T00:00:00Z`);
  return !Number.isNaN(zeit.getTime()) && zeit.toISOString().slice(0, 10) === datum;
}

export function tageZurueck(datum: string, tage: number): string {
  const zeit = new Date(`${datum}T00:00:00Z`);
  zeit.setUTCDate(zeit.getUTCDate() - tage);
  return zeit.toISOString().slice(0, 10);
}

const MAX_PERSONEN = 50;

export type EmailsQuery = { personUids: number[] };

export function parseEmailsQuery(body: unknown): EmailsQuery {
  const roh = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>).personUids : undefined;
  const gueltig =
    Array.isArray(roh) && roh.length > 0 && roh.length <= MAX_PERSONEN && roh.every((uid) => typeof uid === "number" && Number.isSafeInteger(uid) && uid > 0);
  if (!gueltig) {
    throw new ValidationError("Ungültige Abfrage für /emails", [`personUids muss eine Liste aus 1 bis ${MAX_PERSONEN} positiven ganzen Zahlen sein`]);
  }
  return { personUids: [...new Set(roh as number[])] };
}

export type NichtMitgliederQuery = { praefix: string };

export function parseNichtMitgliederQuery(body: unknown): NichtMitgliederQuery {
  const roh = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>).praefix : undefined;
  if (typeof roh !== "string" || !/^\d{7,12}$/.test(roh)) {
    throw new ValidationError("Ungültige Abfrage für /nichtmitglieder", ["praefix muss aus 7 bis 12 Ziffern bestehen"]);
  }
  return { praefix: roh };
}

export function parseAnwesenheitenQuery(body: unknown, jetzt: Date = new Date()): AnwesenheitenQuery {
  const fehler: string[] = [];
  const eingabe = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!eingabe) throw new ValidationError("Ungültige Abfrage für /anwesenheiten", ["Body muss ein JSON-Objekt sein"]);

  const roh = eingabe.managerIds;
  const ids: string[] = [];
  if (!Array.isArray(roh) || roh.length === 0) {
    fehler.push("managerIds muss eine nicht leere Liste sein");
  } else if (roh.length > MAX_IDS) {
    fehler.push(`managerIds darf höchstens ${MAX_IDS} Einträge haben`);
  } else {
    for (const eintrag of roh) {
      if (typeof eintrag !== "string" || !/^\d{13}$/.test(eintrag)) fehler.push("managerIds enthält einen Eintrag, der nicht aus 13 Ziffern besteht");
      else if (!ids.includes(eintrag)) ids.push(eintrag);
    }
  }

  let tage = STANDARD_TAGE;
  if (eingabe.tage !== undefined) {
    if (typeof eingabe.tage !== "number" || !Number.isInteger(eingabe.tage) || eingabe.tage < 1 || eingabe.tage > MAX_TAGE) {
      fehler.push(`tage muss eine ganze Zahl von 1 bis ${MAX_TAGE} sein`);
    } else {
      tage = eingabe.tage;
    }
  }

  let heute = heuteInBerlin(jetzt);
  if (eingabe.heute !== undefined) {
    if (typeof eingabe.heute !== "string" || !istKalendertag(eingabe.heute)) fehler.push("heute muss JJJJ-MM-TT sein");
    else heute = eingabe.heute;
  }

  if (fehler.length > 0) throw new ValidationError("Ungültige Abfrage für /anwesenheiten", [...new Set(fehler)]);
  return { managerIds: ids, tage, heute };
}
