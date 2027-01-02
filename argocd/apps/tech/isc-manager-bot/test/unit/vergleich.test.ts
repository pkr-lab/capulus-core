import assert from "node:assert/strict";
import { test } from "node:test";
import { beurteile } from "../../src/hiorg/vergleich.js";

const hit = (company: string, active = true) => ({ company, active, number: "", href: "" });

test("Titel, Bindestrich und ue gelten als derselbe Name", () => {
  assert.equal(beurteile([hit("Muster, Udo (Dr. med)")], "Udo", "Muster").art, "mitglied");
  assert.equal(beurteile([hit("Muster-Beispiel, Udo")], "Udo", "Muster Beispiel").art, "mitglied");
  assert.equal(beurteile([hit("Müller, Erik")], "Erik", "Mueller").art, "mitglied");
});

test("zweiter Vorname und fehlender Umlaut werden zum Prüfen gemeldet", () => {
  assert.deepEqual(beurteile([hit("Muster, Erika Marie")], "Erika", "Muster"), { art: "abweichend", sewobe: "Muster, Erika Marie", aktiv: true });
  assert.equal(beurteile([hit("Mörsdorf, Udo")], "Udo", "Mörsdörf").art, "abweichend");
});

test("anderer Vorname bleibt nicht gefunden, inaktiv ist nicht mehr Mitglied", () => {
  assert.equal(beurteile([hit("Muster, Florian")], "Michael", "Muster").art, "nichtGefunden");
  assert.equal(beurteile([hit("Muster, Udonis")], "Udo", "Muster").art, "nichtGefunden");
  assert.equal(beurteile([hit("Muster, Udo", false)], "Udo", "Muster").art, "nichtMehr");
});
