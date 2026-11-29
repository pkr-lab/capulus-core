import { test, before } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { RechnungsRunner, launchChromium } from "../../src/runner.js";
import { IscBotError, Logger, RunLock } from "../../src/basis.js";
import { validateLaufRequest } from "../../src/validation.js";
import { startMockIsc, FREMDES_SEMINAR_ID, SEMINAR_ID, type MockIsc, type MockOptions } from "../fixtures/mock-isc.js";
import { testConfig } from "../fixtures/config.js";
import type { Config } from "../../src/config.js";

const silent = new Logger(true);
const RUN_TIMEOUT = 240_000;
const NACH_MELDESCHLUSS = new Date("2026-11-25T10:00:00Z");
const VOR_MELDESCHLUSS = new Date("2026-11-10T10:00:00Z");

let chromiumReady = true;
before(async () => {
  try {
    const browser = await chromium.launch();
    await browser.close();
  } catch {
    chromiumReady = false;
  }
});

async function mitMock(
  options: MockOptions,
  configOverrides: Partial<Config>,
  lauf: (mock: MockIsc, runner: RechnungsRunner, cfg: Config) => Promise<void>,
  jetzt: Date = options.heute,
): Promise<void> {
  const mock = await startMockIsc(options);
  try {
    const cfg = testConfig(mock.baseUrl, configOverrides);
    const runner = new RechnungsRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent, () => jetzt);
    await lauf(mock, runner, cfg);
  } finally {
    await mock.close();
  }
}

function anfrage(cfg: Config, dryRun: boolean) {
  return validateLaufRequest({ seminarId: SEMINAR_ID, dryRun }, cfg);
}

const ZWEI_TEILNEHMER: MockOptions["teilnehmer"] = [
  { vorname: "Lucas", nachname: "Goldbeck", rechnungsNummer: "1002011-SEMAPP-2026-11-001" },
  { vorname: "Daniela", nachname: "Saxer" },
];

test("Dry-Run nach dem Meldeschluss: Plan wird gezeigt, im ISC wird nichts geschrieben", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock(
    { heute: NACH_MELDESCHLUSS, teilnehmer: ZWEI_TEILNEHMER, rechnungen: [{ empfaenger: "Goldbeck, Lucas", faellig: { j: 2026, m: 12, t: 9 } }] },
    {},
    async (mock, runner, cfg) => {
      const ergebnis = await runner.lauf(anfrage(cfg, true));
      assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
      assert.equal(ergebnis.dryRun, true);
      assert.equal(ergebnis.meldeschlussVorbei, true);
      const lucas = ergebnis.aktionen.find((a) => a.teilnehmer === "Goldbeck, Lucas");
      const daniela = ergebnis.aktionen.find((a) => a.teilnehmer === "Saxer, Daniela");
      assert.equal(lucas?.aktion, "manuell");
      assert.equal(daniela?.aktion, "rechnung_und_bestaetigung");
      assert.equal(daniela?.zahlungsziel, 0);
      assert.equal(daniela?.neuerStatus, "Bestätigt durch Verwalter");
      assert.equal(daniela?.ergebnis, "geplant");
      assert.deepEqual(mock.schreibaufrufe, []);
      assert.equal(mock.zahlungsziel(), 14);
    },
  );
});

test("Echter Lauf: Zahlungsziel 0 vor der Rechnung, danach Status 5, Zahlungsziel wird zurückgesetzt", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock(
    { heute: NACH_MELDESCHLUSS, teilnehmer: ZWEI_TEILNEHMER, rechnungen: [{ empfaenger: "Goldbeck, Lucas", faellig: { j: 2026, m: 12, t: 9 } }] },
    { schreibenErlaubt: true },
    async (mock, runner, cfg) => {
      const ergebnis = await runner.lauf(anfrage(cfg, false));
      assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
      assert.equal(ergebnis.zahlungszielZurueckgesetzt, true);
      assert.deepEqual(
        mock.schreibaufrufe.map((aufruf) => `${aufruf.art}:${aufruf.anmNr ?? aufruf.wert}${aufruf.art === "status" ? `:${aufruf.wert}:${aufruf.mail}` : ""}`),
        ["zahlungsziel:0", "rechnung:4309718", "status:4309718:5:1", "zahlungsziel:14"],
      );
      const daniela = mock.teilnehmer.find((x) => x.vorname === "Daniela");
      assert.equal(daniela?.verwalter, true);
      const rechnung = mock.rechnungen.find((r) => r.nummer === daniela?.rechnungsNummer);
      assert.deepEqual(rechnung?.faellig, rechnung?.datum);
      assert.equal(mock.teilnehmer.find((x) => x.vorname === "Lucas")?.verwalter, false);
      assert.equal(mock.zahlungsziel(), 14);
    },
  );
});

