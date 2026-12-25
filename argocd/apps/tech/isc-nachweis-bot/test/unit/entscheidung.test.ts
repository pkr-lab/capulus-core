import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../../src/config.js";
import { beurteile, validiereAnfrage, type Erkannt } from "../../src/entscheidung.js";
import { istErlaubtesAbhaken } from "../../src/schreibschutz.js";

const nichts: Erkannt = { elearning: 0, ersteHilfeDatum: null, gesundheit: false };
const urteil = (text: string, erkannt: Partial<Erkannt>) => beurteile({ id: "1", text }, { ...nichts, ...erkannt }, "2027-02-26").aktion;

test("ohne MODUS läuft der Bot nur als Probelauf", () => {
  const env = { API_TOKEN: "t", ISC_USERNAME: "u", ISC_PASSWORD: "p" };
  assert.equal(loadConfig(env).modus, "dry");
  assert.equal(loadConfig({ ...env, MODUS: "active" }).modus, "active");
  assert.throws(() => loadConfig({ ...env, MODUS: "Active" }));
});

test("ordnet die Voraussetzungen des Crashkurses zu", () => {
  const eh = "Erste-Hilfe-Kurs nach BAGEH (nicht älter als 2 Jahre)";
  assert.equal(urteil(eh, { ersteHilfeDatum: "2025-02-26" }), "wuerde_markieren");
  assert.equal(urteil(eh, { ersteHilfeDatum: "2025-02-25" }), "nicht_erkannt");
  const theorie = "Ich bestätige, die Online-Rettungsschwimmtheorie zu absolvieren und die Zertifikate hochzuladen";
  assert.equal(urteil(theorie, { elearning: 11 }), "wuerde_markieren");
  assert.equal(urteil(theorie, { elearning: 10 }), "nicht_erkannt");
  assert.equal(urteil("Selbsterklärung zum Gesundheitszustand", { gesundheit: true }), "wuerde_markieren");
});

test("prüft das Mindestalter am Geburtsdatum zum Kursbeginn", () => {
  const text = "Mindestalter: 12 für Rettungsschwimmabzeichen Bronze, 14 Jahre für Rettungsschwimmabzeichen Silber";
  const alter = (geburtsdatum: string | null) => beurteile({ id: "1", text }, nichts, "2027-02-26", geburtsdatum).aktion;
  assert.equal(alter("2013-02-26"), "wuerde_markieren");
  assert.equal(alter("2013-02-27"), "von_hand");
  assert.equal(alter("2015-02-26"), "von_hand");
  assert.equal(alter("2015-02-27"), "nicht_erfuellt");
  assert.equal(alter(null), "von_hand");
});

test("weist unvollständige Anfragen ab", () => {
  const gut = { seminar: "2027-CK01", vorname: "Erika", nachname: "Muster", elearning: 11, ersteHilfeDatum: null, gesundheit: false };
  assert.equal(validiereAnfrage({ anmeldungen: [gut] }).length, 1);
  assert.throws(() => validiereAnfrage({ anmeldungen: [] }));
  assert.throws(() => validiereAnfrage({ anmeldungen: [{ ...gut, ersteHilfeDatum: "gestern" }] }));
  assert.throws(() => validiereAnfrage({ anmeldungen: [gut], modus: "active" }));
});

test("lässt nur das Abhaken ohne Mail für die freigegebene Anmeldung durch", () => {
  const url = "https://dlrg.net/apps/seminar?page=restNachweise";
  const body = (abweichend: Record<string, string> = {}) =>
    new URLSearchParams({ anm_nr: "7", lid: "1", vor_id: "2", beschreibung: "x", isErfuellt: "1", mailOption: "none", ...abweichend }).toString();
  const frei = new Set(["7"]);
  assert.equal(istErlaubtesAbhaken("POST", url, body(), frei), true);
  assert.equal(istErlaubtesAbhaken("POST", url, body(), new Set()), false);
  assert.equal(istErlaubtesAbhaken("DELETE", url, body(), frei), false);
  assert.equal(istErlaubtesAbhaken("POST", url, body({ mailOption: "all" }), frei), false);
  assert.equal(istErlaubtesAbhaken("POST", url, body({ isErfuellt: "0" }), frei), false);
  assert.equal(istErlaubtesAbhaken("POST", url + "&id=5", body(), frei), false);
});
