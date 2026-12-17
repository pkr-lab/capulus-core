import { datum } from "./basis.js";

export type Pruefungsleistung = {
  beschreibung: string;
  typ: string;
  am: string;
  pruefer: string;
  bestanden: boolean;
};

export type Pruefungskarte = {
  ausgestelltAm: string;
  pruefer: string;
  prueferNummer: string;
  erfuellt: boolean;
  leistungen: Pruefungsleistung[];
};

export type Details = {
  geschlecht: string;
  strasse: string;
  plz: string;
  ort: string;
  land: string;
  status: string;
  lehrgangVon: string;
  lehrgangBis: string;
  lehrgangPlz: string;
  lehrgangOrt: string;
  bemerkung: string;
  pruefungskarten: Pruefungskarte[];
  dokumente: string[];
  historie: { am: string; aktion: string; app: string; benutzer: string }[];
};

type Roh = Record<string, unknown>;

function objekt(value: unknown): Roh {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Roh) : {};
}

function liste(value: unknown): Roh[] {
  return Array.isArray(value) ? value.map(objekt) : [];
}

function text(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function karte(roh: Roh): Pruefungskarte {
  const inhalt = objekt(roh.kartenDetails);
  return {
    ausgestelltAm: datum(roh.ausgestelltAm),
    pruefer: text(roh.pruefer) || text(inhalt.pruefer),
    prueferNummer: text(roh.prueferNummer) || text(inhalt.prueferNummer),
    erfuellt: roh.isPruefungErfuellt === true,
    leistungen: liste(inhalt.pruefungsleistungen).map((l) => ({
      beschreibung: text(l.beschreibung),
      typ: text(l.pruefungstyp),
      am: datum(l.pruefungszeit),
      pruefer: text(l.pruefer),
      bestanden: l.isBestanden === true,
    })),
  };
}

export function normalisiereDetails(raw: unknown): Details | null {
  const roh = objekt(raw);
  if (Object.keys(objekt(roh.person)).length === 0) return null;
  const person = objekt(roh.person);
  const adresse = objekt(person.adresse);
  const status = [roh.isAktiv === false ? "inaktiv" : "aktiv", roh.isBestaetigt === true ? "bestätigt" : "nicht bestätigt"];
  return {
    geschlecht: text(objekt(person.geschlecht).bezeichnung),
    strasse: text(adresse.strasse),
    plz: text(adresse.plz),
    ort: text(adresse.ort),
    land: text(adresse.land),
    status: status.join(", "),
    lehrgangVon: datum(roh.lehrgangVon),
    lehrgangBis: datum(roh.lehrgangBis),
    lehrgangPlz: text(roh.lehrgangPlz),
    lehrgangOrt: text(roh.lehrgangOrt),
    bemerkung: text(roh.bemerkung),
    pruefungskarten: liste(roh.pruefungskarten).map(karte),
    dokumente: Object.values(objekt(roh.dokumente)).flatMap((d) => liste(objekt(d).data).map((e) => text(e.name)).filter((n) => n !== "")),
    historie: liste(roh.historie).map((h) => ({
      am: text(h.createdAt),
      aktion: text(h.aktion),
      app: text(h.app),
      benutzer: text(h.user),
    })),
  };
}
