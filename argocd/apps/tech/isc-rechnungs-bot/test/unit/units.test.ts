import { test } from "node:test";
import assert from "node:assert/strict";
import { addTage, jetztBerlin, parseBeginn, parseDeTag, parseStichtag, tageZwischen } from "../../src/datum.js";
import { loadConfig } from "../../src/config.js";
import { ConfigError, Logger, ValidationError } from "../../src/basis.js";
import { validateLaufRequest } from "../../src/validation.js";
import { parseGesamtzeilen, parseSeminar, parseSeminarListe, parseTeilnehmer, spaltenIndex } from "../../src/parse.js";

const ENV = { API_TOKEN: "t", ISC_USERNAME: "u", ISC_PASSWORD: "p" };

test("Datumsfunktionen: Parsen, Rechnen über Monats- und Jahresgrenzen", () => {
  assert.deepEqual(parseDeTag("fällig 3.9.2025"), { t: 3, m: 9, j: 2025 });
  assert.equal(parseDeTag("31.02.2026"), undefined);
  assert.deepEqual(addTage({ j: 2026, m: 12, t: 30 }, 3), { j: 2027, m: 1, t: 2 });
  assert.equal(tageZwischen({ j: 2026, m: 2, t: 27 }, { j: 2026, m: 3, t: 1 }), 2);
});

test("Beginn aus der Kopfzeile: Bereich, Jahreswechsel und Einzeldatum", () => {
  assert.deepEqual(parseBeginn("Datum:\n30.01. - 01.02.2030"), { t: 30, m: 1, j: 2030 });
  assert.deepEqual(parseBeginn("Datum: 30.12. - 02.01.2027"), { t: 30, m: 12, j: 2026 });
  assert.deepEqual(parseBeginn("Datum: 05.03.2027"), { t: 5, m: 3, j: 2027 });
});

test("Berliner Zeit und Stichtag", () => {
  const winter = jetztBerlin(new Date("2026-01-28T06:59:00Z"));
  assert.deepEqual(winter.tag, { j: 2026, m: 1, t: 28 });
  const spaet = jetztBerlin(new Date("2026-06-30T22:30:00Z"));
  assert.deepEqual(spaet.tag, { j: 2026, m: 7, t: 1 });
  assert.equal(parseStichtag("2026-11-29")?.minuten, parseStichtag("2026-11-29T00:00")?.minuten);
  assert.equal(parseStichtag("29.11.2026"), undefined);
});

test("Konfiguration: Standardwerte", () => {
  const cfg = loadConfig(ENV);
  assert.equal(cfg.modus, "dry");
  assert.equal(cfg.vorlaufTage, 14);
  assert.equal(cfg.horizontTage, 400);
  assert.equal(cfg.faelligVorBeginnTage, 1);
  assert.equal(cfg.iscBaseUrl, "https://dlrg.net");
});

test("Konfiguration: Pflichtwerte, https, Zeitfenster", () => {
  assert.throws(() => loadConfig({ ...ENV, ISC_PASSWORD: "" }), ConfigError);
  assert.throws(() => loadConfig({ ...ENV, ISC_BASE_URL: "http://dlrg.net" }), ConfigError);
  assert.throws(() => loadConfig({ ...ENV, VORLAUF_TAGE: "30", HORIZONT_TAGE: "10" }), ConfigError);
  assert.equal(loadConfig({ ...ENV, MODUS: "active" }).modus, "active");
  assert.throws(() => loadConfig({ ...ENV, MODUS: "scharf" }), ConfigError);
  assert.equal(loadConfig({ ...ENV, FAELLIG_VOR_BEGINN_TAGE: "aus" }).faelligVorBeginnTage, undefined);
});

