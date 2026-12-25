import assert from "node:assert/strict";
import { test } from "node:test";
import { gleicheEmail, passtName, validiereAnfrage } from "../../src/abgleich.js";
import { istLesend } from "../../src/nurlesen.js";
import { waehleSeminare } from "../../src/runner.js";

const seite = (query: string): string => `https://dlrg.net/apps/seminar?${query}`;

test("Sperre erlaubt nur die bekannten Lesezugriffe", () => {
  assert.ok(istLesend("GET", seite("page=planung&id=1&sub=lehrgangTabTeilnehmer")));
  assert.ok(istLesend("GET", seite("page=restPlanungTeilnehmer&lehrgang=1&format=json")));
  assert.ok(istLesend("GET", seite("page=restVoraussetzungen&action=offenetn&anm_nr=1&lid=1")));
  assert.ok(istLesend("GET", seite("page=restNachweise&action=list&anm_nr=1&lehrgangId=1")));
  assert.ok(!istLesend("GET", seite("page=restNachweise&anm_nr=1&id=2")));
  assert.ok(!istLesend("POST", seite("page=restNachweise&action=list&anm_nr=1")));
  assert.ok(istLesend("GET", "https://dlrg.net/static/app.js"));
  for (const query of [
    "page=planung&id=1&sub=lehrgangTabFinanzen&action=saverechnungfromanmnr&anmNrFuerRechnung=2",
    "page=planung&id=1&anm_nr=2&sub=tnTabFinanzen&action=removerechnung&rechnung_id=3",
    "page=restVoraussetzungen&action=delete",
    "page=restFinanzen&action=saveZahlungsziel",
    "page=planung&actionMain=x",
    "page=planung&page=restFinanzen",
    "page=toString",
  ]) {
    assert.equal(istLesend("GET", seite(query)), false, query);
  }
  assert.equal(istLesend("POST", seite("page=planung")), false);
  assert.equal(istLesend("GET", "https://dlrg.net/apps/personen?page=uebersicht"), false);
});

test("Namen und E-Mail-Adressen abgleichen", () => {
  assert.ok(passtName({ vorname: "Jürgen", nachname: "Groß-Mann" }, "Juergen Paul", "Gross Mann"));
  assert.equal(passtName({ vorname: "Jan", nachname: "Muster" }, "Jana", "Muster"), false);
  assert.ok(gleicheEmail("A@Example.org", ["a@example.org "]));
  assert.equal(gleicheEmail("a@example.org", []), false);
});

test("Anfrage wird streng geprüft", () => {
  const person = { vorname: "Jan", nachname: "Muster" };
  assert.deepEqual(validiereAnfrage({ email: " a@example.org ", personen: [person] }), { email: "a@example.org", personen: [person] });
  for (const body of [null, {}, { email: "a@example.org", personen: [] }, { email: "x", personen: [person] }, { email: "a@example.org", personen: [person], seminarId: "1" }]) {
    assert.throws(() => validiereAnfrage(body));
  }
});

test("Nur Seminare mit Anmeldungen im Zeitfenster", () => {
  const seminar = (id: string, beginn: string, anmeldungen = 1) => ({ id, beginn, anmeldungen, titel: id });
  const gewaehlt = waehleSeminare(
    [seminar("alt", "2026-01-01"), seminar("neu", "2027-01-10"), seminar("leer", "2027-01-11", 0), seminar("fern", "2029-01-01")],
    new Date("2026-12-25T10:00:00Z"),
    30,
    400,
  );
  assert.deepEqual(gewaehlt.map((s) => s.id), ["neu"]);
});
