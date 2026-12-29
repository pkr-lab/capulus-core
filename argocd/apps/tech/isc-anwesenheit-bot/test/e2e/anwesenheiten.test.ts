import { test, before } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { AnwesenheitRunner, launchChromium } from "../../src/runner.js";
import { createServer } from "../../src/server.js";
import { Logger, RunLock } from "../../src/basis.js";
import { startMockIsc, OTHER_EDV, type MockOptions } from "../../../../../../libs/isc-common/test/mock-isc.js";
import { browserAvailable } from "../../../../../../libs/isc-common/test/browser.js";
import { testConfig } from "../fixtures/config.js";
import { ID_DOPPELT, ID_ERIKA, ID_KEINER, ID_MAX, ID_MITGLIED, MOCK_GRUPPEN, MOCK_TEILNEHMER, ts } from "../fixtures/training.js";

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
      { personUid: 2, emails: [], emailFehler: true, errorCode: "FORM_CHANGED" },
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

test("Fehlschlag mit SCREENSHOT_BEI_FEHLER: Antwort enthält einen Screenshot", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const mock = await startMockIsc({ trainingOhneService: true });
  try {
    for (const screenshotBeiFehler of [false, true]) {
      const cfg = testConfig(mock.baseUrl, { stepTimeoutMs: 3_000, screenshotBeiFehler });
      const runner = new AnwesenheitRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent);
      const result = await runner.anwesenheiten({ managerIds: [ID_ERIKA], tage: 180, heute: "2026-12-17" });
      assert.ok(!result.ok);
      assert.equal(result.errorCode, "FORM_CHANGED");
      assert.equal(typeof result.screenshotBase64, screenshotBeiFehler ? "string" : "undefined");
    }
  } finally {
    await mock.close();
  }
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

const SEMINAR = { status_text: "aktiv", von: "08:30:00", bis: "00:00:00", fachbereich: "Ausbildung" };

test("POST /ausbildungsstunden: Trainingstage und Seminartermine", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const seminarListe = [
    { ...SEMINAR, id: 1, titel: "Erwachsenenschwimmkurs ESK 1", start: "2026-01-11", ende_anzeige: "2026-01-18" },
    { ...SEMINAR, id: 2, titel: "Crashkurs", start: "2026-03-14", ende_anzeige: "2026-03-15", fachbereich: "Rettungsschwimmen", von: "07:45:00", bis: "13:00:00" },
    { ...SEMINAR, id: 3, titel: "Kraulkurs", start: "2026-09-08", ende_anzeige: "2026-09-15" },
    { ...SEMINAR, id: 4, titel: "Erste-Hilfe-Lehrgang", start: "2026-05-01", ende_anzeige: "2026-05-01", fachbereich: "Erste-Hilfe" },
    { ...SEMINAR, id: 5, titel: "Abgesagt", start: "2026-05-01", ende_anzeige: "2026-05-01", status_text: "abgesagt" },
  ];
  const seminarTermine = { "1": ["11.01.2026", "18.01.2026"], "2": ["14.03.2026", "15.03.2026"], "3": ["08.09.2026", "15.09.2026"] };
  const ipad = { id: 90, personUid: 90, vorname: "Hallenbad", nachname: "IPad 1", anwesenheiten: { [ts("2026-12-10")]: { status: "A" } } };
  const trainer = { id: 91, personUid: 91, vorname: "Tina", nachname: "Trainerin", anwesenheiten: { [ts("2026-12-10")]: { status: "A" } } };
  const gruppen = [...MOCK_GRUPPEN, { id: 3, gldid: 1, name: "Gruppe C", termine: [], teilnehmer: [], trainer: [ipad, trainer] }];
  await withServer({ trainingTeilnehmer: MOCK_TEILNEHMER, trainingGruppen: gruppen, seminarListe, seminarTermine }, async (base) => {
    const abfrage = (body: unknown) => fetch(`${base}/ausbildungsstunden`, { method: "POST", headers: AUTH, body: JSON.stringify(body) });
    assert.equal((await abfrage({ jahr: 2026 })).status, 400);
    const response = await abfrage({
      jahr: 2026,
      trainingsstunden: { "2": 1, "4": 2 },
      fachbereiche: ["Ausbildung", "Rettungsschwimmen"],
      terminStunden: [{ titel: "Erwachsenenschwimmkurs", stunden: 2.5 }],
      kursTrainer: [
        { titel: "Erwachsenenschwimmkurs", trainer: 4 },
        { titel: "Crashkurs", trainer: 3 },
      ],
    });
    assert.equal(response.status, 200);
    const payload = (await response.json()) as {
      training: { tage: Array<{ name: string; termine: number; stunden: number }>; stunden: number; zuWenige: number };
      seminare: Array<{ id: string; termine: number; stunden: number | null }>;
      summe: { seminarStunden: number; gesamt: number; ohneStunden: number; seminarTrainerStunden: number; trainingTrainerStunden: number; ohneTrainer: number };
    };
    assert.deepEqual(
      payload.training.tage.map((tag) => [tag.name, tag.termine, tag.stunden]),
      [["Dienstag", 0, 0], ["Donnerstag", 2, 4]],
    );
    assert.equal(payload.training.zuWenige, 2);
    assert.deepEqual(
      payload.seminare.map((s) => [s.id, s.termine, s.stunden]),
      [["1", 2, 5], ["2", 2, 10.5], ["3", 2, null]],
    );
    assert.equal(payload.summe.seminarStunden, 15.5);
    assert.equal(payload.summe.gesamt, 19.5);
    assert.equal(payload.summe.ohneStunden, 1);
    assert.equal(payload.summe.seminarTrainerStunden, 51.5);
    assert.equal(payload.summe.trainingTrainerStunden, 2);
    assert.equal(payload.summe.ohneTrainer, 1);
  });
});

test("POST /gruppen/aendern: Testlauf ändert nichts, echter Lauf verschiebt und entfernt", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const teilnehmer = MOCK_TEILNEHMER.map((p, i) => ({ ...p, id: 100 + i, trainingsgruppenId: 1 }));
  const gruppen = [...MOCK_GRUPPEN, { id: 3, name: "Kartei-Leichen", teilnehmer: [], trainer: [] }];
  await withServer({ trainingTeilnehmer: teilnehmer, trainingGruppen: gruppen, initialEdv: OTHER_EDV }, async (base) => {
    const aendern = async (body: unknown) => {
      const response = await fetch(`${base}/gruppen/aendern`, { method: "POST", headers: AUTH, body: JSON.stringify(body) });
      const payload = (await response.json()) as { ok: boolean; ergebnisse: { status: string }[] };
      assert.equal(payload.ok, true, JSON.stringify(payload));
      return payload.ergebnisse.map((e) => e.status);
    };
    const max = { personUid: 2, teilnehmerId: 102, gruppenId: 1 };
    const mia = { personUid: 3, teilnehmerId: 103, gruppenId: 1 };
    assert.deepEqual(await aendern({ aktion: "verschieben", zielGruppenId: 3, zuordnungen: [max] }), ["geplant"]);
    assert.deepEqual(await aendern({ aktion: "verschieben", zielGruppenId: 3, zuordnungen: [max], dryRun: false }), ["erledigt"]);
    assert.deepEqual(await aendern({ aktion: "entfernen", zuordnungen: [mia, max], dryRun: false }), ["erledigt", "nicht_gefunden"]);
  });
});
