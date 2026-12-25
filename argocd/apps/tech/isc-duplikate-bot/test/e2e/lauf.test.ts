import { test, before } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { DuplikateRunner, launchChromium, type MergeBericht } from "../../src/runner.js";
import { Logger, RunLock } from "../../src/basis.js";
import { EIGENE, startMockIsc, type MockIsc, type MockPerson } from "../fixtures/mock-isc.js";
import { testConfig } from "../fixtures/config.js";

const silent = new Logger(true);
const RUN_TIMEOUT = 240_000;

let chromiumReady = true;
before(async () => {
  try {
    const browser = await chromium.launch();
    await browser.close();
  } catch {
    chromiumReady = false;
  }
});

async function mitMock(personen: MockPerson[], pruefe: (runner: DuplikateRunner, mock: MockIsc) => Promise<void>): Promise<void> {
  const mock = await startMockIsc(personen);
  try {
    const cfg = testConfig(mock.baseUrl);
    await pruefe(new DuplikateRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), silent), mock);
  } finally {
    await mock.close();
  }
}

function paar(original: Partial<MockPerson> = {}, duplikat: Partial<MockPerson> = {}): MockPerson[] {
  return [
    { id: "100", name: "Muster, Kim", gliederungen: [EIGENE], felder: { mitgliedschaft: [EIGENE], qualifikation: ["Silber"] }, ...original },
    { id: "200", name: "Muster, Kim", wohnort: "Testweg 1", felder: { adresse: ["Testweg 1"], kontakte: ["E-Mail: kim@example.org"] }, ...duplikat },
  ];
}

async function merge(runner: DuplikateRunner, testlauf: boolean, stand?: string, original = "100", duplikat = "200"): Promise<MergeBericht> {
  const ergebnis = await runner.zusammenfuehren({ original, duplikat, testlauf, stand });
  assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
  return ergebnis as MergeBericht;
}

test("Bericht trennt sichere Paare von zu prüfenden und schreibt nichts", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const personen = [
    ...paar(),
    { id: "300", name: "Beispiel, Alex", gliederungen: [EIGENE], felder: { geschlecht: ["männlich"] } },
    { id: "400", name: "Beispiel, Alex", felder: { geschlecht: ["weiblich"] } },
    { id: "500", name: "DLRG, Andernach" },
    { id: "600", name: "DLRG, Andernach" },
  ];
  await mitMock(personen, async (runner, mock) => {
    const ergebnis = await runner.duplikate();
    assert.equal(ergebnis.ok, true, JSON.stringify(ergebnis));
    if (!ergebnis.ok) return;
    assert.deepEqual(ergebnis.sicher.map((g) => g.personen.map((p) => p.id)), [["100", "200"]]);
    assert.deepEqual(ergebnis.pruefen.map((g) => g.gruende), [["Geschlecht widerspricht sich"]]);
    assert.equal(ergebnis.ignoriert, 2);
    assert.deepEqual(mock.schreibaufrufe, []);
  });
});

test("Testlauf zeigt die Einträge, erst der echte Lauf verschiebt und löscht", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock(paar(), async (runner, mock) => {
    const probe = await merge(runner, true);
    assert.equal(probe.status, "geplant");
    assert.deepEqual(probe.eintraege.map((e) => e.feld), ["adresse", "kontakte"]);
    assert.deepEqual(mock.schreibaufrufe, []);

    const echt = await merge(runner, false, probe.stand);
    assert.equal(echt.status, "zusammengefuehrt", JSON.stringify(echt));
    assert.deepEqual(mock.schreibaufrufe, ["auto_move_left:100,200", "loeschen:200->100"]);
    assert.deepEqual(mock.personen.map((p) => p.id), ["100"]);
    assert.deepEqual(mock.personen[0]?.felder?.kontakte, ["E-Mail: kim@example.org"]);
  });
});

test("Veralteter Stand aus dem Testlauf wird abgelehnt", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock(paar(), async (runner, mock) => {
    const echt = await merge(runner, false, "0000000000000000");
    assert.equal(echt.status, "abgelehnt");
    assert.deepEqual(mock.schreibaufrufe, []);
  });
});

test("Bleibt ein Eintrag am Duplikat hängen, wird nicht gelöscht", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const personen = paar({}, { felder: { qualifikation: ["Gold"] }, sperrt: ["Gold"], bleibt: ["Gold"] });
  await mitMock(personen, async (runner, mock) => {
    const echt = await merge(runner, false, (await merge(runner, true)).stand);
    assert.equal(echt.status, "teilweise", JSON.stringify(echt));
    assert.equal(echt.offen[0]?.wert, "Gold");
    assert.ok(!mock.schreibaufrufe.some((a) => a.startsWith("loeschen")));
    assert.equal(mock.personen.length, 2);
  });
});

test("Fremde Gliederung und fremde IDs werden abgelehnt", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const personen = [...paar({}, { gliederungen: ["Ortsgruppe Koblenz e.V."] }), { id: "900", name: "Anders, Robin" }];
  await mitMock(personen, async (runner, mock) => {
    assert.deepEqual((await merge(runner, true)).gruende, ["Mitglied in anderer Gliederung"]);
    assert.equal((await merge(runner, true, undefined, "100", "900")).status, "abgelehnt");
    assert.deepEqual(mock.schreibaufrufe, []);
  });
});

