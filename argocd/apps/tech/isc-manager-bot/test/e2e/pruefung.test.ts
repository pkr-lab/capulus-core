import { test, before } from "node:test";
import assert from "node:assert/strict";
import { RunLock, launchChromium } from "../../src/basis.js";
import { Logger } from "../../src/logger.js";
import { iscPruefung } from "../../src/pruefung.js";
import { browserAvailable } from "../fixtures/browser.js";
import { testConfig } from "../fixtures/config.js";
import { membership, person, startMockIsc } from "../fixtures/mock-isc.js";

let chromiumReady = true;
before(async () => {
  chromiumReady = await browserAvailable();
});

test("Prüfung: Personen, Neuanlage und Training sind lesbar, nichts wird gespeichert", { timeout: 240_000 }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const nummer = "1002011000001";
  const isc = await startMockIsc({
    gruppen: [{ id: 1, name: "Gruppe A" }],
    persons: [
      person({
        dlrgManagerId: nummer,
        memberships: [membership({ nummer })],
        addresses: [{ id: 7, typ: "Private Anschrift", strasse: "Hauptstraße 1", plz: "56626", ort: "Andernach", country: "DE" }],
      }),
    ],
  });
  try {
    const cfg = testConfig(isc.baseUrl, "http://127.0.0.1:1", { stepTimeoutMs: 5_000 });
    const ergebnis = await iscPruefung(cfg, launchChromium, new RunLock(cfg.lockWaitMs), new Logger(true));
    assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
    assert.equal(ergebnis.schritte.length, 4);
    assert.deepEqual(isc.writes, []);
  } finally {
    await isc.close();
  }
});
