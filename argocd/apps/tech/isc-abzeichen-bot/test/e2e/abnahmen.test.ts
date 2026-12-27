import { test, before } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { AbzeichenRunner, launchChromium } from "../../src/runner.js";
import { createServer } from "../../src/server.js";
import { Logger, RunLock } from "../../src/basis.js";
import { startMockIsc, OTHER_EDV, type MockOptions } from "../../../../../../libs/isc-common/test/mock-isc.js";
import { browserAvailable } from "../../../../../../libs/isc-common/test/browser.js";
import { MOCK_URKUNDEN } from "../../../../../../libs/isc-common/test/urkunden.js";
import { testConfig } from "../fixtures/config.js";
import type { Details } from "../../src/details.js";

const DETAILS = {
  5001: {
    isAktiv: true,
    isBestaetigt: true,
    lehrgangVon: "2026-10-01",
    lehrgangBis: "2026-10-08",
    lehrgangPlz: "56626",
    lehrgangOrt: "Andernach",
    bemerkung: null,
    person: {
      geschlecht: { bezeichnung: "weiblich" },
      adresse: { strasse: "Musterweg 1", plz: "56626", ort: "Andernach", land: "DE" },
    },
    pruefungskarten: [
      {
        ausgestelltAm: "2026-10-08",
        pruefer: "Prüferin Muster",
        prueferNummer: "10/181/99/01",
        isPruefungErfuellt: true,
        kartenDetails: {
          pruefungsleistungen: [
            { beschreibung: "Sprung vom <b>Beckenrand</b>", pruefungstyp: "praktisch", pruefungszeit: "2026-10-08", pruefer: "Prüferin Muster", isBestanden: true },
          ],
        },
      },
    ],
    dokumente: { SEE: { data: [{ name: "Seepferdchen-Urkunde" }] } },
    historie: [{ createdAt: "2026-10-08 18:00:00", aktion: "Urkunde erstellt", app: "Urkunden-App", user: "Test Benutzer (1)" }],
  },
};

const silent = new Logger(true);
const RUN_TIMEOUT = 180_000;
const AUTH = { Authorization: "Bearer test-token-platzhalter" };

let chromiumReady = true;
before(async () => {
  chromiumReady = await browserAvailable();
});

async function withServer(options: MockOptions, run: (base: string) => Promise<void>): Promise<void> {
  const mock = await startMockIsc(options);
  const cfg = testConfig(mock.baseUrl, { stepTimeoutMs: 5_000 });
  const runner = new AbzeichenRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
  const server = createServer({ cfg, runner, logger: silent });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mock.close();
  }
}

test("GET /abnahmen: Token, Prüfung und Abnahmen des Tages", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await withServer({ urkunden: MOCK_URKUNDEN, urkundenDetails: DETAILS, initialEdv: OTHER_EDV }, async (base) => {
    assert.equal((await fetch(`${base}/abnahmen`)).status, 401);
    assert.equal((await fetch(`${base}/abnahmen?datum=heute`, { headers: AUTH })).status, 400);
    const response = await fetch(`${base}/abnahmen?datum=2026-10-08`, { headers: AUTH });
    assert.equal(response.status, 200);
    const payload = (await response.json()) as { abnahmen: Array<{ name: string; prueferNummer: string; details: Details | null }> };
    assert.deepEqual(
      payload.abnahmen.map((u) => [u.name, u.prueferNummer]),
      [
        ["Erika Beispiel", "10/181/99/01"],
        ["Max Mustermann", "10/181/99/02"],
      ],
    );
    const details = payload.abnahmen[0]?.details;
    assert.equal(details?.strasse, "Musterweg 1");
    assert.equal(details?.status, "aktiv, bestätigt");
    assert.equal(details?.pruefungskarten[0]?.leistungen[0]?.beschreibung, "Sprung vom Beckenrand");
    assert.deepEqual(details?.dokumente, ["Seepferdchen-Urkunde"]);
    assert.equal(details?.historie[0]?.aktion, "Urkunde erstellt");
    assert.equal(payload.abnahmen[1]?.details, null);
  });
});

test("GET /abnahmen: fehlt dlrg_DoPost, kommt FORM_CHANGED", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await withServer({ urkundenOhneService: true }, async (base) => {
    const response = await fetch(`${base}/abnahmen?datum=2026-10-08`, { headers: AUTH });
    assert.equal(response.status, 502);
    const payload = (await response.json()) as { errorCode: string; step: string };
    assert.equal(payload.errorCode, "FORM_CHANGED");
    assert.equal(payload.step, "urkunden");
  });
});
