import { IscBotError } from "../basis.js";
import { parseGermanDate } from "../datetime.js";
import { collapse, normalizeName } from "../text.js";
import type { Contact, Gender, SewobePerson, Target } from "./types.js";

export const GENDER_LABEL: Record<Gender, string> = {
  "0": "männlich",
  "1": "weiblich",
  "2": "divers",
};

export function mapGender(anrede: string): Gender | undefined {
  switch (collapse(anrede).toLocaleLowerCase("de-DE")) {
    case "herr":
      return "0";
    case "frau":
      return "1";
    case "divers":
      return "2";
    default:
      return undefined;
  }
}

function optional(value: string): string | undefined {
  const cleaned = collapse(value);
  return cleaned === "" ? undefined : cleaned;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function canonicalEmail(value: string): string {
  return normalizeName(value).replace(/@googlemail\.com$/, "@gmail.com");
}

export function sameContactValue(type: Contact["type"], a: string, b: string): boolean {
  if (type === "3") return canonicalEmail(a) === canonicalEmail(b);
  return a.replace(/[^\d+]/g, "") === b.replace(/[^\d+]/g, "");
}

export const CONTACT_LABEL: Record<Contact["type"], string> = {
  "2": "mobil",
  "3": "email",
};

function mapContacts(person: SewobePerson, warnings: string[]): Contact[] {
  const contacts: Contact[] = [];
  const mobil = optional(person.mobil);
  if (mobil !== undefined) {
    if (/\d/.test(mobil)) contacts.push({ type: "2", value: mobil });
    else warnings.push("MOBIL_UNGUELTIG");
  }
  const email = optional(person.email);
  if (email !== undefined) {
    if (EMAIL_PATTERN.test(email)) contacts.push({ type: "3", value: email });
    else warnings.push("EMAIL_UNGUELTIG");
  }
  return contacts;
}

function mapFestnetz(person: SewobePerson, warnings: string[]): string | undefined {
  const telefon = optional(person.telefon);
  if (telefon === undefined) return undefined;
  if (/\d/.test(telefon)) return telefon;
  warnings.push("TELEFON_UNGUELTIG");
  return undefined;
}

export function toTarget(person: SewobePerson): Target {
  const problems: string[] = [];
  const vorname = collapse(person.vorname);
  const nachname = collapse(person.nachname);
  if (vorname === "") problems.push("Vorname fehlt");
  if (nachname === "") problems.push("Name fehlt");

  const gebdate = parseGermanDate(person.geburtstag);
  if (gebdate === undefined) problems.push("Geburtstag fehlt oder ist kein gültiges Datum (TT.MM.JJJJ)");

  const nummer = person.mitgliedsnummer.trim();
  if (!/^\d{13}$/.test(nummer)) problems.push("Mitgliedsnummer hat keine 13 Ziffern");

  if (problems.length > 0 || gebdate === undefined) {
    throw new IscBotError("SEWOBE_DATA_INVALID", "Daten aus SEWOBE unvollständig oder ungültig", { step: "mapping", details: problems });
  }

  const warnings: string[] = [];
  const contacts = mapContacts(person, warnings);
  const festnetz = mapFestnetz(person, warnings);
  const eintritt = parseGermanDate(person.eintritt);

  return {
    vorname,
    nachname,
    gebdate,
    gender: mapGender(person.anrede),
    dlrgManagerId: nummer,
    strasse: optional(person.strasse),
    plz: optional(person.plz),
    ort: optional(person.ort),
    land: optional(person.land),
    eintritt,
    festnetz,
    contacts,
    warnings,
  };
}
