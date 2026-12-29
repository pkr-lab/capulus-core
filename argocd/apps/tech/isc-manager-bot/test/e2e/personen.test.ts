import { test, before } from "node:test";
import assert from "node:assert/strict";
import { browserAvailable } from "../fixtures/browser.js";
import { withMocks } from "../fixtures/harness.js";
import { membership, person } from "../fixtures/mock-isc.js";
import type { ParsedNewPersons, NewPerson } from "../../src/validation.js";

const RUN_TIMEOUT = 180_000;

let chromiumReady = true;
before(async () => {
  chromiumReady = await browserAvailable();
});

const kind = (overrides: Partial<NewPerson> = {}): NewPerson => ({
  vorname: "Erika",
  nachname: "Musterfrau",
  geburtsdatum: "2018-05-17",
  geschlecht: "weiblich",
  strasse: "",
  plz: "",
  ort: "",
  land: "",
  mobil: "",
  email: "",
  trainingsgruppe: "",
  ...overrides,
});

const request = (personen: NewPerson[], dryRun = false): ParsedNewPersons => ({ personen, dryRun });

const e2e = (name: string, fn: () => Promise<void>): void => {
  test(name, { timeout: RUN_TIMEOUT }, async (t) => {
    if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
    await fn();
  });
};

e2e("Dry-Run: meldet die geplante Nummer und schreibt nichts", async () => {
  await withMocks({}, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind()], true));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.ergebnisse[0]?.status, "geplant");
    assert.equal(result.ergebnisse[0]?.nummer, "1002011000001");
    assert.equal(isc.persons.length, 0);
    assert.equal(isc.writes.length, 0);
    assert.equal(isc.logouts(), 1);
  });
});

e2e("Anlegen: Person bekommt die kleinste freie Nummer in DLRG-Manager-ID", async () => {
  const taken = [
    person({ uid: 1, vorname: "Anna", gebDate: "2000-01-01", dlrgManagerId: "1002011000001" }),
    person({ uid: 2, vorname: "Berta", gebDate: "2000-01-02", dlrgManagerId: "1002011000003" }),
    person({ uid: 3, vorname: "Carla", gebDate: "2000-01-03", dlrgManagerId: "1002011700001" }),
  ];
  await withMocks({ persons: taken }, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind(), kind({ vorname: "Max", nachname: "Mustermann", geschlecht: "männlich" })]));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(result.ergebnisse.map((entry) => [entry.status, entry.nummer]), [
      ["angelegt", "1002011000002"],
      ["angelegt", "1002011000004"],
    ]);
    assert.equal(isc.persons.length, 5);
    const stored = isc.persons.find((entry) => entry.vorname === "Max");
    assert.equal(stored?.dlrgManagerId, "1002011000004");
    assert.equal(stored?.gender, "0");
    assert.equal(stored?.gebDate, "2018-05-17");
  });
});

e2e("Anlegen: Adresse und Kontakte kommen mit", async () => {
  await withMocks({}, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind({ strasse: "Hauptstraße 1", plz: "56626", ort: "Andernach", land: "Deutschland", email: "eltern@example.org" })]));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.ergebnisse[0]?.status, "angelegt");
    const stored = isc.persons[0];
    assert.equal(stored?.addresses[0]?.strasse, "Hauptstraße 1");
    assert.deepEqual(stored?.contacts, [{ type: "3", value: "eltern@example.org" }]);
  });
});

e2e("Vorhandene Person (Name und Geburtsdatum) wird nicht doppelt angelegt", async () => {
  const existing = person({ vorname: "Erika", name: "Musterfrau", gebDate: "2018-05-17", dlrgManagerId: "1002011000005", memberships: [membership()] });
  await withMocks({ persons: [existing] }, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind()]));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(result.ergebnisse.map((entry) => [entry.status, entry.nummer]), [["vorhanden", "1002011000005"]]);
    assert.equal(isc.persons.length, 1);
    assert.equal(isc.writes.length, 0);
  });
});

e2e("Gleiche Person zweimal in einer Datei: zweite Zeile ist vorhanden", async () => {
  await withMocks({}, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind(), kind()]));
    assert.deepEqual(result.ergebnisse.map((entry) => entry.status), ["angelegt", "vorhanden"]);
    assert.equal(isc.persons.length, 1);
  });
});

e2e("Bereich voll: Person wird nicht angelegt, KEINE_NUMMER_FREI", async () => {
  const taken = Array.from({ length: 20 }, (_, index) =>
    person({ uid: index + 1, vorname: `P${index}`, gebDate: "2000-01-01", dlrgManagerId: `1002011${String(index + 1).padStart(6, "0")}` }),
  );
  await withMocks({ persons: taken }, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind()]));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.ergebnisse[0]?.status, "fehler");
    assert.equal(result.ergebnisse[0]?.errorCode, "KEINE_NUMMER_FREI");
    assert.equal(isc.persons.length, 20);
  });
});

e2e("Ohne Geschlecht: Fehler für diese Person, die nächste wird angelegt", async () => {
  await withMocks({}, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind({ geschlecht: undefined }), kind({ vorname: "Max", nachname: "Mustermann", geschlecht: "männlich" })]));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.ergebnisse[0]?.errorCode, "GESCHLECHT_FEHLT");
    assert.equal(result.ergebnisse[1]?.status, "angelegt");
    assert.equal(isc.persons.length, 1);
  });
});

