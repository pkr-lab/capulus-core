import { test, before } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { RechnungsRunner, launchChromium, type LaufResult } from "../../src/runner.js";
import { Logger, RunLock } from "../../src/basis.js";
import { startMockIsc, type MockIsc, type MockSeminar } from "../fixtures/mock-isc.js";
import { testConfig } from "../fixtures/config.js";
import type { Config } from "../../src/config.js";

const silent = new Logger(true);
const RUN_TIMEOUT = 240_000;
const HEUTE = new Date("2026-12-25T10:00:00Z");

let chromiumReady = true;
before(async () => {
  try {
    const browser = await chromium.launch();
    await browser.close();
  } catch {
    chromiumReady = false;
  }
});

async function laufe(seminare: MockSeminar[], pruefe: (ergebnis: LaufResult, mock: MockIsc) => void, overrides: Partial<Config> = {}): Promise<void> {
  const mock = await startMockIsc(seminare);
  try {
    const cfg = testConfig(mock.baseUrl, overrides);
    const runner = new RechnungsRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent, () => HEUTE);
    pruefe(await runner.lauf({ stichtag: undefined }), mock);
  } finally {
    await mock.close();
  }
}

test("Nur Seminare mit Beginn von 14 Tagen zurück bis 400 Tage voraus und mit Anmeldungen werden geöffnet", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const tn = [{ vorname: "Daniela" }];
  await laufe(
    [
      { id: "1", start: "2026-12-10", teilnehmer: tn },
      { id: "2", start: "2026-12-11", teilnehmer: tn },
      { id: "3", start: "2028-01-29", teilnehmer: tn },
      { id: "4", start: "2028-01-30", teilnehmer: tn },
      { id: "5", start: "2027-03-01" },
      { id: "6", start: "2027-03-01", status: "abgesagt", teilnehmer: tn },
    ],
    (ergebnis, mock) => {
      assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
      assert.equal(ergebnis.von, "11.12.2026");
      assert.equal(ergebnis.bis, "29.01.2028");
      assert.deepEqual(ergebnis.seminare.map((s) => s.seminarId), ["2", "3"]);
      assert.equal(ergebnis.ohneAnmeldungen, 1);
      for (const id of ["1", "4", "5", "6"]) assert.ok(!mock.requests.some((r) => r.endsWith(`&id=${id}`)), id);
    },
  );
});

test("Nur lesen: Plan wird gemeldet, Schreibzugriffe der Seite werden blockiert", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await laufe(
    [
      {
        id: "10",
        start: "2027-09-07",
        meldeschluss: { datum: "2027-08-24", zeit: "18:00" },
        teilnehmer: [{ vorname: "Neu" }, { vorname: "Ohne", ohneGebuehr: true }, { vorname: "Fertig", rechnung: true, verwalter: true }, { vorname: "Wart", status: "Warteliste" }],
      },
      { id: "11", start: "2027-02-01", meldeschluss: { datum: "2026-12-01", zeit: "18:00" }, teilnehmer: [{ vorname: "Spaet" }] },
    ],
    (ergebnis, mock) => {
      assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
      const von = (name: string) => ergebnis.seminare.flatMap((s) => s.aktionen).find((a) => a.teilnehmer === `Muster, ${name}`);
      assert.equal(von("Neu")?.aktion, "rechnung_und_bestaetigung");
      assert.equal(von("Neu")?.zahlungsziel, 255);
      assert.equal(von("Spaet")?.zahlungsziel, 0);
      assert.equal(von("Ohne")?.aktion, "manuell");
      assert.equal(von("Fertig")?.aktion, "keine");
      assert.equal(von("Wart")?.aktion, "keine");
      assert.deepEqual(mock.schreibaufrufe, []);
      assert.ok((ergebnis.blockierteZugriffe ?? 0) >= 2);
    },
  );
});

test("Kostenfreie Seminare ergeben keine Aktion, ein defektes Seminar stoppt die anderen nicht", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const tn = [{ vorname: "Daniela" }];
  await laufe(
    [
      { id: "20", start: "2027-02-01", kostenfrei: true, teilnehmer: tn },
      { id: "21", start: "2027-03-01", defekt: true, teilnehmer: tn },
      { id: "22", start: "2027-04-01", ersteListeLeer: true, teilnehmer: tn },
    ],
    (ergebnis) => {
      assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
      assert.deepEqual(ergebnis.seminare[0]?.aktionen, []);
      assert.ok(ergebnis.seminare[1]?.errorCode);
      assert.equal(ergebnis.seminare[2]?.aktionen[0]?.aktion, "rechnung_und_bestaetigung");
      assert.equal(ergebnis.zaehler?.fehler, 1);
    },
    { stepTimeoutMs: 3000 },
  );
});

test("Ohne zugeordnete Gebühr wird nach Gliederung und Fachbereich vorgeschlagen, ohne etwas zu ändern", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const gebuehren = ["RL/EG/JET OG Andernach (0,00€)", "Teilnahmegebühr (35,00€)"];
  const teilnehmer = [
    { vorname: "Andernach", gliederung: "Andernach e.V.", ohneGebuehr: true },
    { vorname: "Boppard", gliederung: "Boppard e.V.", ohneGebuehr: true },
  ];
  await laufe([{ id: "700", start: "2027-03-10", fachbereich: "Medizin", gebuehren, teilnehmer }], (ergebnis, mock) => {
    assert.deepEqual(
      ergebnis.seminare[0]?.aktionen.map((a) => [a.ergebnis, a.gebuehrVorschlag]),
      [["geplant", gebuehren[0]], ["geplant", gebuehren[1]]],
      JSON.stringify(ergebnis),
    );
    assert.deepEqual(mock.schreibaufrufe, []);
  });
});

