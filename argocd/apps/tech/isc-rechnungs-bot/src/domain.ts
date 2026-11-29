import { addTage, tageZwischen, tagAlsText, type Jetzt, type Tag } from "./datum.js";

export const STATUS_BESTAETIGT = { id: "5", name: "Bestätigt durch Verwalter" } as const;
export const STATUS_ERINNERUNG = { id: "25", name: "Zahlungserinnerung" } as const;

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
};

export type SeminarDaten = {
  meldeschlussMinuten: number;
  beginn: Tag;
  zahlungsziel: number;
};

export type Rechnung = {
  nummer: string;
  datum: Tag;
  faellig: Tag;
  empfaenger: string;
  status: string;
};

export type HistorieEintrag = {
  minuten: number;
  tag: Tag;
  status: string;
};

export type Detail = {
  rechnungsNummern: string[];
  historie: HistorieEintrag[];
};

export type Regeln = {
  faelligVorBeginnTage: number | undefined;
  erinnerungNachTagen: number;
  mahnfristTage: number;
};

export type AktionArt = "rechnung_und_bestaetigung" | "bestaetigung" | "erinnerung" | "mahnung" | "keine" | "manuell";

export type Plan = {
  aktion: AktionArt;
  grund: string;
  rechnungAnlegen: boolean;
  status?: { id: string; name: string };
  zahlungsziel?: number;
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

export function brauchtDetail(teilnehmer: Teilnehmer): boolean {
  if (!istTeilnehmender(teilnehmer)) return false;
  if (teilnehmer.verwalter) return teilnehmer.rechnung && !teilnehmer.bezahlt;
  return teilnehmer.rechnung;
}

export function istTeilnehmender(teilnehmer: Teilnehmer): boolean {
  return teilnehmer.rolle === "Teilnehmender" && teilnehmer.status === "aktiv";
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
  return { aktion: "keine", grund, rechnungAnlegen: false, nachruecker };
}

function manuell(grund: string, nachruecker: boolean): Plan {
  return { aktion: "manuell", grund, rechnungAnlegen: false, nachruecker };
}

export type EntscheidungsEingabe = {
  seminar: SeminarDaten;
  teilnehmer: Teilnehmer;
  detail: Detail | undefined;
  rechnungen: Rechnung[];
  jetzt: Jetzt;
  regeln: Regeln;
};

function rechnungVon(detail: Detail | undefined, rechnungen: Rechnung[]): Rechnung | undefined {
  if (!detail) return undefined;
  return rechnungen.find((rechnung) => detail.rechnungsNummern.includes(rechnung.nummer));
}

function erinnerungen(detail: Detail): HistorieEintrag[] {
  return detail.historie.filter((eintrag) => eintrag.status === STATUS_ERINNERUNG.name).sort((a, b) => a.minuten - b.minuten);
}

export function entscheide(eingabe: EntscheidungsEingabe): Plan {
  const { seminar, teilnehmer, detail, rechnungen, jetzt, regeln } = eingabe;
  const nachruecker = istNachruecker(seminar, jetzt);

  if (teilnehmer.rolle !== "Teilnehmender") return keine(`Rolle ${teilnehmer.rolle || "unbekannt"} wird nicht abgerechnet`, nachruecker);
  if (teilnehmer.status !== "aktiv") return keine(`Status ${teilnehmer.status || "unbekannt"} ist nicht aktiv`, nachruecker);

  if (!teilnehmer.verwalter) return planBestaetigung(eingabe, nachruecker);

  if (teilnehmer.bezahlt) return keine("bereits bezahlt", nachruecker);
  if (!teilnehmer.rechnung) return manuell("bestätigt, aber ohne Rechnung", nachruecker);
  if (!detail) return manuell("Teilnehmerdetails nicht gelesen", nachruecker);

  const rechnung = rechnungVon(detail, rechnungen);
  if (!rechnung) return manuell("Rechnung des Teilnehmers nicht in der Rechnungsliste gefunden", nachruecker);
  if (rechnung.status === "bezahlt") return keine("Rechnung ist bezahlt", nachruecker);

  const bisherig = erinnerungen(detail);
  if (bisherig.length === 0) {
    const ab = addTage(rechnung.faellig, regeln.erinnerungNachTagen);
    if (tageZwischen(ab, jetzt.tag) >= 0) {
      return {
        aktion: "erinnerung",
        grund: `fällig seit ${tagAlsText(rechnung.faellig)}, noch keine Erinnerung`,
        rechnungAnlegen: false,
        status: STATUS_ERINNERUNG,
        nachruecker,
      };
    }
    return keine(`Zahlungsziel ${tagAlsText(rechnung.faellig)} noch nicht erreicht`, nachruecker);
  }
  if (bisherig.length === 1) {
    const erste = bisherig[0];
    if (!erste) return manuell("Erinnerung nicht lesbar", nachruecker);
    const ab = addTage(erste.tag, regeln.mahnfristTage);
    if (tageZwischen(ab, jetzt.tag) >= 0) {
      return {
        aktion: "mahnung",
        grund: `Erinnerung vom ${tagAlsText(erste.tag)}, ${regeln.mahnfristTage} Tage Frist abgelaufen`,
        rechnungAnlegen: false,
        status: STATUS_ERINNERUNG,
        nachruecker,
      };
    }
    return keine(`Mahnfrist nach Erinnerung vom ${tagAlsText(erste.tag)} läuft noch`, nachruecker);
  }
  return keine("Erinnerung und Mahnung bereits verschickt", nachruecker);
}

function planBestaetigung(eingabe: EntscheidungsEingabe, nachruecker: boolean): Plan {
  const { seminar, teilnehmer, detail, rechnungen, jetzt, regeln } = eingabe;
  const ziel = zielTage(seminar, regeln, jetzt);

  if (!teilnehmer.rechnung) {
    return {
      aktion: "rechnung_und_bestaetigung",
      grund: nachruecker ? "nach dem Meldeschluss bestätigt, sofortige Zahlung" : "Rechnung anlegen und bestätigen",
      rechnungAnlegen: true,
      status: STATUS_BESTAETIGT,
      ...(ziel !== undefined ? { zahlungsziel: ziel } : {}),
      nachruecker,
    };
  }

  if (nachruecker) {
    if (!detail) return manuell("Teilnehmerdetails nicht gelesen", nachruecker);
    const rechnung = rechnungVon(detail, rechnungen);
    if (!rechnung) return manuell("Rechnung existiert schon, ist aber nicht in der Rechnungsliste", nachruecker);
    if (tageZwischen(jetzt.tag, rechnung.faellig) > 0) {
      return manuell(
        `Rechnung existiert schon mit Fälligkeit ${tagAlsText(rechnung.faellig)}, sofortige Zahlung nicht mehr möglich`,
        nachruecker,
      );
    }
  }

  return {
    aktion: "bestaetigung",
    grund: "Rechnung vorhanden, Bestätigung fehlt",
    rechnungAnlegen: false,
    status: STATUS_BESTAETIGT,
    nachruecker,
  };
}