test("Anfrage: nur stichtag, und den nur im Modus dry", () => {
  assert.equal(validateLaufRequest({}, "active").stichtag, undefined);
  assert.equal(validateLaufRequest({ stichtag: "2026-12-01" }, "dry").stichtag?.tag.m, 12);
  assert.throws(() => validateLaufRequest({ stichtag: "2026-12-01" }, "active"), ValidationError);
  assert.throws(() => validateLaufRequest({ modus: "active" }, "dry"), ValidationError);
  assert.throws(() => validateLaufRequest({ dryRun: false }, "dry"), ValidationError);
  assert.throws(() => validateLaufRequest("x", "dry"), ValidationError);
});

test("Parser: Teilnehmerliste mit Spalten per Überschrift", () => {
  const kopf = ["", "Nr", "Nachname", "Vorname", "Alter", "Gliederung", "Rolle Teilnehmender", "Status aktiv", "Bestätigt Tn nein", "Rechnung nein", "Verwalter nein", "Bezahlt nein", "Verwalter-Notizen"];
  const zelle = (t: string, f: string | null = null) => ({ t, f });
  const zeile = {
    anmNr: "4309717",
    zellen: [zelle(""), zelle("1"), zelle("Goldbeck"), zelle("Lucas"), zelle("31"), zelle(""), zelle("Teilnehmender"), zelle("aktiv"), zelle("", "nein"), zelle("", "ja"), zelle("", "nein"), zelle("", "nein"), zelle("-")],
  };
  const ergebnis = parseTeilnehmer(kopf, [zeile]);
  assert.equal(ergebnis?.[0]?.nachname, "Goldbeck");
  assert.equal(ergebnis?.[0]?.rechnung, true);
  assert.equal(ergebnis?.[0]?.verwalter, false);
  assert.equal(parseTeilnehmer(["Nr", "Name"], [zeile]), undefined);
  assert.equal(spaltenIndex(kopf, "Verwalter"), 10);
});

test("Parser: Seminar, Gesamtzeilen, Seminarliste", () => {
  const seminar = parseSeminar({ meldeDatum: "2026-01-28", meldeZeit: "08:00", zahlungsziel: "14", kopfText: "Datum:\n30.01. - 01.02.2030" });
  assert.equal(seminar?.zahlungsziel, 14);
  assert.deepEqual(seminar?.beginn, { j: 2030, m: 1, t: 30 });
  assert.equal(parseSeminar({ meldeDatum: "", meldeZeit: "", zahlungsziel: "14", kopfText: "" }), undefined);
  assert.equal(parseGesamtzeilen(" Zeige Zeile 1 bis 2 von 2 Zeilen. "), 2);
  const liste = parseSeminarListe(JSON.stringify([{ id: 1, titel: " A  B ", start: "2027-01-12", status_text: "aktiv", anzahlTnAngemeldetExclWarteliste: 3 }]));
  assert.deepEqual(liste, [{ id: "1", beginn: "2027-01-12", anmeldungen: 3, titel: "A B", status: "aktiv", fachbereich: "" }]);
  assert.equal(parseSeminarListe(""), undefined);
  assert.equal(parseSeminarListe(JSON.stringify([{ id: 1 }])), undefined);
});

test("Logger maskiert registrierte Passwörter", () => {
  const logger = new Logger(true);
  logger.registerSecret("geheimes-passwort");
  assert.equal(logger.redact("Fehler mit geheimes-passwort"), "Fehler mit ***");
});

test("Parser: Spalten werden über data-field gefunden, auch wenn die Überschrift umbenannt ist", () => {
  const felder = ["nachname", "vorname", "rolle_bez", "status", "bestaetigtTn", "hasRechnung", "bestaetigtVerwalter", "bezahlt", "gld_bez"];
  const zeile = { anmNr: "1", zellen: ["Beispiel", "Erika", "Teilnehmer", "Bestätigt", "Ja", "Nein", "Ja", "Nein", "Andernach e.V."].map((t) => ({ t, f: null })) };
  const ergebnis = parseTeilnehmer(felder.map((_, i) => `Umbenannt ${i}`), [zeile], felder);
  assert.equal(ergebnis?.[0]?.nachname, "Beispiel");
  assert.equal(ergebnis?.[0]?.verwalter, true);
  assert.equal(ergebnis?.[0]?.rechnung, false);
});
