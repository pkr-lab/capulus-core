import { addTage, tageZwischen, tagAlsText, type Jetzt, type Tag } from "./datum.js";
import type { GebuehrWahl } from "./gebuehr.js";

export const STATUS_BESTAETIGT = "Bestätigt durch Verwalter";
export const STATUS_BESTAETIGT_ID = "5";

export type Teilnehmer = {
  anmNr: string;
  nachname: string;
  vorname: string;
  rolle: string;
  status: string;
  bestaetigtTn: boolean;
  rechnung: boolean;
  verwalter: boolean;
  bezahlt: boolean;
  gliederung: string;
};

export type SeminarDaten = {
  meldeschlussMinuten: number;
  beginn: Tag;
  zahlungsziel: number;
};

export type Regeln = {
  faelligVorBeginnTage: number | undefined;
};

export type AktionArt = "rechnung_und_bestaetigung" | "rechnung" | "bestaetigung" | "keine" | "manuell";

export type Plan = {
  aktion: AktionArt;
  grund: string;
  neuerStatus?: string;
  zahlungsziel?: number;
  gebuehrVorschlag?: string;
  nachruecker: boolean;
};

export function anzeigeName(teilnehmer: Teilnehmer): string {
  return `${teilnehmer.nachname}, ${teilnehmer.vorname}`;
}

export function alterStatus(teilnehmer: Teilnehmer): string {
  const teile = [teilnehmer.status];
  teile.push(teilnehmer.verwalter ? "bestätigt" : "offen");
  teile.push(teilnehmer.rechnung ? "Rechnung ja" : "Rechnung nein");
  teile.push(teilnehmer.bezahlt ? "bezahlt" : "unbezahlt");
  return teile.join(", ");
}

const ABGERECHNETE_ROLLEN = new Set(["Teilnehmender", "Mitglied DLRG Andernach e. V.", "Einsatzgruppen-/JET-/Riegenleitermitglied"]);

export function istTeilnehmender(teilnehmer: Teilnehmer): boolean {
  return ABGERECHNETE_ROLLEN.has(teilnehmer.rolle) && teilnehmer.status === "aktiv";
}

export function brauchtGebuehr(teilnehmer: Teilnehmer): boolean {
  return istTeilnehmender(teilnehmer) && !teilnehmer.rechnung && !(teilnehmer.verwalter && teilnehmer.bezahlt);
}

export function istNachruecker(seminar: SeminarDaten, jetzt: Jetzt): boolean {
  return jetzt.minuten > seminar.meldeschlussMinuten;
}

export function zielTage(seminar: SeminarDaten, regeln: Regeln, jetzt: Jetzt): number | undefined {
  if (istNachruecker(seminar, jetzt)) return 0;
  if (regeln.faelligVorBeginnTage === undefined) return undefined;
  const faellig = addTage(seminar.beginn, -regeln.faelligVorBeginnTage);
  return Math.max(0, tageZwischen(jetzt.tag, faellig));
}

function keine(grund: string, nachruecker: boolean): Plan {
  return { aktion: "keine", grund, nachruecker };
}

function manuell(grund: string, nachruecker: boolean): Plan {
  return { aktion: "manuell", grund, nachruecker };
}

export type EntscheidungsEingabe = {
  seminar: SeminarDaten;
  teilnehmer: Teilnehmer;
  hatGebuehr: boolean | undefined;
  gebuehrWahl?: GebuehrWahl | undefined;
  jetzt: Jetzt;
  regeln: Regeln;
};

export function entscheide(eingabe: EntscheidungsEingabe): Plan {
  const { seminar, teilnehmer, hatGebuehr, jetzt } = eingabe;
  const nachruecker = istNachruecker(seminar, jetzt);

  if (!ABGERECHNETE_ROLLEN.has(teilnehmer.rolle)) return keine(`Rolle ${teilnehmer.rolle || "unbekannt"} wird nicht abgerechnet`, nachruecker);
  if (teilnehmer.status !== "aktiv") return keine(`Status ${teilnehmer.status || "unbekannt"} ist nicht aktiv`, nachruecker);

  if (teilnehmer.verwalter) {
    if (teilnehmer.bezahlt) return keine("bereits bezahlt", nachruecker);
    if (teilnehmer.rechnung) return keine("Rechnung vorhanden und bestätigt", nachruecker);
    return planRechnung(eingabe, "rechnung", "bestätigt, aber ohne Rechnung", nachruecker);
  }

  if (teilnehmer.rechnung) {
    if (nachruecker) return manuell("Rechnung vorhanden, Bestätigung fehlt, Meldeschluss vorbei: Fälligkeit prüfen", nachruecker);
    return { aktion: "bestaetigung", grund: "Rechnung vorhanden, Bestätigung fehlt", neuerStatus: STATUS_BESTAETIGT, nachruecker };
  }

  const grund = nachruecker ? "nach dem Meldeschluss bestätigt, sofortige Zahlung" : "Rechnung anlegen und bestätigen";
  return planRechnung(eingabe, "rechnung_und_bestaetigung", grund, nachruecker);
}

function planRechnung(eingabe: EntscheidungsEingabe, aktion: "rechnung" | "rechnung_und_bestaetigung", grund: string, nachruecker: boolean): Plan {
  const { seminar, hatGebuehr, gebuehrWahl, jetzt, regeln } = eingabe;
  const vorschlag = hatGebuehr === false ? gebuehrWahl?.gebuehr : undefined;
  if (hatGebuehr === false && !vorschlag) return manuell(gebuehrWahl?.grund ?? "keine Gebühr zugeordnet, Rechnung nicht möglich", nachruecker);
  const ziel = zielTage(seminar, regeln, jetzt);
  return {
    aktion,
    grund: vorschlag ? `${grund}, ${gebuehrWahl?.grund}` : grund,
    ...(vorschlag ? { gebuehrVorschlag: vorschlag } : {}),
    ...(aktion === "rechnung_und_bestaetigung" ? { neuerStatus: STATUS_BESTAETIGT } : {}),
    ...(ziel !== undefined ? { zahlungsziel: ziel } : {}),
    nachruecker,
  };
}
