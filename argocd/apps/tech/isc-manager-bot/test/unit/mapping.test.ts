import { test } from "node:test";
import assert from "node:assert/strict";
import { IscBotError } from "../../src/basis.js";
import { mapGender, sameContactValue, toTarget } from "../../src/sync/mapping.js";
import type { SewobePerson } from "../../src/sync/types.js";

function sewobe(overrides: Partial<SewobePerson> = {}): SewobePerson {
  return {
    vorname: "Erika",
    nachname: "Musterfrau",
    geburtstag: "17.05.1990",
    anrede: "Frau",
    mitgliedsnummer: "1002011000001",
    strasse: "Hauptstraße 1",
    plz: "56626",
    ort: "Andernach",
    land: "Deutschland",
    telefon: "02632 123456",
    mobil: "+49 176 1234567",
    email: "erika@example.org",
    eintritt: "01.12.2026",
    ...overrides,
  };
}

test("Anrede: Herr, Frau und Divers werden abgebildet", () => {
  assert.equal(mapGender("Herr"), "0");
  assert.equal(mapGender("Frau"), "1");
  assert.equal(mapGender("Divers"), "2");
  assert.equal(mapGender(" herr "), "0");
});

test("Anrede: Keine Anrede und leer setzen kein Geschlecht", () => {
  assert.equal(mapGender("Keine Anrede"), undefined);
  assert.equal(mapGender(""), undefined);
  assert.equal(mapGender("Dr."), undefined);
});

test("Mapping: alle Felder aus SEWOBE landen im Ziel, Datum als ISO", () => {
  assert.deepEqual(toTarget(sewobe()), {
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
  });
});

test("Mapping: leere Kontaktfelder ergeben keine Kontakte", () => {
  const target = toTarget(sewobe({ telefon: "", mobil: " ", email: "" }));
  assert.deepEqual(target.contacts, []);
  assert.deepEqual(target.warnings, []);
});

test("Mapping: ungültige Kontakte werden ausgelassen und als Warnung gemeldet", () => {
  const target = toTarget(sewobe({ telefon: "keine", mobil: "-", email: "kein-at" }));
  assert.deepEqual(target.contacts, []);
  assert.deepEqual(target.warnings, ["MOBIL_UNGUELTIG", "EMAIL_UNGUELTIG", "TELEFON_UNGUELTIG"]);
});

test("Mapping: fehlender oder ungültiger Eintritt ist kein Fehler", () => {
  assert.equal(toTarget(sewobe({ eintritt: "" })).eintritt, undefined);
  assert.equal(toTarget(sewobe({ eintritt: "31.02.2026" })).eintritt, undefined);
});

test("Mapping: leere Adressfelder bleiben undefined und überschreiben nichts", () => {
  const target = toTarget(sewobe({ strasse: "  ", plz: "", ort: "", land: "" }));
  assert.equal(target.strasse, undefined);
  assert.equal(target.plz, undefined);
  assert.equal(target.ort, undefined);
  assert.equal(target.land, undefined);
});

test("Mapping: mehrzeilige Straße wird auf eine Zeile gebracht", () => {
  assert.equal(toTarget(sewobe({ strasse: "Hauptstraße 1\r\n  Hinterhaus" })).strasse, "Hauptstraße 1 Hinterhaus");
});

test("Mapping: fehlende Pflichtdaten ergeben SEWOBE_DATA_INVALID mit allen Gründen", () => {
  assert.throws(
    () => toTarget(sewobe({ vorname: "", geburtstag: "31.02.2020", mitgliedsnummer: "12" })),
    (error: unknown) => error instanceof IscBotError && error.code === "SEWOBE_DATA_INVALID" && error.details.length === 3,
  );
  assert.throws(() => toTarget(sewobe({ geburtstag: "" })), IscBotError);
});

test("Kontaktvergleich: googlemail.com und gmail.com gelten als gleich, Telefon nur nach Ziffern", () => {
  assert.equal(sameContactValue("3", "Erika@GoogleMail.com", "erika@gmail.com"), true);
  assert.equal(sameContactValue("3", "erika@example.org", "erika@gmail.com"), false);
  assert.equal(sameContactValue("2", "+49 1511 2757130", "+49 151 12757130"), true);
  assert.equal(sameContactValue("2", "+49 170 1", "+49 170 2"), false);
});

test("Mapping: das Festnetz aus SEWOBE ist kein eigener Kontakt, das ISC verwirft diesen Typ, es bleibt als Rückfall für das Handy", () => {
  const target = toTarget(sewobe());
  assert.deepEqual(target.contacts.map((c) => c.type), ["2", "3"]);
  assert.equal(target.festnetz, "02632 123456");
});
