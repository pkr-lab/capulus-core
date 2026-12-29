import { ValidationError } from "./basis.js";
import { datumInBerlin, istObjekt, normalisierePersonen } from "./auswertung.js";
import { heuteInBerlin } from "./abfrage.js";

const MAX_ZUORDNUNGEN = 20;

export type JahresendeQuery = { monate: number; ohnePraefix: string; kartei: string; heute: string };

export type Zuordnung = { teilnehmerId: number; gruppenId: number; gruppe: string };

export type JahresPerson = {
  personUid: number;
  vorname: string;
  nachname: string;
  managerId: string | null;
  zuordnungen: Zuordnung[];
};

export type Jahresende = {
  stichtag: string;
  datenAb: string | null;
  ausreichend: boolean;
  karteiGruppe: { id: number; name: string };
  mitglieder: JahresPerson[];
  abwesend: (JahresPerson & { letzterBesuch: string | null })[];
  ohneEintrag: JahresPerson[];
};

export type AenderungQuery = {
  aktion: "entfernen" | "verschieben";
  zielGruppenId: number | undefined;
  zuordnungen: { personUid: number; teilnehmerId: number; gruppenId: number }[];
  dryRun: boolean;
};

function objekt(body: unknown): Record<string, unknown> {
  return istObjekt(body) ? body : {};
}

function positiv(wert: unknown): wert is number {
  return typeof wert === "number" && Number.isSafeInteger(wert) && wert > 0;
}

export function parseJahresendeQuery(body: unknown, jetzt: Date = new Date()): JahresendeQuery {
  const eingabe = objekt(body);
  const fehler: string[] = [];
  const monate = eingabe.monate ?? 5;
  if (typeof monate !== "number" || !Number.isInteger(monate) || monate < 1 || monate > 24) fehler.push("monate muss eine ganze Zahl von 1 bis 24 sein");
  const ohnePraefix = eingabe.ohnePraefix;
  if (typeof ohnePraefix !== "string" || !/^\d{7,12}$/.test(ohnePraefix)) fehler.push("ohnePraefix muss aus 7 bis 12 Ziffern bestehen");
  const kartei = typeof eingabe.kartei === "string" ? eingabe.kartei.trim() : "";
  if (kartei === "") fehler.push("kartei muss der Name der Gruppe für Karteileichen sein");
  const heute = eingabe.heute ?? heuteInBerlin(jetzt);
  if (typeof heute !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(heute)) fehler.push("heute muss JJJJ-MM-TT sein");
  if (fehler.length > 0) throw new ValidationError("Ungültige Abfrage für /jahresende", fehler);
  return { monate: monate as number, ohnePraefix: ohnePraefix as string, kartei, heute: heute as string };
}

export function parseAenderungQuery(body: unknown): AenderungQuery {
  const eingabe = objekt(body);
  const fehler: string[] = [];
  const aktion = eingabe.aktion;
  if (aktion !== "entfernen" && aktion !== "verschieben") fehler.push("aktion muss entfernen oder verschieben sein");
  const ziel = eingabe.zielGruppenId;
  if (aktion === "verschieben" && !positiv(ziel)) fehler.push("zielGruppenId muss eine positive ganze Zahl sein");
  const dryRun = eingabe.dryRun ?? true;
  if (typeof dryRun !== "boolean") fehler.push("dryRun muss true oder false sein");
  const roh = eingabe.zuordnungen;
  const gueltig =
    Array.isArray(roh) &&
    roh.length > 0 &&
    roh.length <= MAX_ZUORDNUNGEN &&
    roh.every((z) => istObjekt(z) && positiv(z.personUid) && positiv(z.teilnehmerId) && positiv(z.gruppenId));
  if (!gueltig) fehler.push(`zuordnungen muss 1 bis ${MAX_ZUORDNUNGEN} Einträge mit personUid, teilnehmerId und gruppenId haben`);
  if (fehler.length > 0) throw new ValidationError("Ungültige Abfrage für /gruppen/aendern", fehler);
  return {
    aktion: aktion as AenderungQuery["aktion"],
    zielGruppenId: positiv(ziel) ? ziel : undefined,
    zuordnungen: (roh as AenderungQuery["zuordnungen"]).map(({ personUid, teilnehmerId, gruppenId }) => ({ personUid, teilnehmerId, gruppenId })),
    dryRun: dryRun as boolean,
  };
}

