import { test } from "node:test";
import assert from "node:assert/strict";
import { jahresende, monateZurueck, parseAenderungQuery, parseJahresendeQuery } from "../../src/jahresende.js";
import { ts } from "../fixtures/training.js";

const query = { monate: 5, ohnePraefix: "1002011000", kartei: "Kartei-Leichen", heute: "2026-12-30" };

function teilnehmer(personUid: number, gruppe: number, mitglied: boolean, managerId = `10020117000${String(personUid).padStart(2, "0")}`) {
  return { id: personUid * 10 + gruppe, personUid, vorname: "Test", nachname: `P${personUid}`, managerId, mitglied, trainingsgruppenId: gruppe };
}

function eintrag(personUid: number, ...tage: [string, string][]) {
  return { personUid, anwesenheiten: Object.fromEntries(tage.map(([tag, status]) => [ts(tag), { status }])) };
}

const liste = [
  teilnehmer(1, 1, true),
  teilnehmer(2, 1, false),
  teilnehmer(3, 1, false),
  teilnehmer(4, 2, true),
  teilnehmer(5, 1, true, "1002011000001"),
  teilnehmer(6, 1, false),
  teilnehmer(7, 1, false),
];

const gruppen = [
  {
    id: 1,
    name: "Gruppe A",
    teilnehmer: [
      eintrag(1, ["2026-12-03", "A"]),
      eintrag(2, ["2026-03-05", "A"], ["2026-12-03", "E"]),
      eintrag(3, ["2026-12-03", "E"]),
      eintrag(5, ["2026-03-05", "A"]),
      eintrag(6),
      eintrag(7, ["2026-03-05", "A"]),
    ],
    trainer: [],
  },
  { id: 2, name: "Kartei-Leichen", teilnehmer: [eintrag(4, ["2026-03-05", "E"])], trainer: [] },
  { id: 3, name: "Gruppe B", teilnehmer: [], trainer: [eintrag(7)] },
];

test("Jahresende: Mitglieder und Abwesende, ohne Trainer, Karteileichen und Vereinsnummern", () => {
  const ergebnis = jahresende(liste, gruppen, query);
  assert.ok(!("fehler" in ergebnis));
  assert.equal(ergebnis.stichtag, "2026-07-30");
  assert.equal(ergebnis.ausreichend, true);
  assert.deepEqual(ergebnis.mitglieder.map((p) => p.personUid), [1, 4]);
  assert.deepEqual(ergebnis.abwesend.map((p) => [p.personUid, p.letzterBesuch]), [[2, "2026-03-05"]]);
  assert.deepEqual(ergebnis.ohneEintrag.map((p) => p.personUid), [3, 6]);
});

test("Jahresende: zu kurze Datengrundlage verschiebt niemanden", () => {
  const ergebnis = jahresende(liste, gruppen, { ...query, heute: "2026-05-01" });
  assert.ok(!("fehler" in ergebnis));
  assert.equal(ergebnis.ausreichend, false);
  assert.deepEqual([ergebnis.abwesend, ergebnis.ohneEintrag], [[], []]);
});

test("Jahresende: fehlende Gruppe, Monatsende und Eingaben", () => {
  assert.ok("fehler" in jahresende(liste, gruppen, { ...query, kartei: "Gibt es nicht" }));
  assert.equal(monateZurueck("2026-07-31", 5), "2026-02-28");
  assert.equal(monateZurueck("2027-01-05", 5), "2026-08-05");
  assert.throws(() => parseJahresendeQuery({ kartei: "x" }));
  assert.throws(() => parseAenderungQuery({ aktion: "verschieben", zuordnungen: [{ personUid: 1, teilnehmerId: 1, gruppenId: 1 }] }));
  assert.equal(parseAenderungQuery({ aktion: "entfernen", zuordnungen: [{ personUid: 1, teilnehmerId: 1, gruppenId: 1 }] }).dryRun, true);
});
