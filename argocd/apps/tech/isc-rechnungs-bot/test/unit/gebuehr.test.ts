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
  assert.equal(istEinsatz("Erste-Hilfe"), true);
  assert.equal(istEinsatz("Rettungsschwimmen"), false);
  assert.equal(istEinsatz(""), false);
});

test("Gebührenwahl nach Gliederung und Fachbereich", () => {
  assert.equal(wahl("Andernach e.V.", "Medizin"), EINSATZGRUPPE);
  assert.equal(wahl("Andernach e.V.", "Ausbildung"), undefined);
  assert.match(waehleGebuehr(GEBUEHREN, "Andernach e.V.", "Ausbildung").grund, /manuell anlegen/);
  assert.equal(wahl("Mayen e.V.", "Ausbildung"), MAYEN);
  assert.equal(wahl("Koblenz e.V.", "Ausbildung"), TEILNAHME);
  assert.equal(wahl("Boppard e.V.", "Medizin"), TEILNAHME);
  assert.equal(wahl("", "Medizin"), TEILNAHME);
  assert.equal(waehleGebuehr(["Einsatzgruppenmitglied DLRG Andernach e.V. (0,00€)", TEILNAHME], "Andernach e.V.", "Medizin").gebuehr?.startsWith("Einsatz"), true);
});

test("Kraulkurs: Gebühren ohne OG-Namen und ohne Teilnahmegebühr", () => {
  const kraul = ["Externe Teilnehmer*innen (100,00€)", "Mitglied DLRG Andernach e. V. (40,00€)", "Einsatzgruppen-/JET/Riegenleitermitglied (20,00€)"];
  assert.equal(waehleGebuehr(kraul, "Andernach e.V.", "Ausbildung").gebuehr, undefined);
  assert.equal(waehleGebuehr(kraul, "Andernach e.V.", "Medizin").gebuehr, kraul[2]);
  assert.equal(waehleGebuehr(kraul.slice(0, 2), "Andernach e.V.", "Ausbildung").gebuehr, kraul[1]);
  assert.equal(waehleGebuehr(kraul, "Boppard e.V.", "Ausbildung").gebuehr, kraul[0]);
  assert.equal(waehleGebuehr(kraul, "", "Medizin").gebuehr, kraul[0]);
  assert.equal(waehleGebuehr([kraul[0] as string], "Andernach e.V.", "Ausbildung").gebuehr, undefined);
});

test("Erste Hilfe: Riegenleitende sind Einsatzkräfte, Nichtmitglieder bleiben offen", () => {
  const erste = ["Mitglieder DLRG Landkreis MYK (25,00€)", "Riegenleitende, Wasserrettungsdienst DLRG Andernach e.V. (0,00€)", "Nichtmitglieder (50,00€)"];
  assert.equal(waehleGebuehr(erste, "Andernach e.V.", "Erste-Hilfe").gebuehr, erste[1]);
  assert.equal(waehleGebuehr(erste, "Neuwied e.V.", "Erste-Hilfe").gebuehr, undefined);
  assert.equal(waehleGebuehr(erste, "", "Erste-Hilfe").gebuehr, erste[2]);
});

test("Gebührenwahl bleibt offen, wenn sie nicht eindeutig ist", () => {
  assert.equal(waehleGebuehr([MAYEN], "Boppard e.V.", "Medizin").gebuehr, undefined);
  assert.equal(waehleGebuehr([TEILNAHME, MAYEN, "OG Mayen (10,00€)"], "Mayen e.V.", "Ausbildung").gebuehr, undefined);
});

test("Lesesperre lässt per GET nur bekannte Lese-Aktionen durch", () => {
  const basis = "https://isc.test/apps/seminar?page=planung&";
  assert.equal(istLesend("GET", basis + "action=edit&id=1"), true);
  assert.equal(istLesend("GET", basis + "sub=lehrgangTabFinanzen&action=saverechnungfromanmnr&anmNrFuerRechnung=1"), false);
  assert.equal(istLesend("GET", basis + "action=seminarAdminList"), true);
  assert.equal(istLesend("GET", basis + "action=list&action=saverechnungfromedvnummer"), false);
  assert.equal(istLesend("GET", basis + "action=editrechnung"), false);
  assert.equal(istLesend("GET", basis + "action=unbekannt"), false);
  assert.equal(istLesend("POST", basis), false);
});