e2e("Login-Fehler: ok false, nichts angelegt", async () => {
  await withMocks({ failLogin: true }, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind()]));
    assert.equal(result.ok, false);
    assert.equal(result.errorCode, "LOGIN_FAILED");
    assert.equal(isc.persons.length, 0);
  });
});

const GRUPPEN = [
  { id: 27818, name: "Gruppe 1 St.1" },
  { id: 27819, name: "Gruppe 1 St.2" },
];

e2e("Trainingsgruppe: Person wird nach dem Anlegen in die Gruppe eingetragen", async () => {
  await withMocks({ gruppen: GRUPPEN }, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind({ trainingsgruppe: "gruppe 1 st.1" })]));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(result.ergebnisse.map((entry) => [entry.status, entry.nummer, entry.gruppe]), [["angelegt", "1002011000001", "Gruppe 1 St.1"]]);
    assert.deepEqual(isc.teilnehmer, [{ gruppenId: 27818, personUid: isc.persons[0]?.uid }]);
  });
});

e2e("Trainingsgruppe über die Gruppen-ID", async () => {
  await withMocks({ gruppen: GRUPPEN }, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind({ trainingsgruppe: "27819" })]));
    assert.equal(result.ergebnisse[0]?.gruppe, "Gruppe 1 St.2");
    assert.equal(isc.teilnehmer[0]?.gruppenId, 27819);
  });
});

e2e("Dry-Run mit Gruppe: meldet Nummer und Gruppe, schreibt nichts", async () => {
  await withMocks({ gruppen: GRUPPEN }, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind({ trainingsgruppe: "Gruppe 1 St.2" })], true));
    assert.deepEqual(result.ergebnisse.map((entry) => [entry.status, entry.nummer, entry.gruppe]), [["geplant", "1002011000001", "Gruppe 1 St.2"]]);
    assert.equal(isc.persons.length, 0);
    assert.equal(isc.teilnehmer.length, 0);
  });
});

e2e("Unbekannte Gruppe: Person wird nicht angelegt, Nummer bleibt frei für die nächste", async () => {
  await withMocks({ gruppen: GRUPPEN }, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind({ trainingsgruppe: "Gibt es nicht" }), kind({ vorname: "Max", nachname: "Mustermann", geschlecht: "männlich", trainingsgruppe: "Gruppe 1 St.1" })]));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.ergebnisse[0]?.status, "fehler");
    assert.equal(result.ergebnisse[0]?.errorCode, "GRUPPE_UNBEKANNT");
    assert.deepEqual([result.ergebnisse[1]?.status, result.ergebnisse[1]?.nummer], ["angelegt", "1002011000001"]);
    assert.equal(isc.persons.length, 1);
  });
});

e2e("Gruppe konnte nicht gesetzt werden: Person ist angelegt, Status teilweise", async () => {
  await withMocks({ gruppen: GRUPPEN, failAddTeilnehmer: true }, {}, {}, async ({ isc, runner }) => {
    const result = await runner.newPersons(request([kind({ trainingsgruppe: "Gruppe 1 St.1" })]));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual([result.ergebnisse[0]?.status, result.ergebnisse[0]?.nummer, result.ergebnisse[0]?.errorCode], ["teilweise", "1002011000001", "GRUPPE_FEHLGESCHLAGEN"]);
    assert.equal(isc.persons.length, 1);
  });
});

e2e("Gruppe scheinbar gesetzt, aber Person fehlt in der Liste: Status teilweise", async () => {
  await withMocks({ gruppen: GRUPPEN, silentAddTeilnehmer: true }, {}, {}, async ({ runner }) => {
    const result = await runner.newPersons(request([kind({ trainingsgruppe: "Gruppe 1 St.1" })]));
    assert.equal(result.ergebnisse[0]?.status, "teilweise");
    assert.equal(result.ergebnisse[0]?.errorCode, "GRUPPE_FEHLGESCHLAGEN");
  });
});

e2e("Vorhandene Person ohne Nummer bekommt nur die Nummer, im Testlauf nichts", async () => {
  const existing = person({ vorname: "Erika", name: "Musterfrau", gebDate: "2018-05-17", dlrgManagerId: "" });
  await withMocks({ persons: [existing] }, {}, {}, async ({ isc, runner }) => {
    const probe = await runner.newPersons(request([kind()], true));
    assert.deepEqual(probe.ergebnisse.map((e) => [e.status, e.vorhanden, e.nummer]), [["geplant", true, "1002011000001"]], JSON.stringify(probe));
    assert.equal(isc.writes.length, 0);
    const result = await runner.newPersons(request([kind({ strasse: "Andere Straße 1", plz: "56626", ort: "Andernach", land: "Deutschland" })]));
    assert.deepEqual(result.ergebnisse.map((e) => [e.status, e.nummer]), [["ergaenzt", "1002011000001"]], JSON.stringify(result));
    assert.equal(isc.persons.length, 1);
    assert.equal(isc.persons[0]?.dlrgManagerId, "1002011000001");
    assert.equal(isc.persons[0]?.addresses.length, existing.addresses.length);
  });
});