test("Zweiter Lauf: nichts wird doppelt verschickt", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock({ heute: NACH_MELDESCHLUSS, teilnehmer: [{ vorname: "Daniela", nachname: "Saxer" }] }, { schreibenErlaubt: true }, async (mock, runner, cfg) => {
    await runner.lauf(anfrage(cfg, false));
    const nachErstem = mock.schreibaufrufe.length;
    const zweiter = await runner.lauf(anfrage(cfg, false));
    assert.equal(zweiter.ok, true, JSON.stringify(zweiter));
    assert.equal(mock.schreibaufrufe.length, nachErstem);
    assert.equal(zweiter.zaehler?.ausgefuehrt, 0);
  });
});

test("Vor dem Meldeschluss: Zahlungsziel bis einen Tag vor Beginn, nicht 0", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock(
    { heute: VOR_MELDESCHLUSS, teilnehmer: [{ vorname: "Daniela", nachname: "Saxer" }] },
    { schreibenErlaubt: true, faelligVorBeginnTage: 1 },
    async (mock, runner, cfg) => {
      const ergebnis = await runner.lauf(anfrage(cfg, false));
      assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
      assert.equal(ergebnis.meldeschlussVorbei, false);
      const rechnung = mock.rechnungen[0];
      assert.deepEqual(rechnung?.faellig, { j: 2030, m: 1, t: 29 });
      assert.equal(mock.zahlungsziel(), 14);
    },
  );
});

test("Erinnerung und Mahnung: je einmal, auch bei mehreren Läufen", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const basis: MockOptions = {
    heute: new Date("2026-11-25T10:00:00Z"),
    teilnehmer: [{ vorname: "Max", nachname: "Muster", verwalter: true, rechnungsNummer: "1002011-SEMAPP-2026-11-001" }],
    rechnungen: [{ empfaenger: "Muster, Max", status: "versandt", datum: { j: 2026, m: 11, t: 10 }, faellig: { j: 2026, m: 11, t: 24 } }],
  };
  const mock = await startMockIsc(basis);
  try {
    const cfg = testConfig(mock.baseUrl, { schreibenErlaubt: true });
    const lauf = (jetzt: string) => new RechnungsRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent, () => new Date(jetzt));
    const erinnerungen = () => mock.teilnehmer[0]?.historie.filter((h) => h.status === "Zahlungserinnerung").length;

    const eins = await lauf("2026-11-25T10:00:00Z").lauf(anfrage(cfg, false));
    assert.equal(eins.aktionen[0]?.aktion, "erinnerung", JSON.stringify(eins));
    assert.equal(erinnerungen(), 1);

    const nochmal = await lauf("2026-11-26T10:00:00Z").lauf(anfrage(cfg, false));
    assert.equal(nochmal.aktionen[0]?.aktion, "keine", JSON.stringify(nochmal));
    assert.equal(erinnerungen(), 1);

    const mahnung = await lauf("2026-12-09T10:00:00Z").lauf(anfrage(cfg, false));
    assert.equal(mahnung.aktionen[0]?.aktion, "mahnung", JSON.stringify(mahnung));
    assert.equal(erinnerungen(), 2);

    const danach = await lauf("2027-01-05T10:00:00Z").lauf(anfrage(cfg, false));
    assert.equal(danach.aktionen[0]?.aktion, "keine");
    assert.equal(erinnerungen(), 2);
    assert.ok(mock.schreibaufrufe.every((aufruf) => aufruf.art === "status" && aufruf.wert === "25" && aufruf.mail === "1"));
  } finally {
    await mock.close();
  }
});

