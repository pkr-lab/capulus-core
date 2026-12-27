import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { RunLock, launchChromium, logger } from "../../src/basis.js";
import { loadConfig } from "../../src/config.js";
import { iscPruefung } from "../../src/pruefung.js";
import { NachweisRunner } from "../../src/runner.js";

const felder = ["check", "nachname", "vorname", "status", "bestaetigtTn", "bestaetigtVerwalter"];
const eh = { uid: 2, beschreibungPublic: "Erste-Hilfe-Kurs" };
const alter = { uid: 3, beschreibungPublic: "Mindestalter: 12" };

function seite(url: URL): string {
  const kopf = `<a id="navbarDropdownMenuLink" title="OG (1002011)">OG</a><button id="LogoutButton">x</button>`;
  if (url.searchParams.has("anm_nr")) {
    return `${kopf}<input type="hidden" id="csrf" value="c"><input type="date" id="gebdate" value="2000-05-01"><table id="teilnehmerVoraussetzungNachweisliste"></table>
<script>fetch("/apps/seminar?page=restVoraussetzungen&action=offenetn&anm_nr=7&lid=1");
fetch("/apps/seminar?page=restNachweise&action=list&anm_nr=7&lehrgangId=1")</script>`;
  }
  if (url.searchParams.has("id")) {
    return `${kopf}<table id="seminarTeilnehmerEventsTable"><thead><tr>${felder.map((f) => `<th data-field="${f}">${f}</th>`).join("")}</tr></thead><tbody><tr>
<td><input name="teilnehmerAuswahlAusTeilnehmerList[]" value="7"></td><td>Muster</td><td>Erika</td><td>aktiv</td><td>ja</td><td>ja</td></tr></tbody></table>`;
  }
  return `${kopf}<table id="LehrgangUebersicht" data-url="/apps/seminar?page=restAdminUebersicht&action=seminarAdminList"></table>`;
}

async function lauf(modus: "dry" | "active", teilnehmerSeiteKaputt = false, nachweiseStatus = 200) {
  const geschrieben: string[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const json = (daten: unknown): void => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(daten));
    };
    if (req.method === "POST") {
      let body = "";
      req.on("data", (teil) => (body += teil));
      req.on("end", () => {
        geschrieben.push(body);
        json({});
      });
      return;
    }
    const seiteName = url.searchParams.get("page");
    if (seiteName === "restAdminUebersicht") {
      return json([{ id: 1, lehrgang_nr: "2027-CK01", titel: "Kurs", start: "2027-02-26", status_text: "aktiv", anzahlTnAngemeldetExclWarteliste: 1 }]);
    }
    const gesetzt = geschrieben.map((g) => Number(new URLSearchParams(g).get("vor_id")));
    if (seiteName === "restNachweise") {
      if (req.method === "GET" && nachweiseStatus !== 200) {
        res.writeHead(nachweiseStatus);
        return res.end("Fehler");
      }
      return json([eh, alter].filter((v) => gesetzt.includes(v.uid)).map((v) => ({ isErfuellt: true, voraussetzungZuErbringen: v })));
    }
    if (seiteName === "restVoraussetzungen") return json([eh, alter].filter((v) => !gesetzt.includes(v.uid)));
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(teilnehmerSeiteKaputt && url.searchParams.has("anm_nr") ? seite(url).replace("teilnehmerVoraussetzungNachweisliste", "umgebaut") : seite(url));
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
      MODUS: modus,
    });
    const runner = new NachweisRunner(cfg, launchChromium, new RunLock(1000), logger);
    const pruefung = await iscPruefung(cfg, launchChromium, new RunLock(1000), logger);
    assert.equal(pruefung.ok, !teilnehmerSeiteKaputt && nachweiseStatus === 200, JSON.stringify(pruefung));
    assert.deepEqual(geschrieben, []);
    if (nachweiseStatus !== 200) {
      assert.match(pruefung.schritte[2]?.meldung ?? "", /restNachweise HTTP 500, kein JSON; restVoraussetzungen HTTP 200, Liste/);
    }
    const anmeldung = { seminar: "2027-CK01", vorname: "Erika", nachname: "Muster", elearning: 0, ersteHilfeDatum: "2026-01-20", gesundheit: false };
    const ergebnis = await runner.pruefe(teilnehmerSeiteKaputt ? [anmeldung] : [anmeldung, { ...anmeldung, nachname: "Fremd" }]);
    return { ergebnis, geschrieben };
  } finally {
    server.close();
  }
}

test("Probelauf meldet, was markiert würde, und schreibt nichts", { timeout: 90_000 }, async () => {
  const { ergebnis, geschrieben } = await lauf("dry");
  assert.equal(ergebnis.ok, true, ergebnis.error);
  assert.deepEqual(geschrieben, []);
  assert.deepEqual(ergebnis.ergebnisse[0]!.voraussetzungen.map((v) => v.aktion), ["wuerde_markieren", "wuerde_markieren"]);
  assert.equal(ergebnis.ergebnisse[1]!.status, "nicht_gefunden");
});

test("active hakt genau die erfüllten Voraussetzungen ohne Mail ab", { timeout: 90_000 }, async () => {
  const { ergebnis, geschrieben } = await lauf("active");
  assert.equal(geschrieben.length, 2);
  const body = new URLSearchParams(geschrieben[0]);
  assert.deepEqual(geschrieben.map((g) => new URLSearchParams(g).get("vor_id")), ["2", "3"]);
  assert.equal(body.get("mailOption"), "none");
  assert.equal(ergebnis.ergebnisse[0]!.voraussetzungen[0]!.aktion, "markiert");
});

test("scheitert jede Anmeldung, meldet der Lauf ok=false mit Fehlercode", { timeout: 90_000 }, async () => {
  const { ergebnis } = await lauf("dry", true);
  assert.equal(ergebnis.ok, false);
  assert.equal(ergebnis.errorCode, "FORM_CHANGED");
  assert.equal(ergebnis.ergebnisse[0]!.status, "fehler");
  assert.equal(ergebnis.ergebnisse[0]!.errorCode, "FORM_CHANGED");
});

test("Meldung nennt die ausgefallene Abfrage samt Status", { timeout: 90_000 }, async () => {
  await lauf("dry", false, 500);
});
