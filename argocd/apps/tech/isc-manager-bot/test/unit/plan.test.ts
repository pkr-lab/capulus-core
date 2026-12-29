import { test } from "node:test";
import assert from "node:assert/strict";
import { IscBotError } from "../../src/basis.js";
import { planCreate, planUpdate } from "../../src/sync/plan.js";
import type { IscState, Target } from "../../src/sync/types.js";

const GLIEDERUNG = "Ortsgruppe Andernach e.V.";

const target: Target = {
  vorname: "Erika",
  nachname: "Musterfrau",
  gebdate: "1990-05-17",
  gender: "1",
  dlrgManagerId: "1002011000001",
  strasse: "Hauptstraße 1",
  plz: "56626",
  ort: "Andernach",
  land: "Deutschland",
  eintritt: "2026-12-01",
  festnetz: "02632 123456",
  contacts: [
    { type: "2", value: "+49 176 1234567" },
    { type: "3", value: "erika@example.org" },
  ],
  warnings: [],
};

function state(overrides: Partial<IscState> = {}): IscState {
  return {
    vorname: "Erika",
    nachname: "Musterfrau",
    gebdate: "1990-05-17",
    gender: "1",
    dlrgManagerId: "1002011000001",
    membership: { id: "7", nummer: "1002011000001", eintritt: "2026-12-01" },
    contacts: [
      { type: "2", value: "+49 176 1234567" },
      { type: "3", value: "ERIKA@example.org" },
    ],
    address: { locId: "5", strasse: "Hauptstraße 1", plz: "56626", ort: "Andernach", land: "Deutschland" },
    ...overrides,
  };
}

test("Plan: identische Daten ergeben keine Änderung", () => {
  const plan = planUpdate(state(), target, GLIEDERUNG);
  assert.deepEqual(plan.changes, []);
  assert.deepEqual(plan.grunddaten, {});
  assert.equal(plan.address.kind, "none");
  assert.deepEqual(plan.membership, { kind: "none" });
  assert.deepEqual(plan.contacts, []);
});

test("Plan: nur geänderte Felder, Diff mit Alt- und Neuwert", () => {
  const plan = planUpdate(state({ vorname: "Erik", ort: undefined, address: { locId: "5", strasse: "Hauptstraße 1", plz: "56626", ort: "Koblenz", land: "deutschland" } } as Partial<IscState>), target, GLIEDERUNG);
  assert.deepEqual(plan.changes, [
    { field: "vorname", old: "Erik", new: "Erika" },
    { field: "ort", old: "Koblenz", new: "Andernach" },
  ]);
  assert.deepEqual(plan.grunddaten, { vorname: "Erika" });
  assert.deepEqual(plan.address, { kind: "update", values: { strasse: "Hauptstraße 1", plz: "56626", ort: "Andernach", land: "deutschland" } });
});

test("Plan: leere SEWOBE-Felder überschreiben keine ISC-Werte", () => {
  const sparse: Target = { ...target, gender: undefined, strasse: undefined, plz: undefined, ort: undefined, land: undefined };
  const plan = planUpdate(state({ gender: "0", address: { locId: "5", strasse: "Alt 1", plz: "1", ort: "X", land: "Y" } }), sparse, GLIEDERUNG);
  assert.deepEqual(plan.changes, []);
});

test("Plan: Geschlecht wird nur bei gesetzter Anrede geändert", () => {
  assert.deepEqual(planUpdate(state({ gender: "0" }), target, GLIEDERUNG).grunddaten, { gender: "1" });
  assert.deepEqual(planUpdate(state({ gender: "" }), { ...target, gender: "2" }, GLIEDERUNG).changes, [
    { field: "geschlecht", old: "", new: "divers" },
  ]);
  assert.deepEqual(planUpdate(state({ gender: "0" }), { ...target, gender: undefined }, GLIEDERUNG).changes, []);
});

test("Plan: Id wird bei Namenstreffer ohne Id gesetzt", () => {
  const plan = planUpdate(state({ dlrgManagerId: "" }), target, GLIEDERUNG);
  assert.deepEqual(plan.changes, [{ field: "dlrgManagerId", old: "", new: "1002011000001" }]);
  assert.deepEqual(plan.grunddaten, { dlrgManagerId: "1002011000001" });
});

test("Plan: fehlende Mitgliedschaft wird mit Nummer und Eintritt ergänzt, vorhandene nicht doppelt", () => {
  const plan = planUpdate(state({ membership: undefined }), target, GLIEDERUNG);
  assert.deepEqual(plan.membership, { kind: "create", values: { nummer: "1002011000001", eintritt: "2026-12-01" } });
  assert.deepEqual(plan.changes, [
    { field: "mitgliedschaft", old: "", new: GLIEDERUNG },
    { field: "eintritt", old: "", new: "2026-12-01" },
  ]);
  assert.deepEqual(planUpdate(state(), target, GLIEDERUNG).membership, { kind: "none" });
});