test("Fehler bei einem Teilnehmer bricht den Lauf für die anderen nicht ab", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock(
    {
      heute: NACH_MELDESCHLUSS,
      teilnehmer: [{ vorname: "Eins", nachname: "Fehler" }, { vorname: "Zwei", nachname: "Gut" }],
      statusFehlerFuer: ["4309717"],
    },
    { schreibenErlaubt: true },
    async (mock, runner, cfg) => {
      const ergebnis = await runner.lauf(anfrage(cfg, false));
      assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
      assert.equal(ergebnis.zaehler?.fehler, 1);
      assert.equal(ergebnis.zaehler?.ausgefuehrt, 1);
      assert.equal(ergebnis.aktionen.find((a) => a.anmNr === "4309717")?.errorCode, "SAVE_UNCONFIRMED");
      assert.equal(mock.teilnehmer.find((x) => x.vorname === "Zwei")?.verwalter, true);
      assert.equal(mock.zahlungsziel(), 14);
    },
  );
});

test("Warteliste, Gäste und Leiter werden nie angefasst", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock(
    {
      heute: NACH_MELDESCHLUSS,
      teilnehmer: [
        { vorname: "Wart", nachname: "Liste", status: "Warteliste" },
        { vorname: "Gast", nachname: "Person", rolle: "Gast" },
        { vorname: "Lei", nachname: "Ter", rolle: "Leiter" },
      ],
    },
    { schreibenErlaubt: true },
    async (mock, runner, cfg) => {
      const ergebnis = await runner.lauf(anfrage(cfg, false));
      assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
      assert.equal(ergebnis.zaehler?.uebersprungen, 3);
      assert.deepEqual(mock.schreibaufrufe, []);
    },
  );
});

test("Freigabe-Sperre: fremdes Seminar wird abgelehnt, bevor das ISC angefasst wird", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock({ heute: NACH_MELDESCHLUSS, teilnehmer: ZWEI_TEILNEHMER }, { schreibenErlaubt: true }, async (mock, runner, cfg) => {
    assert.throws(
      () => validateLaufRequest({ seminarId: FREMDES_SEMINAR_ID, dryRun: false }, cfg),
      (error: unknown) => error instanceof IscBotError && error.code === "SEMINAR_NOT_ALLOWED",
    );
    await assert.rejects(
      runner.lauf({ seminarId: FREMDES_SEMINAR_ID, dryRun: false, stichtag: undefined }),
      (error: unknown) => error instanceof IscBotError && error.code === "SEMINAR_NOT_ALLOWED",
    );
    assert.deepEqual(mock.requests, []);
    assert.deepEqual(mock.schreibaufrufe, []);
  });
});

test("Falsche Zugangsdaten: Lauf scheitert sauber, nichts wird geschrieben", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock({ heute: NACH_MELDESCHLUSS, teilnehmer: ZWEI_TEILNEHMER }, { schreibenErlaubt: true, iscPassword: "falsch-falsch" }, async (mock, runner, cfg) => {
    const ergebnis = await runner.lauf(anfrage(cfg, false));
    assert.equal(ergebnis.ok, false);
    assert.equal(ergebnis.errorCode, "LOGIN_FAILED");
    assert.deepEqual(mock.schreibaufrufe, []);
  });
});

test("Langsame Rechnungsliste: der Bot liest nicht die alte Liste anderer Seminare", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const basis: MockOptions = {
    heute: new Date("2026-11-25T10:00:00Z"),
    teilnehmer: [{ vorname: "Max", nachname: "Muster", verwalter: true, rechnungsNummer: "1002011-SEMAPP-2026-11-001" }],
    rechnungen: [{ empfaenger: "Muster, Max", status: "versandt", datum: { j: 2026, m: 11, t: 10 }, faellig: { j: 2026, m: 11, t: 24 } }],
    filterVerzoegerungMs: 6000,
  };
  await mitMock(basis, {}, async (_mock, runner, cfg) => {
    const ergebnis = await runner.lauf(anfrage(cfg, true));
    assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
    assert.equal(ergebnis.aktionen[0]?.aktion, "erinnerung", JSON.stringify(ergebnis.aktionen));
  });
});

test("Teilnehmerliste lädt beim ersten Mal nicht: der Bot lädt neu statt eine leere Liste zu melden", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock(
    { heute: NACH_MELDESCHLUSS, teilnehmer: [{ vorname: "Daniela", nachname: "Saxer" }], ersteListeLeer: true },
    { stepTimeoutMs: 4000 },
    async (_mock, runner, cfg) => {
      const ergebnis = await runner.lauf(anfrage(cfg, true));
      assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
      assert.equal(ergebnis.aktionen.length, 1);
      assert.equal(ergebnis.aktionen[0]?.aktion, "rechnung_und_bestaetigung");
    },
  );
});
