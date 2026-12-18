export function ts(tag: string): string {
  return String(Date.UTC(Number(tag.slice(0, 4)), Number(tag.slice(5, 7)) - 1, Number(tag.slice(8, 10)), 17, 0, 0) / 1000);
}

function person(personUid: number, vorname: string, nachname: string, managerId: string | null, mitglied: boolean) {
  return { id: personUid * 10, personId: personUid, personUid, nachname, vorname, isActive: true, typ: 0, managerId, mitglied };
}

export const ID_ERIKA = "1002011000001";
export const ID_MAX = "1002011000002";
export const ID_MITGLIED = "1002011000003";
export const ID_DOPPELT = "1002011000004";
export const ID_LEER = "1002011000005";
export const ID_KEINER = "1002011000006";

export const MOCK_TEILNEHMER = [
  person(1, "Erika", "Beispiel", ID_ERIKA, false),
  person(1, "Erika", "Beispiel", ID_ERIKA, false),
  person(2, "Max", "Mustermann", ID_MAX, false),
  person(3, "Mia", "Mitglied", ID_MITGLIED, true),
  person(4, "Dora", "Doppelt", ID_DOPPELT, false),
  person(5, "Dirk", "Doppelt", ID_DOPPELT, false),
  person(6, "Leo", "Leer", ID_LEER, false),
  person(7, "Ohne", "Nummer", null, false),
];

function anw(status: string, ...tage: string[]): Record<string, { status: string; modifiedAt: string; modifiedBy: string }> {
  return Object.fromEntries(tage.map((tag) => [ts(tag), { status, modifiedAt: `${tag} 18:00:00`, modifiedBy: "Test" }]));
}

function beteiligter(personUid: number, vorname: string, nachname: string, anwesenheiten: unknown) {
  return { id: personUid * 10, personUid, vorname, nachname, typ: 0, gebDate: "2015-01-01", anwesenheiten };
}

export const MOCK_GRUPPEN = [
  {
    id: 1,
    gldid: 1,
    name: "Gruppe A",
    termine: [],
    teilnehmer: [
      beteiligter(1, "Erika", "Beispiel", { ...anw("A", "2026-12-10", "2026-12-03"), ...anw("E", "2026-12-15"), ...anw("A", "2026-01-08") }),
      beteiligter(2, "Max", "Mustermann", anw("A", "2026-12-10", "2026-12-03", "2026-11-26")),
      beteiligter(3, "Mia", "Mitglied", anw("A", "2026-12-10", "2026-12-03")),
      beteiligter(4, "Dora", "Doppelt", anw("A", "2026-12-10")),
      beteiligter(5, "Dirk", "Doppelt", anw("A", "2026-12-10")),
      beteiligter(6, "Leo", "Leer", []),
    ],
    trainer: [],
  },
  {
    id: 2,
    gldid: 1,
    name: "Gruppe B",
    termine: [],
    teilnehmer: [beteiligter(1, "Erika", "Beispiel", anw("A", "2026-12-10"))],
    trainer: [beteiligter(2, "Max", "Mustermann", anw("X", "2026-12-17"))],
  },
];
