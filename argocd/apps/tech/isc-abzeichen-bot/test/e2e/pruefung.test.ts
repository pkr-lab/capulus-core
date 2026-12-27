import { test, before } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Logger, RunLock, launchChromium } from "../../src/basis.js";
import { iscPruefung } from "../../src/pruefung.js";
import { testConfig } from "../fixtures/config.js";
import { startMockIsc, type MockOptions } from "../../../../../../libs/isc-common/test/mock-isc.js";
import { MOCK_URKUNDEN } from "../../../../../../libs/isc-common/test/urkunden.js";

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

async function pruefe(options: MockOptions) {
  const mock = await startMockIsc(options);
  try {
    const cfg = testConfig(mock.baseUrl, { stepTimeoutMs: 5_000 });
    return await iscPruefung(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
  } finally {
    await mock.close();
  }
}

test("Prüfung: Urkundenliste und Details sind lesbar", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const details = { 5001: { person: { adresse: {} } } };
  const ergebnis = await pruefe({ urkunden: MOCK_URKUNDEN, urkundenDetails: details });
  assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
  assert.deepEqual(status(ergebnis), ["urkundenliste:ok", "urkunde:ok"]);
});

test("Prüfung: umgebaute Urkunden-App fällt auf", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const ergebnis = await pruefe({ urkunden: MOCK_URKUNDEN.map((u) => ({ kennung: (u as { uid: number }).uid })) });
  assert.equal(ergebnis.ok, false);
  assert.equal(ergebnis.errorCode, "FORM_CHANGED");
  assert.equal(ergebnis.step, "urkundenliste");
});
