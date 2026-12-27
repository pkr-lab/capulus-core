import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { RunLock, launchChromium, logger } from "../../src/basis.js";
import { loadConfig } from "../../src/config.js";
import { iscPruefung } from "../../src/pruefung.js";
import { AuskunftRunner } from "../../src/runner.js";

const felder = ["check", "nachname", "vorname", "status", "bestaetigtTn", "bestaetigtVerwalter", "hasRechnung", "bezahlt"];
const flag = (wert: string): string => `<i><span class="d-none">${wert}</span></i>`;

function seite(url: URL): string {
  const kopf = `<a id="navbarDropdownMenuLink" title="OG (1002011)">OG</a><button id="LogoutButton">x</button>`;
  if (url.searchParams.get("anm_nr") === "9") return `${kopf}<p>Seite ohne Tabelle</p>`;
  if (url.searchParams.has("anm_nr") && url.searchParams.get("anm_nr") !== "9") {
    return `${kopf}<form id="personcontactform"><div id="personcontactrow0"><select name="contact[0][contact_type]"><option value="3" selected>E-Mail</option></select><input name="contact[0][contact_entry]" value="jan@example.org"></div></form>
<table id="teilnehmerVoraussetzungNachweisliste"><thead><tr><th>Voraussetzung</th><th>Bemerkung</th><th>Erfüllt</th></tr></thead><tbody></tbody></table>
<script>fetch("/apps/seminar?page=restVoraussetzungen&action=offenetn&anm_nr=7&lid=1");
fetch("/apps/seminar?page=restNachweise&action=list&anm_nr=7&lehrgangId=1");
fetch("/apps/seminar?page=planung&action=saveEtwas")</script>`;
  }
  if (url.searchParams.get("id") === "2") {
    return `${kopf}<table id="seminarTeilnehmerEventsTable"><thead><tr>${felder.slice(0, 6).map((f) => `<th data-field="${f}">${f}</th>`).join("")}</tr></thead><tbody><tr>
<td><input name="teilnehmerAuswahlAusTeilnehmerList[]" value="9"></td><td>Muster</td><td>Jan</td><td>aktiv</td><td>${flag("ja")}</td><td>${flag("ja")}</td></tr></tbody></table>`;
  }
  if (url.searchParams.has("id")) {
    return `${kopf}<table id="seminarTeilnehmerEventsTable"><thead><tr>${felder.map((f) => `<th data-field="${f}">${f}</th>`).join("")}</tr></thead><tbody><tr>
<td><input name="teilnehmerAuswahlAusTeilnehmerList[]" value="7"></td><td>Muster</td><td>Jan</td><td>aktiv</td><td>${flag("ja")}</td><td>${flag("nein")}</td><td>${flag("ja")}</td><td>${flag("nein")}</td></tr></tbody></table>`;
  }
  return `${kopf}<table id="LehrgangUebersicht" data-url="/apps/seminar?page=restAdminUebersicht&action=seminarAdminList"></table>`;
}

test("liest Anmeldestand und blockiert Schreibzugriffe", { timeout: 90_000 }, async () => {
  const anfragen: string[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    anfragen.push(req.url ?? "");
    const json = (daten: unknown): void => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(daten));
    };
    if (url.searchParams.get("page") === "restAdminUebersicht") {
      return json([{ id: 1, titel: "Kurs", start: "2027-01-10", status_text: "aktiv", anzahlTnAngemeldetExclWarteliste: 1 }, { id: 2, titel: "Kostenfrei", start: "2027-02-10", status_text: "aktiv", anzahlTnAngemeldetExclWarteliste: 1 }]);
    }
    if (url.searchParams.get("page") === "restNachweise") {
      return json([{ isErfuellt: true, voraussetzungZuErbringen: { beschreibungPublic: "Selbsterklärung" }, beschreibung: "geheim" }]);
    }
    if (url.searchParams.get("page") === "restVoraussetzungen") {
      return json([{ beschreibungPublic: "Erste Hilfe", gruppenSchluessel: 1 }, { beschreibungPublic: "Sanitätsausbildung", gruppenSchluessel: 1 }]);
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(seite(url));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const cfg = loadConfig({
      API_TOKEN: "test",
      ISC_USERNAME: "test",
      ISC_PASSWORD: "test",
      ISC_BASE_URL: `http://127.0.0.1:${port}`,
      ALLOW_HTTP_ISC: "true",
      GLIEDERUNG_EDV: "1002011",
      LISTE_SETTLE_MS: "0",
      STEP_TIMEOUT_MS: "5000",
    });
    const runner = new AuskunftRunner(
      { ...cfg, gliederungEdv: "1002011" },
      launchChromium,
      new RunLock(1000),
      logger,
      () => new Date("2026-12-25T10:00:00Z"),
    );
    const pruefung = await iscPruefung(cfg, launchChromium, new RunLock(1000), logger);
    assert.equal(pruefung.ok, true, JSON.stringify(pruefung));
    assert.deepEqual(pruefung.schritte.map((s) => s.status), ["ok", "ok", "ok"]);
    assert.equal(anfragen.some((pfad) => pfad.includes("saveEtwas")), false);
    assert.ok(pruefung.blockiert.some((eintrag) => eintrag.includes("saveEtwas")));
    const ergebnis = await runner.auskunft({ email: "jan@example.org", personen: [{ vorname: "Jan", nachname: "Muster" }] });
    assert.equal(ergebnis.ok, true, ergebnis.error);
    assert.equal(ergebnis.treffer.length, 2);
    assert.equal(ergebnis.unvollstaendig, true);
    assert.equal(ergebnis.treffer[1]?.sicherheit, "name");
    assert.equal(ergebnis.treffer[1]?.rechnung, null);
    assert.equal(ergebnis.treffer[1]?.voraussetzungen, null);
    assert.equal(ergebnis.treffer[0]?.sicherheit, "email");
    assert.equal(ergebnis.treffer[0]?.rechnung, true);
    assert.deepEqual(ergebnis.treffer[0]?.voraussetzungen, [{ text: "Selbsterklärung", erfuellt: true }, { text: "Erste Hilfe oder Sanitätsausbildung", erfuellt: false }]);
    assert.ok((ergebnis.blockierteZugriffe ?? 0) >= 1);
    assert.equal(anfragen.some((pfad) => pfad.includes("saveEtwas")), false);
  } finally {
    server.close();
  }
});