export function zuordnungenVon(teilnehmer: unknown[]): { personUid: number; teilnehmerId: number; gruppenId: number }[] {
  return teilnehmer.flatMap((eintrag) =>
    istObjekt(eintrag) && positiv(eintrag.personUid) && positiv(eintrag.id) && positiv(eintrag.trainingsgruppenId)
      ? [{ personUid: eintrag.personUid, teilnehmerId: eintrag.id, gruppenId: eintrag.trainingsgruppenId }]
      : [],
  );
}

export function monateZurueck(datum: string, monate: number): string {
  const [jahr, monat, tag] = datum.split("-").map(Number) as [number, number, number];
  const letzter = new Date(Date.UTC(jahr, monat - monate, 0)).getUTCDate();
  return new Date(Date.UTC(jahr, monat - 1 - monate, Math.min(tag, letzter))).toISOString().slice(0, 10);
}

export function jahresende(teilnehmer: unknown[], gruppen: unknown[], query: JahresendeQuery): Jahresende | { fehler: string } {
  const kartei = gruppen.find((g) => istObjekt(g) && typeof g.name === "string" && g.name.trim() === query.kartei);
  if (!istObjekt(kartei) || !positiv(kartei.id)) return { fehler: `Gruppe „${query.kartei}“ nicht gefunden` };
  const namen = new Map(gruppen.flatMap((g) => (istObjekt(g) && positiv(g.id) ? [[g.id, String(g.name ?? "").trim()] as const] : [])));

  const stichtag = monateZurueck(query.heute, query.monate);
  const trainer = new Set<number>();
  const vorher = new Set<number>();
  const besuche = new Map<number, string>();
  let datenAb: string | null = null;
  for (const gruppe of gruppen) {
    if (!istObjekt(gruppe)) continue;
    for (const liste of ["teilnehmer", "trainer"] as const) {
      const beteiligte = gruppe[liste];
      for (const person of Array.isArray(beteiligte) ? beteiligte : []) {
        if (!istObjekt(person) || !positiv(person.personUid)) continue;
        if (liste === "trainer") trainer.add(person.personUid);
        for (const [start, eintrag] of Object.entries(istObjekt(person.anwesenheiten) ? person.anwesenheiten : {})) {
          const sekunden = Number(start);
          if (!istObjekt(eintrag) || !Number.isFinite(sekunden)) continue;
          const tag = datumInBerlin(sekunden);
          if (tag > query.heute) continue;
          if (datenAb === null || tag < datenAb) datenAb = tag;
          if (tag < stichtag) vorher.add(person.personUid);
          if (eintrag.status === "A" && tag > (besuche.get(person.personUid) ?? "")) besuche.set(person.personUid, tag);
        }
      }
    }
  }
  const ausreichend = datenAb !== null && datenAb < stichtag;

  const personen = new Map<number, JahresPerson & { mitglied: boolean }>();
  for (const eintrag of teilnehmer) {
    const [person] = normalisierePersonen([eintrag]);
    const [zuordnung] = zuordnungenVon([eintrag]);
    if (!person || !zuordnung) continue;
    const { personUid, vorname, nachname, managerId } = person;
    const bisher = personen.get(personUid) ?? { personUid, vorname, nachname, managerId, mitglied: false, zuordnungen: [] };
    bisher.mitglied ||= person.mitglied;
    bisher.zuordnungen.push({ teilnehmerId: zuordnung.teilnehmerId, gruppenId: zuordnung.gruppenId, gruppe: namen.get(zuordnung.gruppenId) ?? "" });
    personen.set(personUid, bisher);
  }

  const ergebnis: Jahresende = {
    stichtag,
    datenAb,
    ausreichend,
    karteiGruppe: { id: kartei.id, name: query.kartei },
    mitglieder: [],
    abwesend: [],
    ohneEintrag: [],
  };
  const sortiert = [...personen.values()].sort((a, b) => a.nachname.localeCompare(b.nachname, "de") || a.vorname.localeCompare(b.vorname, "de"));
  for (const { mitglied, ...person } of sortiert) {
    if (person.managerId?.startsWith(query.ohnePraefix)) continue;
    if (mitglied) ergebnis.mitglieder.push(person);
    if (!ausreichend || trainer.has(person.personUid)) continue;
    if (person.zuordnungen.some((z) => z.gruppenId === kartei.id)) continue;
    const letzter = besuche.get(person.personUid) ?? null;
    if (letzter !== null && letzter >= stichtag) continue;
    if (vorher.has(person.personUid)) ergebnis.abwesend.push({ ...person, letzterBesuch: letzter });
    else ergebnis.ohneEintrag.push(person);
  }
  return ergebnis;
}
