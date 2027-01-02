import assert from "node:assert/strict";
import { before, test } from "node:test";
import { browserAvailable } from "../fixtures/browser.js";
import { sewobePerson } from "../fixtures/mock-sewobe.js";
import { startMockHiorg, HIORG_PASS, HIORG_USER } from "../fixtures/mock-hiorg.js";
import { withMocks } from "../fixtures/harness.js";

const persons = [
  sewobePerson(),
  sewobePerson({ id: 2, vorname: "Max", nachname: "Ausgetreten", nr: "1002011000002", active: false }),
];
persons.push(sewobePerson({ id: 3, vorname: "Erik Jan", nachname: "Beispiel", nr: "1002011000003" }));
const liste: [string, string][] = [["Beispiel", "Erik"], ["Musterfrau", "Erika"], ["Ausgetreten", "Max"], ["Unbekannt", "Udo"]];

let chromiumReady = true;
before(async () => {
  chromiumReady = await browserAvailable();
});

test("teilt die HiOrg-Liste in Mitglied, nicht mehr Mitglied und nicht gefunden", async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const hiorg = await startMockHiorg(liste);
  try {
    await withMocks({}, { persons }, { hiorgBaseUrl: hiorg.baseUrl, hiorgUsername: HIORG_USER, hiorgPassword: HIORG_PASS }, async ({ runner, sewobe }) => {
      const result = await runner.checkMembers();
      assert.equal(result.ok, true);
      assert.equal(result.gesamt, 4);
      assert.deepEqual(result.abweichend, [{ nachname: "Beispiel", vorname: "Erik", sewobe: "Beispiel, Erik Jan", aktiv: true }]);
      assert.equal(result.mitglied, 1);
      assert.deepEqual(result.nichtMehr, [{ nachname: "Ausgetreten", vorname: "Max" }]);
      assert.deepEqual(result.nichtGefunden, [{ nachname: "Unbekannt", vorname: "Udo" }]);
      assert.equal(sewobe.logins(), 1);
    });
    assert.ok(hiorg.logouts() >= 1);
  } finally {
    await hiorg.close();
  }
});

test("bricht ab, wenn die Liste unvollständig ist", async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  const hiorg = await startMockHiorg(liste, 98);
  try {
    await withMocks({}, { persons }, { hiorgBaseUrl: hiorg.baseUrl, hiorgUsername: HIORG_USER, hiorgPassword: HIORG_PASS }, async ({ runner }) => {
      const result = await runner.checkMembers();
      assert.equal(result.ok, false);
      assert.equal(result.errorCode, "FORM_CHANGED");
    });
  } finally {
    await hiorg.close();
  }
});

test("meldet fehlende HiOrg-Zugangsdaten", async (t) => {
  if (!chromiumReady) return t.skip("Chromium nicht verfügbar");
  await withMocks({}, { persons }, {}, async ({ runner }) => {
    const result = await runner.checkMembers();
    assert.equal(result.ok, false);
    assert.equal(result.errorCode, "LOGIN_FAILED");
  });
});
