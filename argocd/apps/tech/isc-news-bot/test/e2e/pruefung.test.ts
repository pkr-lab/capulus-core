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
    const ergebnis = await iscPruefung(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
    return { ergebnis, news: mock.news.length };
  } finally {
    await mock.close();
  }
}

test("Prüfung: Formular und Urkunden sind lesbar, nichts wird angelegt", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const { ergebnis, news } = await pruefe({ urkunden: MOCK_URKUNDEN, urkundenDetails: { 5001: {} } });
  assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
  assert.deepEqual(status(ergebnis), ["newsformular:ok", "bearbeitungsseite:uebersprungen", "urkundenliste:ok", "urkunde:ok"]);
  assert.equal(news, 0);
});

test("Prüfung: ein Bereich fällt aus, die anderen werden trotzdem geprüft", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const { ergebnis } = await pruefe({ urkundenOhneService: true });
  assert.equal(ergebnis.ok, false);
  assert.deepEqual(status(ergebnis), ["newsformular:ok", "bearbeitungsseite:uebersprungen", "urkundenliste:fehler", "urkunde:uebersprungen"]);
});

test("Prüfung: Upload-Felder werden auf einer vorhandenen News geprüft", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const { ergebnis, news } = await pruefe({ urkunden: MOCK_URKUNDEN, urkundenDetails: { 5001: {} }, vorhandeneNews: [{ title: "DLRG Jahresrückblick", db: "1002011" }] });
  assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
  assert.equal(status(ergebnis)[1], "bearbeitungsseite:ok");
  assert.equal(news, 1);
});
