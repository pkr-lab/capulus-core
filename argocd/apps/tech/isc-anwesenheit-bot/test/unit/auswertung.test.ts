import { test } from "node:test";
import assert from "node:assert/strict";
import { auswerten, normalisierePersonen } from "../../src/auswertung.js";
import { ID_DOPPELT, ID_ERIKA, ID_KEINER, ID_LEER, ID_MAX, ID_MITGLIED, MOCK_GRUPPEN, MOCK_TEILNEHMER } from "../fixtures/training.js";

const QUERY = { managerIds: [ID_ERIKA, ID_MAX, ID_MITGLIED, ID_DOPPELT, ID_LEER, ID_KEINER], tage: 180, heute: "2026-12-17" };

test("zählt nur A im Zeitraum, je Person jeder Tag einmal", () => {
  const ergebnisse = auswerten(normalisierePersonen(MOCK_TEILNEHMER), MOCK_GRUPPEN, QUERY);
  const erika = ergebnisse[0];
  assert.equal(erika?.status, "gefunden");
  assert.ok(erika?.status === "gefunden" && erika.anwesend === 2 && erika.letzterBesuch === "2026-12-10");
  const max = ergebnisse[1];
  assert.ok(max?.status === "gefunden" && max.anwesend === 3 && !max.mitglied);
  const mia = ergebnisse[2];
  assert.ok(mia?.status === "gefunden" && mia.anwesend === 2 && mia.mitglied);
});

test("doppelt vergebene und unbekannte Nummern werden gekennzeichnet", () => {
  const ergebnisse = auswerten(normalisierePersonen(MOCK_TEILNEHMER), MOCK_GRUPPEN, QUERY);
  assert.deepEqual(ergebnisse[3], { managerId: ID_DOPPELT, status: "doppelt", personen: 2 });
  assert.deepEqual(ergebnisse[5], { managerId: ID_KEINER, status: "nicht_gefunden" });
  const leo = ergebnisse[4];
  assert.ok(leo?.status === "gefunden" && leo.anwesend === 0 && leo.letzterBesuch === null);
});

test("der Zeitraum entscheidet über den Zähler", () => {
  const personen = normalisierePersonen(MOCK_TEILNEHMER);
  const lang = auswerten(personen, MOCK_GRUPPEN, { ...QUERY, managerIds: [ID_ERIKA], tage: 365 })[0];
  assert.ok(lang?.status === "gefunden" && lang.anwesend === 3);
  const kurz = auswerten(personen, MOCK_GRUPPEN, { ...QUERY, managerIds: [ID_ERIKA], tage: 7 })[0];
  assert.ok(kurz?.status === "gefunden" && kurz.anwesend === 1);
});

test("die Nummer gehört der Person, die sie gerade hat", () => {
  const getauscht = MOCK_TEILNEHMER.map((p) => (p.personUid === 1 ? { ...p, managerId: null } : p.personUid === 2 ? { ...p, managerId: ID_ERIKA } : p));
  const ergebnis = auswerten(normalisierePersonen(getauscht), MOCK_GRUPPEN, { ...QUERY, managerIds: [ID_ERIKA] })[0];
  assert.ok(ergebnis?.status === "gefunden" && ergebnis.nachname === "Mustermann" && ergebnis.anwesend === 3);
});
