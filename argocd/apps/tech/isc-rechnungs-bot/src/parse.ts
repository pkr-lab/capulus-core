import { minutenVon, parseIsoTag, parseBeginn } from "./datum.js";
import type { SeminarDaten, Teilnehmer } from "./domain.js";
import type { SeminarListenEintrag } from "./seminare.js";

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
  gliederung: ["gld_bez", "Gliederung"],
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
      gliederung: text("gliederung"),
    };
  });
}

export function parseGesamtzeilen(fussText: string): number | undefined {
  const match = /von\s+(\d+)\s+Zeile/.exec(fussText);
  return match ? Number(match[1]) : undefined;
}

export function parseRechnungsNummern(text: string): string[] {
  return [...new Set(text.match(/\d{5,9}-SEMAPP-\d{4}-\d{2}-\d{3,}/g) ?? [])];
}

export function parseSeminarListe(text: string | undefined): SeminarListenEintrag[] | undefined {
  let roh: unknown;
  try {
    roh = JSON.parse(text ?? "");
  } catch {
    return undefined;
  }
  if (!Array.isArray(roh)) return undefined;
  const eintraege: SeminarListenEintrag[] = [];
  for (const zeile of roh as Record<string, unknown>[]) {
    const id = String(zeile?.id ?? "");
    const beginn = String(zeile?.start ?? "");
    const anmeldungen = Number(zeile?.anzahlTnAngemeldetExclWarteliste);
    if (!/^\d{1,12}$/.test(id) || !parseIsoTag(beginn) || !Number.isFinite(anmeldungen)) return undefined;
    eintraege.push({ id, beginn, anmeldungen, titel: normalisiere(String(zeile.titel ?? "")), status: String(zeile.status_text ?? ""), fachbereich: normalisiere(String(zeile.fachbereich ?? "")) });
  }
  return eintraege;
}
