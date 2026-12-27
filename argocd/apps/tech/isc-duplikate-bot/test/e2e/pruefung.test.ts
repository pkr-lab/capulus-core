import { test, before } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Logger, RunLock, launchChromium } from "../../src/basis.js";
import { iscPruefung } from "../../src/pruefung.js";
import { testConfig } from "../fixtures/config.js";
import { EIGENE, startMockIsc } from "../fixtures/mock-isc.js";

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

test("Prüfung: Liste und Vergleichsmaske sind lesbar, nichts wird geschrieben", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const mock = await startMockIsc([
    { id: "100", name: "Muster, Kim", gliederungen: [EIGENE], felder: { mitgliedschaft: [EIGENE] } },
    { id: "200", name: "Muster, Kim", felder: { adresse: ["Testweg 1"] } },
  ]);
  try {
    const cfg = testConfig(mock.baseUrl);
    const ergebnis = await iscPruefung(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
    assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
    assert.deepEqual(status(ergebnis), ["duplikatliste:ok", "vergleichsmaske:ok"]);
    assert.deepEqual(mock.schreibaufrufe, []);
  } finally {
    await mock.close();
  }
});
