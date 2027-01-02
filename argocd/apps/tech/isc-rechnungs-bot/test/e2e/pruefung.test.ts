import { test, before } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Logger, RunLock, launchChromium } from "../../src/basis.js";
import { iscPruefung } from "../../src/pruefung.js";
import { testConfig } from "../fixtures/config.js";
import { startMockIsc } from "../fixtures/mock-isc.js";

const silent = new Logger(true);
const RUN_TIMEOUT = 240_000;
const JAHR = new Date().getFullYear();

let chromiumReady = true;
before(async () => {
  try {
    const browser = await chromium.launch();
    await browser.close();
  } catch {
    chromiumReady = false;
  }
});

test("Prüfung: liest alle Seminarseiten und schreibt nichts", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const mock = await startMockIsc([{ id: "1", start: `${JAHR + 1}-03-01`, teilnehmer: [{ vorname: "Daniela" }] }]);
  try {
    const cfg = testConfig(mock.baseUrl);
    const ergebnis = await iscPruefung(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
    assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
    assert.equal(ergebnis.schritte.length, 5);
    assert.deepEqual(mock.schreibaufrufe, []);
  } finally {
    await mock.close();
  }
});

test("Prüfung: Finanzseite nur bei einem Teilnehmer ohne Rechnung", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const bezahlt = { vorname: "Fertig", rechnung: true, verwalter: true, bezahlt: true, ohneFormular: true };
  const mock = await startMockIsc([
    { id: "1", start: `${JAHR + 1}-03-01`, teilnehmer: [bezahlt] },
    { id: "2", start: `${JAHR + 1}-04-01`, teilnehmer: [bezahlt, { vorname: "Neu" }] },
  ]);
  try {
    const cfg = testConfig(mock.baseUrl);
    const ergebnis = await iscPruefung(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
    assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
    assert.equal(ergebnis.schritte.find((schritt) => schritt.name === "teilnehmerfinanzen")?.status, "ok", JSON.stringify(ergebnis));
    assert.deepEqual(mock.schreibaufrufe, []);
  } finally {
    await mock.close();
  }
});
