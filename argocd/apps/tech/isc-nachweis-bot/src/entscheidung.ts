import { ValidationError } from "./basis.js";

export type Erkannt = { elearning: number; ersteHilfeDatum: string | null; gesundheit: boolean };
export type Anmeldung = Erkannt & { seminar: string; vorname: string; nachname: string };
export type Offen = { id: string; text: string };
export type Aktion = "wuerde_markieren" | "markiert" | "nicht_erkannt" | "nicht_erfuellt" | "von_hand" | "fehlgeschlagen";
export type Urteil = Offen & { aktion: Aktion; grund: string };

export const THEORIE_ZERTIFIKATE = 11;

const SEMINAR = /^\d{4}-[\p{L}\d-]{2,20}$/u;
const NAME = /^\p{L}[\p{L}\p{M} .'’-]{0,59}$/u;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ANMELDUNGEN = 20;

function alterAm(geburtsdatum: string, stichtag: string): number {
  const jahre = Number(stichtag.slice(0, 4)) - Number(geburtsdatum.slice(0, 4));
  return stichtag.slice(5) < geburtsdatum.slice(5) ? jahre - 1 : jahre;
}

function beurteileAlter(offen: Offen, geburtsdatum: string | null, kursbeginn: string): Urteil {
  const grenzen = (offen.text.match(/\b\d{1,2}\b/g) ?? []).map(Number);
  const von = (grund: string): Urteil => ({ ...offen, aktion: "von_hand", grund });
  if (!geburtsdatum || !DATUM.test(geburtsdatum)) return von("kein Geburtsdatum im ISC");
  if (grenzen.length === 0) return von("Altersgrenze nicht erkannt");
  const alter = alterAm(geburtsdatum, kursbeginn);
  const stand = `${alter} Jahre zum Kursbeginn`;
  if (alter >= Math.max(...grenzen)) return { ...offen, aktion: "wuerde_markieren", grund: stand };
  if (alter < Math.min(...grenzen)) return { ...offen, aktion: "nicht_erfuellt", grund: `${stand}, zu jung` };
  return von(`${stand}, reicht nur für die niedrigere Stufe`);
}

const deutsch = (datum: string): string => datum.split("-").reverse().join(".");

export function beurteile(offen: Offen, erkannt: Erkannt, kursbeginn: string, geburtsdatum: string | null = null): Urteil {
  const ja = (grund: string): Urteil => ({ ...offen, aktion: "wuerde_markieren", grund });
  const nein = (grund: string): Urteil => ({ ...offen, aktion: "nicht_erkannt", grund });
  if (/mindestalter/i.test(offen.text)) return beurteileAlter(offen, geburtsdatum, kursbeginn);
  if (/erste.?hilfe/i.test(offen.text)) {
    if (!erkannt.ersteHilfeDatum) return nein("kein Erste-Hilfe-Nachweis mit Datum erkannt");
    const grenze = `${Number(kursbeginn.slice(0, 4)) - 2}${kursbeginn.slice(4)}`;
    const vom = `Erste Hilfe vom ${deutsch(erkannt.ersteHilfeDatum)}`;
    return erkannt.ersteHilfeDatum >= grenze ? ja(vom) : nein(`${vom} ist zum Kursbeginn älter als 2 Jahre`);
  }
  if (/online.*(theorie|zertifikat)/i.test(offen.text)) {
    const stand = `${erkannt.elearning} von ${THEORIE_ZERTIFIKATE} Theorie-Zertifikaten erkannt`;
    return erkannt.elearning >= THEORIE_ZERTIFIKATE ? ja(stand) : nein(stand);
  }
  if (/tauglichkeit|selbsterkl/i.test(offen.text)) {
    return erkannt.gesundheit
      ? ja("Selbsterklärung oder ärztliche Bescheinigung erkannt")
      : nein("keine Selbsterklärung oder ärztliche Bescheinigung erkannt");
  }
  return { ...offen, aktion: "von_hand", grund: "wird nicht automatisch geprüft" };
}

export function validiereAnfrage(body: unknown): Anmeldung[] {
  const eingabe = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const fehler: string[] = [];
  if (Object.keys(eingabe).some((feld) => feld !== "anmeldungen")) fehler.push("Erlaubt ist nur anmeldungen");
  const roh = Array.isArray(eingabe.anmeldungen) ? eingabe.anmeldungen : [];
  if (roh.length < 1 || roh.length > MAX_ANMELDUNGEN) fehler.push(`anmeldungen muss 1 bis ${MAX_ANMELDUNGEN} Einträge haben`);
  const anmeldungen = roh.slice(0, MAX_ANMELDUNGEN).map((eintrag): Anmeldung => {
    const a = (eintrag ?? {}) as Record<string, unknown>;
    const datum = a.ersteHilfeDatum ?? null;
    const gueltig = datum === null || (typeof datum === "string" && DATUM.test(datum));
    const anmeldung = {
      seminar: String(a.seminar ?? "").trim(),
      vorname: String(a.vorname ?? "").trim(),
      nachname: String(a.nachname ?? "").trim(),
      elearning: Number(a.elearning),
      ersteHilfeDatum: gueltig ? (datum as string | null) : null,
      gesundheit: a.gesundheit === true,
    };
    if (!SEMINAR.test(anmeldung.seminar)) fehler.push("seminar muss eine Seminarnummer sein");
    if (!NAME.test(anmeldung.vorname) || !NAME.test(anmeldung.nachname)) fehler.push("vorname und nachname müssen Namen sein");
    if (!Number.isInteger(anmeldung.elearning) || anmeldung.elearning < 0) fehler.push("elearning muss eine Anzahl sein");
    if (!gueltig) fehler.push("ersteHilfeDatum muss JJJJ-MM-TT oder null sein");
    return anmeldung;
  });
  if (fehler.length > 0) throw new ValidationError("Ungültige Anfrage für /nachweise", [...new Set(fehler)]);
  return anmeldungen;
}
