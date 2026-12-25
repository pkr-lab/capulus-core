import { test } from "node:test";
import assert from "node:assert/strict";
import { entscheide, zielTage, type Regeln, type SeminarDaten, type Teilnehmer } from "../../src/domain.js";
import { minutenVon, type Jetzt } from "../../src/datum.js";
import { fenster, jahreIm, waehleSeminare } from "../../src/seminare.js";
import { istLesend } from "../../src/nurlesen.js";

const SEMINAR: SeminarDaten = {
  meldeschlussMinuten: minutenVon({ j: 2026, m: 11, t: 20 }, 8, 0),
  beginn: { j: 2026, m: 12, t: 20 },
  zahlungsziel: 14,
};

const REGELN: Regeln = { faelligVorBeginnTage: 1 };

function jetzt(j: number, m: number, t: number, h = 12): Jetzt {
  const tag = { j, m, t };
  return { tag, minuten: minutenVon(tag, h, 0) };
}

function plan(overrides: Partial<Teilnehmer>, jetztWert: Jetzt, hatGebuehr = true) {
  const teilnehmer: Teilnehmer = {
    anmNr: "1",
    nachname: "Muster",
    vorname: "Max",
    gliederung: "",
    rolle: "Teilnehmender",
    status: "aktiv",
    bestaetigtTn: false,
    rechnung: false,
    verwalter: false,
    bezahlt: false,
    ...overrides,
  };
  return entscheide({ seminar: SEMINAR, teilnehmer, hatGebuehr, jetzt: jetztWert, regeln: REGELN });
}

test("Vor dem Meldeschluss: Zahlungsziel bis einen Tag vor Beginn, danach 0", () => {
  assert.equal(plan({}, jetzt(2026, 11, 10)).zahlungsziel, 39);
  assert.equal(plan({}, jetzt(2026, 11, 25)).zahlungsziel, 0);
  assert.equal(zielTage(SEMINAR, { faelligVorBeginnTage: undefined }, jetzt(2026, 11, 10)), undefined);
});

test("Keine Erinnerung und keine Mahnung: bestätigte Teilnehmer mit Rechnung ergeben keine Aktion", () => {
  assert.equal(plan({ verwalter: true, rechnung: true }, jetzt(2027, 6, 1)).aktion, "keine");
  assert.equal(plan({ verwalter: true, bezahlt: true }, jetzt(2027, 6, 1)).aktion, "keine");
  assert.equal(plan({ verwalter: true }, jetzt(2026, 11, 10)).aktion, "rechnung");
  assert.equal(plan({ verwalter: true }, jetzt(2026, 11, 10)).neuerStatus, undefined);
  assert.equal(plan({ verwalter: true }, jetzt(2026, 11, 10), false).aktion, "manuell");
  assert.equal(plan({ verwalter: true, bezahlt: true }, jetzt(2026, 11, 10)).aktion, "keine");
});

test("Vorhandene Rechnung ohne Bestätigung und fehlende Gebühr", () => {
  assert.equal(plan({ rechnung: true }, jetzt(2026, 11, 10)).aktion, "bestaetigung");
  assert.equal(plan({ rechnung: true }, jetzt(2026, 11, 25)).aktion, "manuell");
  assert.equal(plan({}, jetzt(2026, 11, 10), false).aktion, "manuell");
  assert.equal(plan({ rolle: "Gast" }, jetzt(2026, 11, 10)).aktion, "keine");
});

test("Zeitfenster 14 Tage zurück bis 400 Tage voraus, Jahre und Filter", () => {
  const zeitraum = fenster({ j: 2026, m: 12, t: 25 }, 14, 400);
  assert.deepEqual(zeitraum, { von: { j: 2026, m: 12, t: 11 }, bis: { j: 2028, m: 1, t: 29 } });
  assert.deepEqual(jahreIm(zeitraum), [2026, 2027, 2028]);
  const eintrag = (id: string, beginn: string, status = "aktiv") => ({ id, beginn, status, titel: id, anmeldungen: 1, fachbereich: "Ausbildung" });
  const gewaehlt = waehleSeminare([eintrag("b", "2028-01-29"), eintrag("a", "2026-12-11"), eintrag("x", "2026-12-10"), eintrag("y", "2028-01-30"), eintrag("z", "2027-05-01", "abgesagt")], zeitraum);
  assert.deepEqual(gewaehlt.map((e) => e.id), ["a", "b"]);
});

test("Nur lesende Anfragen sind erlaubt", () => {
  assert.equal(istLesend("GET", "https://dlrg.net/apps/seminar?page=planung"), true);
  for (const methode of ["POST", "PUT", "DELETE", "PATCH"]) assert.equal(istLesend(methode, "https://dlrg.net/apps/seminar"), false);
  assert.equal(istLesend("GET", "https://dlrg.net/apps/seminar?page=planung&actionMain=copyToNextWeek&quellid=1"), false);
});

test("Abgerechnet werden nur die vollständigen Rollennamen", () => {
  for (const rolle of ["Teilnehmender", "Mitglied DLRG Andernach e. V.", "Einsatzgruppen-/JET-/Riegenleitermitglied"]) {
    assert.equal(plan({ rolle }, jetzt(2026, 11, 10)).aktion, "rechnung_und_bestaetigung", rolle);
  }
  for (const rolle of ["Einsatzgruppen-Gast", "Mitglied DLRG Andernach (Gast)", "Leiter"]) {
    assert.equal(plan({ rolle }, jetzt(2026, 11, 10)).aktion, "keine", rolle);
  }
});
