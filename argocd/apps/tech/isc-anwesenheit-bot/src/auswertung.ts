import { tageZurueck, type AnwesenheitenQuery } from "./abfrage.js";

export type Person = { personUid: number; vorname: string; nachname: string; managerId: string | null; mitglied: boolean };

export type Ergebnis =
  | { managerId: string; status: "nicht_gefunden" }
  | { managerId: string; status: "doppelt"; personen: number }
  | {
      managerId: string;
      status: "gefunden";
      personUid: number;
      vorname: string;
      nachname: string;
      mitglied: boolean;
      anwesend: number;
      letzterBesuch: string | null;
    };

export function datumInBerlin(sekunden: number): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(sekunden * 1000));
}

export function istObjekt(wert: unknown): wert is Record<string, unknown> {
  return typeof wert === "object" && wert !== null && !Array.isArray(wert);
}

export function normalisierePersonen(liste: unknown[]): Person[] {
  const personen: Person[] = [];
  for (const eintrag of liste) {
    if (!istObjekt(eintrag) || typeof eintrag.personUid !== "number") continue;
    const managerId = typeof eintrag.managerId === "string" && eintrag.managerId.trim() !== "" ? eintrag.managerId.trim() : null;
    personen.push({
      personUid: eintrag.personUid,
      vorname: typeof eintrag.vorname === "string" ? eintrag.vorname.trim() : "",
      nachname: typeof eintrag.nachname === "string" ? eintrag.nachname.trim() : "",
      managerId,
      mitglied: eintrag.mitglied === true,
    });
  }
  return personen;
}

export type NichtMitglied = { personUid: number; vorname: string; nachname: string; managerId: string };

export function nichtMitglieder(personen: readonly Person[], praefix: string): NichtMitglied[] {
  const mitglieder = new Set(personen.filter((p) => p.mitglied).map((p) => p.personUid));
  const treffer = new Map<number, NichtMitglied>();
  for (const { personUid, vorname, nachname, managerId } of personen) {
    if (mitglieder.has(personUid) || !managerId || !/^\d{13}$/.test(managerId) || !managerId.startsWith(praefix)) continue;
    treffer.set(personUid, { personUid, vorname, nachname, managerId });
  }
  return [...treffer.values()].sort((a, b) => a.managerId.localeCompare(b.managerId));
}

export function anwesenheitsTage(gruppen: unknown[], von: string, bis: string): Map<number, Set<string>> {
  const tage = new Map<number, Set<string>>();
  for (const gruppe of gruppen) {
    if (!istObjekt(gruppe)) continue;
    const beteiligte = [gruppe.teilnehmer, gruppe.trainer].flatMap((liste) => (Array.isArray(liste) ? liste : []));
    for (const person of beteiligte) {
      if (!istObjekt(person) || typeof person.personUid !== "number" || !istObjekt(person.anwesenheiten)) continue;
      for (const [start, eintrag] of Object.entries(person.anwesenheiten)) {
        if (!istObjekt(eintrag) || eintrag.status !== "A") continue;
        const sekunden = Number(start);
        if (!Number.isFinite(sekunden)) continue;
        const tag = datumInBerlin(sekunden);
        if (tag < von || tag > bis) continue;
        const menge = tage.get(person.personUid) ?? new Set<string>();
        menge.add(tag);
        tage.set(person.personUid, menge);
      }
    }
  }
  return tage;
}

export function auswerten(personen: readonly Person[], gruppen: unknown[], query: AnwesenheitenQuery): Ergebnis[] {
  const von = tageZurueck(query.heute, query.tage);
  const tage = anwesenheitsTage(gruppen, von, query.heute);
  return query.managerIds.map((managerId): Ergebnis => {
    const inhaber = new Map<number, Person[]>();
    for (const person of personen) {
      if (person.managerId === managerId) inhaber.set(person.personUid, [...(inhaber.get(person.personUid) ?? []), person]);
    }
    if (inhaber.size === 0) return { managerId, status: "nicht_gefunden" };
    if (inhaber.size > 1) return { managerId, status: "doppelt", personen: inhaber.size };
    const [eintraege] = [...inhaber.values()];
    const erster = eintraege?.[0];
    if (!eintraege || !erster) return { managerId, status: "nicht_gefunden" };
    const besuche = [...(tage.get(erster.personUid) ?? [])].sort();
    return {
      managerId,
      status: "gefunden",
      personUid: erster.personUid,
      vorname: erster.vorname,
      nachname: erster.nachname,
      mitglied: eintraege.some((e) => e.mitglied),
      anwesend: besuche.length,
      letzterBesuch: besuche.at(-1) ?? null,
    };
  });
}