test("Plan: vorhandene Mitgliedschaft ohne Nummer und Eintritt wird ergänzt", () => {
  const plan = planUpdate(state({ membership: { id: "7", nummer: "", eintritt: "" } }), target, GLIEDERUNG);
  assert.deepEqual(plan.membership, { kind: "update", values: { nummer: "1002011000001", eintritt: "2026-12-01" } });
  assert.deepEqual(plan.changes, [
    { field: "mitgliedschaftsnummer", old: "", new: "1002011000001" },
    { field: "eintritt", old: "", new: "2026-12-01" },
  ]);
});

test("Plan: fehlender Eintritt in SEWOBE überschreibt den Eintritt im ISC nicht", () => {
  const plan = planUpdate(state({ membership: { id: "7", nummer: "1002011000001", eintritt: "2026-05-01" } }), { ...target, eintritt: undefined }, GLIEDERUNG);
  assert.deepEqual(plan.membership, { kind: "none" });
});

test("Plan: fehlende und abweichende Kontakte werden auf den SEWOBE-Stand gebracht, leere SEWOBE-Felder ändern nichts", () => {
  const plan = planUpdate(state({ contacts: [{ type: "2", value: "0170 1" }, { type: "3", value: "alt@example.org" }] }), target, GLIEDERUNG);
  assert.deepEqual(plan.changes, [
    { field: "mobil", old: "0170 1", new: "+49 176 1234567" },
    { field: "email", old: "alt@example.org", new: "erika@example.org" },
  ]);
  assert.deepEqual(plan.contacts.map((c) => c.type), ["2", "3"]);
  assert.deepEqual(planUpdate(state({ contacts: [] }), { ...target, contacts: [], festnetz: undefined }, GLIEDERUNG).contacts, []);
});

test("Plan: ohne Handy im ISC und in SEWOBE wird die Festnetznummer als Handy eingetragen", () => {
  const noMobil: Target = { ...target, contacts: [{ type: "3", value: "erika@example.org" }] };
  const plan = planUpdate(state({ contacts: [{ type: "3", value: "erika@example.org" }] }), noMobil, GLIEDERUNG);
  assert.deepEqual(plan.changes, [{ field: "mobil", old: "", new: "02632 123456" }]);
  assert.deepEqual(plan.contacts, [{ type: "2", value: "02632 123456" }]);
});

test("Plan: die Festnetznummer ersetzt kein vorhandenes Handy und nicht das Mobil aus SEWOBE", () => {
  const noMobil: Target = { ...target, contacts: [{ type: "3", value: "erika@example.org" }] };
  const hasHandy = planUpdate(state({ contacts: [{ type: "2", value: "0170 1" }, { type: "3", value: "erika@example.org" }] }), noMobil, GLIEDERUNG);
  assert.deepEqual(hasHandy.contacts, []);
  const sewobeMobil = planUpdate(state({ contacts: [{ type: "3", value: "erika@example.org" }] }), target, GLIEDERUNG);
  assert.deepEqual(sewobeMobil.contacts, [{ type: "2", value: "+49 176 1234567" }]);
});

test("Plan: ohne vorhandene Adresse wird eine angelegt, nur wenn SEWOBE Adressdaten liefert", () => {
  const created = planUpdate(state({ address: undefined }), target, GLIEDERUNG);
  assert.equal(created.address.kind, "create");
  assert.equal(created.changes.length, 4);
  const none = planUpdate(state({ address: undefined }), { ...target, strasse: undefined, plz: undefined, ort: undefined, land: undefined }, GLIEDERUNG);
  assert.equal(none.address.kind, "none");
});

test("Plan: Telefonnummern mit anderer Gruppierung gelten als gleich, andere Nummern werden überschrieben", () => {
  const same = planUpdate(state({ contacts: [{ type: "2", value: "+49 17 61234567" }, { type: "3", value: "erika@example.org" }] }), target, GLIEDERUNG);
  assert.deepEqual(same.contacts, []);
  const other = planUpdate(state({ contacts: [{ type: "2", value: "+49 170 9999999" }, { type: "3", value: "erika@example.org" }] }), target, GLIEDERUNG);
  assert.deepEqual(other.changes, [{ field: "mobil", old: "+49 170 9999999", new: "+49 176 1234567" }]);
});

test("Plan: Neuanlage enthält alle Felder und die Mitgliedschaft", () => {
  const plan = planCreate(target, GLIEDERUNG);
  assert.deepEqual(
    plan.changes.map((c) => c.field),
    ["vorname", "nachname", "geburtsdatum", "geschlecht", "dlrgManagerId", "strasse", "plz", "ort", "land", "mobil", "email", "mitgliedschaft", "eintritt"],
  );
  assert.equal(plan.membership.kind, "create");
  assert.equal(plan.contacts.length, 2);
  assert.equal(plan.address.kind, "create");
});

test("Plan: Neuanlage ohne Geschlecht bricht mit GESCHLECHT_FEHLT ab", () => {
  assert.throws(
    () => planCreate({ ...target, gender: undefined }, GLIEDERUNG),
    (error: unknown) => error instanceof IscBotError && error.code === "GESCHLECHT_FEHLT",
  );
});
