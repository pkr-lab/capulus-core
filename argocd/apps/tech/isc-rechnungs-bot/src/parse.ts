import { parseDeTag, parseDeZeitpunkt, minutenVon, parseIsoTag, parseBeginn } from "./datum.js";
import type { HistorieEintrag, Rechnung, SeminarDaten, Teilnehmer } from "./domain.js";

export type RohZelle = { t: string; f: string | null };
export type RohZeile = { anmNr: string; zellen: RohZelle[] };

export type RohSeminar = {
  meldeDatum: string;
  meldeZeit: string;
  zahlungsziel: string;
  kopfText: string;
};

const SPALTEN = {
  nachname: ["nachname", "Nachname"],
  vorname: ["vorname", "Vorname"],
  rolle: ["rolle_bez", "Rolle"],
  status: ["status", "Status"],
  bestaetigtTn: ["bestaetigtTn", "Bestätigt Tn"],
  rechnung: ["hasRechnung", "Rechnung"],
  verwalter: ["bestaetigtVerwalter", "Verwalter"],
  bezahlt: ["bezahlt", "Bezahlt"],
} as const;

const RECHNUNGS_SPALTEN = {
  nummer: ["rechnungsnummer", "Rech.Nr"],
  datum: ["datum", "Rechnungsdatum"],
  faellig: ["faelligkeit", "Fällig"],
  empfaenger: ["empfaenger", "Empfänger"],
  status: ["rechnung_status_text", "Status"],
} as const;

export function normalisiere(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function spaltenIndex(kopf: string[], bezeichnung: string, feld?: string, felder: string[] = []): number {
  const nachFeld = feld === undefined ? -1 : felder.indexOf(feld);
  if (nachFeld >= 0) return nachFeld;
  const klein = (wert: string): string => normalisiere(wert).toLocaleLowerCase("de-DE");
  const ziel = klein(bezeichnung);
  return kopf.findIndex((eintrag) => {
    const text = klein(eintrag);
    return text === ziel || text.startsWith(`${ziel} `);
  });
}

function istJa(zelle: RohZelle | undefined): boolean {
  if (!zelle) return false;
  const wert = normalisiere(zelle.f ?? zelle.t).toLocaleLowerCase("de-DE");
  return wert === "ja";
}

export function parseSeminar(roh: RohSeminar): SeminarDaten | undefined {
  const tag = parseIsoTag(roh.meldeDatum);
  const zeit = /^(\d{1,2}):(\d{2})/.exec(roh.meldeZeit.trim());
  const beginn = parseBeginn(roh.kopfText);
  const ziel = Number(roh.zahlungsziel);
  if (!tag || !beginn || !Number.isInteger(ziel) || ziel < 0) return undefined;
  const stunde = zeit ? Number(zeit[1]) : 0;
  const minute = zeit ? Number(zeit[2]) : 0;
  return { meldeschlussMinuten: minutenVon(tag, stunde, minute), beginn, zahlungsziel: ziel };
}

export function parseTeilnehmer(kopf: string[], zeilen: RohZeile[], felder: string[] = []): Teilnehmer[] | undefined {
  const index = Object.fromEntries(Object.entries(SPALTEN).map(([schluessel, [feld, name]]) => [schluessel, spaltenIndex(kopf, name, feld, felder)])) as Record<
    keyof typeof SPALTEN,
    number
  >;
  if (Object.values(index).some((wert) => wert < 0)) return undefined;
  return zeilen.map((zeile) => {
    const text = (spalte: keyof typeof SPALTEN): string => normalisiere(zeile.zellen[index[spalte]]?.t ?? "");
    const flag = (spalte: keyof typeof SPALTEN): boolean => istJa(zeile.zellen[index[spalte]]);
    return {
      anmNr: zeile.anmNr,
      nachname: text("nachname"),
      vorname: text("vorname"),
      rolle: text("rolle"),
      status: text("status"),
      bestaetigtTn: flag("bestaetigtTn"),
      rechnung: flag("rechnung"),
      verwalter: flag("verwalter"),
      bezahlt: flag("bezahlt"),
    };
  });
}

export function parseGesamtzeilen(fussText: string): number | undefined {
  const match = /von\s+(\d+)\s+Zeile/.exec(fussText);
  return match ? Number(match[1]) : undefined;
}

export function parseHistorie(zeilen: string[][]): HistorieEintrag[] {
  const ergebnis: HistorieEintrag[] = [];
  for (const zeile of zeilen) {
    const zeitpunkt = parseDeZeitpunkt(zeile[0] ?? "");
    const status = normalisiere(zeile[1] ?? "");
    if (zeitpunkt && status) ergebnis.push({ minuten: zeitpunkt.minuten, tag: zeitpunkt.tag, status });
  }
  return ergebnis;
}

export function parseRechnungsNummern(text: string): string[] {
  return [...new Set(text.match(/\d{5,9}-SEMAPP-\d{4}-\d{2}-\d{3,}/g) ?? [])];
}

export function parseRechnungsZeilen(kopf: string[], zeilen: string[][], felder: string[] = []): Rechnung[] {
  const nummer = spaltenIndex(kopf, RECHNUNGS_SPALTEN.nummer[1], RECHNUNGS_SPALTEN.nummer[0], felder);
  const datum = spaltenIndex(kopf, RECHNUNGS_SPALTEN.datum[1], RECHNUNGS_SPALTEN.datum[0], felder);
  const faellig = spaltenIndex(kopf, RECHNUNGS_SPALTEN.faellig[1], RECHNUNGS_SPALTEN.faellig[0], felder);
  const empfaenger = spaltenIndex(kopf, RECHNUNGS_SPALTEN.empfaenger[1], RECHNUNGS_SPALTEN.empfaenger[0], felder);
  const status = spaltenIndex(kopf, RECHNUNGS_SPALTEN.status[1], RECHNUNGS_SPALTEN.status[0], felder);
  if ([nummer, datum, faellig, empfaenger, status].some((wert) => wert < 0)) return [];
  const ergebnis: Rechnung[] = [];
  for (const zeile of zeilen) {
    const rechnungsdatum = parseDeTag(zeile[datum] ?? "");
    const faelligTag = parseDeTag(zeile[faellig] ?? "");
    const rechnungsnummer = normalisiere(zeile[nummer] ?? "");
    if (!rechnungsdatum || !faelligTag || !rechnungsnummer) continue;
    ergebnis.push({
      nummer: rechnungsnummer,
      datum: rechnungsdatum,
      faellig: faelligTag,
      empfaenger: normalisiere(zeile[empfaenger] ?? ""),
      status: normalisiere(zeile[status] ?? "").toLocaleLowerCase("de-DE"),
    });
  }
  return ergebnis;
}
