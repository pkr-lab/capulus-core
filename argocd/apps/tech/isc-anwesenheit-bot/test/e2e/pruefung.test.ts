import { test, before } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Logger, RunLock, launchChromium } from "../../src/basis.js";
import { iscPruefung } from "../../src/pruefung.js";
import { testConfig } from "../fixtures/config.js";
import { startMockIsc, type MockOptions } from "../../../../../../libs/isc-common/test/mock-isc.js";
import { MOCK_GRUPPEN, MOCK_TEILNEHMER } from "../fixtures/training.js";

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
const status = (ergebnis: { schritte: Array<{ name: string; status: string }> }) => ergebnis.schritte.map((s) => `${s.name}:${s.status}`);

const seminare = [{ id: 7, lehrgang_nr: "K1", titel: "Kurs", start: `${JAHR}-03-01`, status_text: "aktiv" }];

async function pruefe(options: MockOptions) {
  const mock = await startMockIsc({ seminarListe: seminare, personenEmails: { 1: ["eltern@example.org"] }, trainingTeilnehmer: MOCK_TEILNEHMER, trainingGruppen: MOCK_GRUPPEN, ...options });
  try {
    const cfg = testConfig(mock.baseUrl, { stepTimeoutMs: 5_000 });
    return await iscPruefung(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
  } finally {
    await mock.close();
  }
}

test("Prüfung: Training, Seminare und Kontaktformular sind lesbar", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const ergebnis = await pruefe({});
  assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
  assert.deepEqual(status(ergebnis), ["training:ok", "seminarliste:ok", "seminartermine:ok", "kontaktformular:ok"]);
});

test("Prüfung: fehlt die Training-App, wird genau das gemeldet", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const ergebnis = await pruefe({ trainingOhneService: true });
  assert.equal(ergebnis.ok, false);
  assert.equal(ergebnis.step, "training");
  assert.deepEqual(status(ergebnis), ["training:fehler", "seminarliste:ok", "seminartermine:ok", "kontaktformular:uebersprungen"]);
});
