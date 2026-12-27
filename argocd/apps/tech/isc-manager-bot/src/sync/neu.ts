import { IscBotError } from "../basis.js";
import type { Plan, SewobePerson, Target } from "./types.js";
import { planCreate } from "./plan.js";
import { toTarget } from "./mapping.js";
import type { NewPerson } from "../validation.js";

const ANREDE: Record<NonNullable<NewPerson["geschlecht"]>, string> = {
  männlich: "Herr",
  weiblich: "Frau",
  divers: "Divers",
};

function german(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

export function toNewTarget(person: NewPerson, nummer: string): Target {
  const source: SewobePerson = {
    vorname: person.vorname,
    nachname: person.nachname,
    geburtstag: german(person.geburtsdatum),
    anrede: person.geschlecht ? ANREDE[person.geschlecht] : "",
    mitgliedsnummer: nummer,
    strasse: person.strasse,
    plz: person.plz,
    ort: person.ort,
    land: person.land,
    telefon: "",
    mobil: person.mobil,
    email: person.email,
    eintritt: "",
  };
  return toTarget(source);
}

export function planNewPerson(target: Target, membershipName: string): Plan {
  const plan = planCreate(target, membershipName);
  return {
    ...plan,
    changes: plan.changes.filter((change) => change.field !== "mitgliedschaft"),
    membership: { kind: "none" },
  };
}

export function nextFreeNumber(used: ReadonlySet<string>, prefix: string, from: number, to: number): string {
  for (let index = from; index <= to; index += 1) {
    const candidate = `${prefix}${String(index).padStart(6, "0")}`;
    if (!used.has(candidate)) return candidate;
  }
  throw new IscBotError("KEINE_NUMMER_FREI", "Im konfigurierten Nummernbereich ist keine Nummer frei", {
    step: "nummer",
  });
}
