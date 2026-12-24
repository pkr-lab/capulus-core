import { test, before } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { AnwesenheitRunner, launchChromium } from "../../src/runner.js";
import { createServer } from "../../src/server.js";
import { Logger, RunLock } from "../../src/basis.js";
import { startMockIsc, OTHER_EDV, type MockOptions } from "../../../isc-news-bot/test/fixtures/mock-isc.js";
import { browserAvailable } from "../../../isc-news-bot/test/fixtures/browser.js";
import { testConfig } from "../fixtures/config.js";
import { ID_DOPPELT, ID_ERIKA, ID_KEINER, ID_MAX, ID_MITGLIED, MOCK_GRUPPEN, MOCK_TEILNEHMER } from "../fixtures/training.js";

const silent = new Logger(true);
const RUN_TIMEOUT = 180_000;
const AUTH = { Authorization: "Bearer test-token-platzhalter", "Content-Type": "application/json" };

let chromiumReady = true;
before(async () => {
  chromiumReady = await browserAvailable();
});

async function withServer(options: MockOptions, run: (base: string) => Promise<void>): Promise<void> {
  const mock = await startMockIsc(options);
  const cfg = testConfig(mock.baseUrl, { stepTimeoutMs: 5_000 });
  const runner = new AnwesenheitRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
  const server = createServer({ cfg, runner, logger: silent });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mock.close();
  }
}

const post = (base: string, body: unknown, headers: Record<string, string> = AUTH) =>
  fetch(`${base}/anwesenheiten`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

test("POST /anwesenheiten: Token, Prüfung und Auswertung", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await withServer({ trainingTeilnehmer: MOCK_TEILNEHMER, trainingGruppen: MOCK_GRUPPEN, initialEdv: OTHER_EDV }, async (base) => {
    assert.equal((await post(base, {}, { "Content-Type": "application/json" })).status, 401);
    assert.equal((await post(base, "kein json")).status, 400);
    assert.equal((await post(base, { managerIds: ["1"] })).status, 400);
    const response = await post(base, { managerIds: [ID_ERIKA, ID_MAX, ID_MITGLIED, ID_DOPPELT, ID_KEINER], heute: "2026-12-17" });
    assert.equal(response.status, 200);
    const payload = (await response.json()) as {
      von: string;
      bis: string;
      gelesen: { personen: number; gruppen: number; tabellenzeilen: number };
      ergebnisse: Array<{ managerId: string; status: string; anwesend?: number; mitglied?: boolean; nachname?: string }>;
    };
    assert.equal(payload.von, "2026-06-20");
    assert.equal(payload.bis, "2026-12-17");
    assert.deepEqual(payload.gelesen, { personen: MOCK_TEILNEHMER.length, gruppen: 2, tabellenzeilen: MOCK_TEILNEHMER.length });
    assert.deepEqual(
      payload.ergebnisse.map((e) => [e.managerId, e.status, e.anwesend, e.mitglied]),
      [
        [ID_ERIKA, "gefunden", 2, false],
        [ID_MAX, "gefunden", 3, false],
        [ID_MITGLIED, "gefunden", 2, true],
        [ID_DOPPELT, "doppelt", undefined, undefined],
        [ID_KEINER, "nicht_gefunden", undefined, undefined],
      ],
    );
  });
});

test("POST /emails: liest nur gültige E-Mail-Adressen und meldet unlesbare Kontakte", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await withServer({ personenEmails: { 1: ["eltern@example.org", "kaputt"], 3: [] } }, async (base) => {
    const emails = (body: unknown) => fetch(`${base}/emails`, { method: "POST", headers: AUTH, body: JSON.stringify(body) });
    assert.equal((await emails({ personUids: [] })).status, 400);
    assert.equal((await emails({ personUids: ["1"] })).status, 400);
    const response = await emails({ personUids: [1, 2, 3] });
    assert.equal(response.status, 200);
    const payload = (await response.json()) as { kontakte: unknown };
    assert.deepEqual(payload.kontakte, [
      { personUid: 1, emails: ["eltern@example.org"] },
      { personUid: 2, emails: [], emailFehler: true },
      { personUid: 3, emails: [] },
    ]);
  });
});

test("POST /anwesenheiten: fehlt dlrg_DoPost, kommt FORM_CHANGED", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await withServer({ trainingOhneService: true }, async (base) => {
    const response = await post(base, { managerIds: [ID_ERIKA] });
    assert.equal(response.status, 502);
    const payload = (await response.json()) as { errorCode: string; step: string };
    assert.equal(payload.errorCode, "FORM_CHANGED");
    assert.equal(payload.step, "training");
  });
});

test("POST /anwesenheiten: falsche Ansicht wird hergestellt (Gruppe, Filter, Spalten)", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const mock = await startMockIsc({ trainingTeilnehmer: MOCK_TEILNEHMER, trainingGruppen: MOCK_GRUPPEN, trainingFalscheAnsicht: true });
  const cfg = testConfig(mock.baseUrl, { stepTimeoutMs: 5_000 });
  const runner = new AnwesenheitRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
  try {
    const ergebnis = await runner.anwesenheiten({ managerIds: [ID_ERIKA], tage: 180, heute: "2026-12-17" });
    assert.equal(ergebnis.ok, true);
    assert.equal(mock.ansichtLog.at(-1), "nachname,vorname,managerId|");
  } finally {
    await mock.close();
  }
});

test("POST /anwesenheiten: fehlt das Spaltenmenü, werden die Daten trotzdem gelesen", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const mock = await startMockIsc({ trainingTeilnehmer: MOCK_TEILNEHMER, trainingGruppen: MOCK_GRUPPEN, trainingOhneSpaltenmenue: true });
  const cfg = testConfig(mock.baseUrl, { stepTimeoutMs: 3_000 });
  const runner = new AnwesenheitRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
  try {
    const ergebnis = await runner.anwesenheiten({ managerIds: [ID_ERIKA], tage: 180, heute: "2026-12-17" });
    assert.equal(ergebnis.ok, true);
  } finally {
    await mock.close();
  }
});

test("POST /anwesenheiten: fehlt die Teilnehmertabelle, kommt FORM_CHANGED im Schritt ansicht", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await withServer({ trainingOhneTabelle: true }, async (base) => {
    const response = await post(base, { managerIds: [ID_ERIKA] });
    assert.equal(response.status, 502);
    const payload = (await response.json()) as { errorCode: string; step: string };
    assert.equal(payload.errorCode, "FORM_CHANGED");
    assert.equal(payload.step, "ansicht");
  });
});
