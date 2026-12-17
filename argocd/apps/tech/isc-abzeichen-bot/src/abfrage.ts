import { ValidationError, parseUrkundenQuery, type Urkunde } from "./basis.js";

export type AbnahmenQuery = { datum: string; poNummern: string[] };

export function heuteInBerlin(jetzt: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(jetzt);
}

function istKalendertag(datum: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return false;
  const zeit = new Date(`${datum}T00:00:00Z`);
  return !Number.isNaN(zeit.getTime()) && zeit.toISOString().slice(0, 10) === datum;
}

export function parseAbnahmenQuery(params: URLSearchParams, jetzt: Date = new Date()): AbnahmenQuery {
  const datum = params.get("datum")?.trim() || heuteInBerlin(jetzt);
  if (!istKalendertag(datum)) {
    throw new ValidationError("Ungültige Abfrage für /abnahmen", [`datum muss JJJJ-MM-TT sein: ${datum}`]);
  }
  const { poNummern } = parseUrkundenQuery(new URLSearchParams({ ausbildungen: params.get("ausbildungen") ?? "" }), jetzt);
  return { datum, poNummern };
}

export function abnahmenAm(urkunden: readonly Urkunde[], datum: string): Urkunde[] {
  return urkunden.filter((u) => u.pruefungAm === datum);
}