test("Platzhalter-Adresse wird im Testlauf angekündigt und beim echten Lauf auf beiden Seiten gelöscht", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const fremd = "E-Mail: peter.kretzer@dlrg.org";
  const personen = paar({ felder: { kontakte: [fremd] } }, { felder: { kontakte: [fremd, "E-Mail: kim@example.org"] } });
  await mitMock(personen, async (runner, mock) => {
    const probe = await merge(runner, true);
    assert.equal(probe.platzhalter.length, 2);
    assert.deepEqual(probe.eintraege.map((e) => e.wert), ["E-Mail: kim@example.org"]);
    assert.deepEqual(mock.schreibaufrufe, []);

    const echt = await merge(runner, false, probe.stand);
    assert.equal(echt.status, "zusammengefuehrt", JSON.stringify(echt));
    assert.deepEqual(mock.schreibaufrufe, ["dienst:delete1", "dienst:delete2", "auto_move_left:100,200", "loeschen:200->100"]);
    assert.deepEqual(mock.personen[0]?.felder?.kontakte, ["E-Mail: kim@example.org"]);
  });
});

test("Platzhalter-Anschrift wird gelöscht und nicht übernommen", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const fremd = "Private Anschrift: Augsbergweg 58, 56626 Andernach";
  await mitMock(paar({}, { wohnort: fremd, felder: { adresse: [fremd] } }), async (runner, mock) => {
    const probe = await merge(runner, true);
    assert.deepEqual(probe.platzhalter, [{ feld: "adresse 200", wert: fremd }]);
    assert.deepEqual(probe.eintraege, []);

    const echt = await merge(runner, false, probe.stand);
    assert.equal(echt.status, "zusammengefuehrt", JSON.stringify(echt));
    assert.deepEqual(mock.schreibaufrufe, ["dienst:delete2", "loeschen:200->100"]);
    assert.deepEqual(mock.personen[0]?.felder?.adresse ?? [], []);
  });
});

function zweiPaare(erstes: Partial<MockPerson> = {}): MockPerson[] {
  return [
    ...paar({}, erstes),
    { id: "300", name: "Beispiel, Alex", gliederungen: [EIGENE] },
    { id: "400", name: "Beispiel, Alex" },
    { id: "500", name: "Zweifel, Jo", gliederungen: [EIGENE] },
    { id: "600", name: "Zweifel, Jo-Marie" },
  ];
}

test("Automatik führt nur sichere Paare zusammen, im Testlauf keines", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await mitMock(zweiPaare(), async (runner, mock) => {
    const probe = await runner.automatik({ testlauf: true });
    assert.ok(probe.ok);
    assert.deepEqual(mock.schreibaufrufe, []);

    const echt = await runner.automatik({ testlauf: false });
    assert.ok(echt.ok);
    assert.equal(echt.abgebrochen, false);
    assert.deepEqual(echt.ergebnisse.map((e) => e.ok && e.status), ["zusammengefuehrt", "zusammengefuehrt"]);
    assert.equal(echt.pruefen.length, 1);
    assert.deepEqual(mock.personen.map((p) => p.id), ["100", "300", "500", "600"]);
  });
});

test("Automatik bricht beim ersten Problem ab", { timeout: RUN_TIMEOUT }, async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const personen = zweiPaare({ felder: { qualifikation: ["Gold"] }, sperrt: ["Gold"], bleibt: ["Gold"] });
  await mitMock(personen, async (runner, mock) => {
    const echt = await runner.automatik({ testlauf: false });
    assert.ok(echt.ok);
    assert.equal(echt.abgebrochen, true);
    assert.equal(echt.ergebnisse.length, 1);
    assert.equal(echt.ausstehend.length, 1);
    assert.ok(!mock.schreibaufrufe.some((a) => a.startsWith("loeschen")));
    assert.equal(mock.personen.length, personen.length);
  });
});

for (const [titel, adresse, status] of [
  ["Gleiche Anschrift in anderer Schreibweise verhindert das Löschen nicht", "Robert-Koch Straße 10", "zusammengefuehrt"],
  ["Eine andere Anschrift, die am Duplikat hängt, verhindert das Löschen", "Ringstraße 1", "teilweise"],
] as const) {
  test(titel, { timeout: RUN_TIMEOUT }, async (t) => {
    if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
    const personen = paar(
      { wohnort: "Robert-Koch-Straße 10", felder: { mitgliedschaft: [EIGENE], adresse: ["Robert-Koch-Straße 10"] } },
      { wohnort: adresse, felder: { adresse: [adresse] }, bleibt: [adresse] },
    );
    await mitMock(personen, async (runner, mock) => {
      const probe = await runner.zusammenfuehren({ original: "100", duplikat: "200", testlauf: true, stand: undefined });
      assert.ok(probe.ok && probe.status === "geplant");
      const echt = await runner.zusammenfuehren({ original: "100", duplikat: "200", testlauf: false, stand: probe.stand });
      assert.equal(echt.ok && echt.status, status);
      assert.equal(mock.personen.some((p) => p.id === "200"), status === "teilweise");
    });
  });
}