test("Active: ohne ISC-Regel wird die Gebühr zugeordnet, dann die Rechnung angelegt", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const gebuehren = ["Teilnahmegebühr (35,00€)", "DLRG Mayen-Koblenz (17,50€)"];
  const teilnehmer = [{ vorname: "Boppard", gliederung: "Boppard e.V.", ohneGebuehr: true, verwalter: true }];
  await laufe(
    [{ id: "700", start: "2027-03-10", fachbereich: "Medizin", gebuehren, teilnehmer }],
    (ergebnis, mock) => {
      assert.equal(ergebnis.seminare[0]?.aktionen[0]?.ergebnis, "ausgefuehrt", JSON.stringify(ergebnis));
      const ohneZiel = mock.schreibaufrufe.filter((a) => !a.startsWith("zahlungsziel:"));
      assert.deepEqual(ohneZiel, [`gebuehr:7000:${gebuehren[0]}`, "rechnung:7000"]);
    },
    { modus: "active" },
  );
});

test("Active: verschwindet die Gebühr zwischen Planung und Ausführung, passiert nichts", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const teilnehmer = [{ vorname: "Wechsel", gebuehrVerschwindet: true }];
  await laufe(
    [{ id: "900", start: "2027-03-10", gebuehren: ["Teilnahmegebühr (35,00€)"], teilnehmer }],
    (ergebnis, mock) => {
      const aktion = ergebnis.seminare[0]?.aktionen[0];
      assert.deepEqual([aktion?.ergebnis, aktion?.errorCode], ["uebersprungen", "STATE_CHANGED"], JSON.stringify(ergebnis));
      assert.deepEqual(mock.schreibaufrufe, []);
    },
    { modus: "active" },
  );
});

test("ISC-Regeln nach Rolle gehen vor, auch Mitglieder und Einsatzgruppe werden abgerechnet", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const gebuehren = ["Externe (100,00€)", "Mitglied (40,00€)"];
  const iscGebuehren = [
    { bezeichnung: "Externe", zuweisungModusShortText: "Regel", vergleichswertId1: 30, wert1: "1", reihenfolgePruefung: 0 },
    { bezeichnung: "Mitglied", zuweisungModusShortText: "Regel", vergleichswertId1: 30, wert1: "550", reihenfolgePruefung: 1 },
  ];
  const teilnehmer = [{ vorname: "Mitglied", rolle: "Mitglied DLRG Andernach e. V.", gliederung: "Boppard e.V.", ohneGebuehr: true }];
  await laufe([{ id: "800", start: "2027-03-10", gebuehren, iscGebuehren, teilnehmer }], (ergebnis, mock) => {
    assert.equal(ergebnis.seminare[0]?.aktionen[0]?.gebuehrVorschlag, gebuehren[1], JSON.stringify(ergebnis));
    assert.deepEqual(mock.schreibaufrufe, []);
  });
});

test("Falsche Zugangsdaten: Lauf scheitert sauber", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await laufe(
    [],
    (ergebnis, mock) => {
      assert.equal(ergebnis.ok, false);
      assert.equal(ergebnis.errorCode, "LOGIN_FAILED");
      assert.deepEqual(mock.schreibaufrufe, []);
    },
    { iscPassword: "falsch-falsch" },
  );
});

test("Active: Rechnung und Bestätigung werden ausgeführt, Zahlungsziel wird zurückgesetzt, zweiter Lauf tut nichts", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const mock = await startMockIsc([
    {
      id: "30",
      start: "2027-09-07",
      meldeschluss: { datum: "2027-08-24", zeit: "18:00" },
      teilnehmer: [{ vorname: "Neu" }, { vorname: "Ohne", ohneGebuehr: true }, { vorname: "Fertig", rechnung: true, verwalter: true }, { vorname: "Offen", rechnung: true }, { vorname: "Bestaetigt", verwalter: true }],
    },
  ]);
  try {
    const cfg = testConfig(mock.baseUrl, { modus: "active" });
    const runner = new RechnungsRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent, () => HEUTE);
    const erster = await runner.lauf({ stichtag: undefined });
    assert.equal(erster.ok, true, JSON.stringify(erster));
    assert.equal(erster.zaehler?.ausgefuehrt, 3, JSON.stringify(erster));
    assert.equal(erster.seminare[0]?.zahlungszielZurueckgesetzt, true);
    assert.deepEqual(mock.schreibaufrufe, ["zahlungsziel:255", "rechnung:300", "status:300:5:1", "status:303:5:1", "rechnung:304", "zahlungsziel:14"]);
    const zweiter = await runner.lauf({ stichtag: undefined });
    assert.equal(zweiter.zaehler?.ausgefuehrt, 0);
    assert.equal(mock.schreibaufrufe.length, 6);
  } finally {
    await mock.close();
  }
});

test("Active: ein nicht bestätigter Status ist ein Fehler, die anderen laufen weiter", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await laufe(
    [{ id: "31", start: "2027-02-01", teilnehmer: [{ vorname: "Kaputt", statusFehler: true }, { vorname: "Gut" }] }],
    (ergebnis) => {
      assert.equal(ergebnis.zaehler?.fehler, 1, JSON.stringify(ergebnis));
      assert.equal(ergebnis.zaehler?.ausgefuehrt, 1);
      assert.equal(ergebnis.seminare[0]?.aktionen[0]?.errorCode, "SAVE_UNCONFIRMED");
      assert.equal(ergebnis.seminare[0]?.zahlungszielZurueckgesetzt, true);
    },
    { modus: "active" },
  );
});
