import { test } from "node:test";
import assert from "node:assert/strict";
import { istEinsatz, waehleGebuehr } from "../../src/gebuehr.js";
import { istLesend } from "../../src/nurlesen.js";

const TEILNAHME = "Teilnahmegebühr (35,00€)";
const EINSATZGRUPPE = "RL/EG/JET OG Andernach (0,00€)";
const MAYEN = "DLRG Mayen-Koblenz (17,50€)";
const GEBUEHREN = [TEILNAHME, EINSATZGRUPPE, MAYEN];
const wahl = (gliederung: string, fachbereich: string) => waehleGebuehr(GEBUEHREN, gliederung, fachbereich).gebuehr;

test("Einsatzbereiche, auch mit Zusatz (zentral)", () => {
  assert.equal(istEinsatz("Medizin"), true);
  assert.equal(istEinsatz("Wasserrettungsdienst (zentral)"), true);
  assert.equal(istEinsatz("Erste-Hilfe"), false);
  assert.equal(istEinsatz(""), false);
});

test("Gebührenwahl nach Gliederung und Fachbereich", () => {
  assert.equal(wahl("Andernach e.V.", "Medizin"), EINSATZGRUPPE);
  assert.equal(wahl("Andernach e.V.", "Ausbildung"), TEILNAHME);
  assert.equal(wahl("Mayen e.V.", "Ausbildung"), MAYEN);
  assert.equal(wahl("Koblenz e.V.", "Ausbildung"), TEILNAHME);
  assert.equal(wahl("Boppard e.V.", "Medizin"), TEILNAHME);
  assert.equal(wahl("", "Medizin"), TEILNAHME);
  assert.equal(waehleGebuehr(["Einsatzgruppenmitglied DLRG Andernach e.V. (0,00€)", TEILNAHME], "Andernach e.V.", "Medizin").gebuehr?.startsWith("Einsatz"), true);
});

test("Gebührenwahl bleibt offen, wenn sie nicht eindeutig ist", () => {
  assert.equal(waehleGebuehr([MAYEN], "Boppard e.V.", "Medizin").gebuehr, undefined);
  assert.equal(waehleGebuehr([TEILNAHME, MAYEN, "OG Mayen (10,00€)"], "Mayen e.V.", "Ausbildung").gebuehr, undefined);
});

test("Lesesperre blockiert auch schreibende Aufrufe per GET", () => {
  const basis = "https://isc.test/apps/seminar?page=planung&";
  assert.equal(istLesend("GET", basis + "action=edit&id=1"), true);
  assert.equal(istLesend("GET", basis + "sub=lehrgangTabFinanzen&action=saverechnungfromanmnr&anmNrFuerRechnung=1"), false);
  assert.equal(istLesend("POST", basis), false);
});
