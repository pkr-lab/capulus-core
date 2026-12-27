import { test } from "node:test";
import assert from "node:assert/strict";
import { IscBotError } from "../../src/basis.js";
import { resolveGroup } from "../../src/isc/training.js";
import { nextFreeNumber, planNewPerson, toNewTarget } from "../../src/sync/neu.js";
import { MAX_NEW_PERSONS, validateNewPersonsRequest, type NewPerson } from "../../src/validation.js";

const PREFIX = "1002011";

const erika: NewPerson = {
  vorname: "Erika",
  nachname: "Musterfrau",
  geburtsdatum: "2018-05-17",
  geschlecht: "weiblich",
  strasse: "Hauptstraße 1",
  plz: "56626",
  ort: "Andernach",
  land: "Deutschland",
  mobil: "0176 1234567",
  email: "eltern@example.org",
  trainingsgruppe: "",
};

test("nextFreeNumber: nimmt die kleinste freie Nummer", () => {
  assert.equal(nextFreeNumber(new Set(), PREFIX, 1, 20), "1002011000001");
  assert.equal(nextFreeNumber(new Set(["1002011000001", "1002011000002", "1002011000004"]), PREFIX, 1, 20), "1002011000003");
});

test("nextFreeNumber: Nummern außerhalb des Bereichs zählen nicht", () => {
  assert.equal(nextFreeNumber(new Set(["1002011700001", "1002011000021"]), PREFIX, 1, 20), "1002011000001");
});

test("nextFreeNumber: voller Bereich liefert KEINE_NUMMER_FREI", () => {
  const used = new Set(Array.from({ length: 20 }, (_, index) => `${PREFIX}${String(index + 1).padStart(6, "0")}`));
  assert.throws(
    () => nextFreeNumber(used, PREFIX, 1, 20),
    (error: unknown) => error instanceof IscBotError && error.code === "KEINE_NUMMER_FREI",
  );
});

test("toNewTarget: übernimmt Nummer, Geschlecht, Adresse und Kontakte", () => {
  const target = toNewTarget(erika, "1002011000011");
  assert.equal(target.dlrgManagerId, "1002011000011");
  assert.equal(target.gebdate, "2018-05-17");
  assert.equal(target.gender, "1");
  assert.equal(target.strasse, "Hauptstraße 1");
  assert.deepEqual(target.contacts, [
    { type: "2", value: "0176 1234567" },
    { type: "3", value: "eltern@example.org" },
  ]);
});

test("planNewPerson: legt keine Mitgliedschaft an", () => {
  const plan = planNewPerson(toNewTarget(erika, "1002011000011"), "Ortsgruppe Andernach e.V.");
  assert.deepEqual(plan.membership, { kind: "none" });
  assert.equal(plan.changes.some((change) => change.field === "mitgliedschaft"), false);
  assert.equal(plan.grunddaten.dlrgManagerId, "1002011000011");
});

test("planNewPerson: ohne Geschlecht GESCHLECHT_FEHLT", () => {
  const target = toNewTarget({ ...erika, geschlecht: undefined }, "1002011000011");
  assert.throws(
    () => planNewPerson(target, "Ortsgruppe Andernach e.V."),
    (error: unknown) => error instanceof IscBotError && error.code === "GESCHLECHT_FEHLT",
  );
});

test("validateNewPersonsRequest: dryRun ist standardmäßig an, Land wird bei Adresse ergänzt", () => {
  const parsed = validateNewPersonsRequest({ personen: [{ vorname: " Erika ", nachname: "Musterfrau", geburtsdatum: "2018-05-17", strasse: "Weg 1", plz: "56626", ort: "Andernach" }] });
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.personen[0]?.vorname, "Erika");
  assert.equal(parsed.personen[0]?.land, "Deutschland");
  assert.equal(parsed.personen[0]?.geschlecht, undefined);
  assert.equal(parsed.personen[0]?.trainingsgruppe, "");
});

test("validateNewPersonsRequest: Trainingsgruppe als Name oder ID", () => {
  const base = { vorname: "Erika", nachname: "Musterfrau", geburtsdatum: "2018-05-17" };
  const parsed = validateNewPersonsRequest({ personen: [{ ...base, trainingsgruppe: " Gruppe 1 St.1 " }, { ...base, trainingsgruppe: 27818 }] });
  assert.deepEqual(parsed.personen.map((entry) => entry.trainingsgruppe), ["Gruppe 1 St.1", "27818"]);
  assert.throws(() => validateNewPersonsRequest({ personen: [{ ...base, trainingsgruppe: ["x"] }] }));
});

test("resolveGroup: Name ohne Groß-/Kleinschreibung, ID, unbekannt und mehrdeutig", () => {
  const groups = [{ id: 1, name: "Gruppe 1 St.1" }, { id: 2, name: "Gruppe 2" }, { id: 3, name: "Gruppe 2" }];
  assert.equal(resolveGroup(groups, "gruppe 1  st.1").id, 1);
  assert.equal(resolveGroup(groups, "3").id, 3);
  for (const wanted of ["Gruppe 9", "Gruppe 2"]) {
    assert.throws(
      () => resolveGroup(groups, wanted),
      (error: unknown) => error instanceof IscBotError && error.code === "GRUPPE_UNBEKANNT",
    );
  }
});

test("validateNewPersonsRequest: sammelt alle Fehler", () => {
  assert.throws(
    () =>
      validateNewPersonsRequest({
        dryRun: "ja",
        personen: [{ vorname: "", nachname: "Muster", geburtsdatum: "2018-02-30", geschlecht: "x" }, "text"],
      }),
    (error: unknown) => error instanceof IscBotError && error.code === "VALIDATION_FAILED" && error.details.length >= 5,
  );
});

test("validateNewPersonsRequest: Liste muss 1 bis Höchstzahl Einträge haben", () => {
  assert.throws(() => validateNewPersonsRequest({ personen: [] }));
  assert.throws(() => validateNewPersonsRequest({ personen: Array.from({ length: MAX_NEW_PERSONS + 1 }, () => erika) }));
  assert.throws(() => validateNewPersonsRequest([]));
});
