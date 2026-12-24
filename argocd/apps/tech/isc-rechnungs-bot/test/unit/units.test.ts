import { test } from "node:test";
import assert from "node:assert/strict";
import { addTage, jetztBerlin, parseBeginn, parseDeTag, parseDeZeitpunkt, parseStichtag, tageZwischen } from "../../src/datum.js";
import { loadConfig, parseSeminarIds } from "../../src/config.js";
import { ConfigError, IscBotError, Logger, ValidationError } from "../../src/basis.js";
import { pruefeFreigabe } from "../../src/freigabe.js";
import { validateLaufRequest } from "../../src/validation.js";
import {
  parseGesamtzeilen,
  parseHistorie,
  parseRechnungsNummern,
  parseRechnungsZeilen,
  parseSeminar,
  parseTeilnehmer,
  spaltenIndex,
} from "../../src/parse.js";

const ENV = { API_TOKEN: "t", ISC_USERNAME: "u", ISC_PASSWORD: "p" };

test("Datumsfunktionen: Parsen, Rechnen über Monats- und Jahresgrenzen", () => {
  assert.deepEqual(parseDeTag("fällig 3.9.2025"), { t: 3, m: 9, j: 2025 });
  assert.equal(parseDeTag("31.02.2026"), undefined);
  assert.deepEqual(addTage({ j: 2026, m: 12, t: 30 }, 3), { j: 2027, m: 1, t: 2 });
  assert.equal(tageZwischen({ j: 2026, m: 2, t: 27 }, { j: 2026, m: 3, t: 1 }), 2);
  assert.deepEqual(parseDeZeitpunkt("29.11.2026 - 17:09")?.tag, { t: 29, m: 11, j: 2026 });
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

test("Konfiguration: Standardwerte, Allowlist und Schreibschutz", () => {
  const cfg = loadConfig(ENV);
  assert.deepEqual(cfg.seminarIds, ["388524"]);
  assert.equal(cfg.schreibenErlaubt, false);
  assert.equal(cfg.faelligVorBeginnTage, 1);
  assert.equal(cfg.erinnerungNachTagen, 1);
  assert.equal(cfg.mahnfristTage, 14);
  assert.equal(cfg.iscBaseUrl, "https://dlrg.net");
});

test("Konfiguration: Pflichtwerte, https, Allowlist-Format", () => {
  assert.throws(() => loadConfig({ ...ENV, ISC_PASSWORD: "" }), ConfigError);
  assert.throws(() => loadConfig({ ...ENV, ISC_BASE_URL: "http://dlrg.net" }), ConfigError);
  assert.throws(() => loadConfig({ ...ENV, SCHREIBEN_ERLAUBT: "vielleicht" }), ConfigError);
  assert.throws(() => parseSeminarIds("abc"), ConfigError);
  assert.throws(() => parseSeminarIds(" , "), ConfigError);
  assert.deepEqual(parseSeminarIds("388524, 1 ,388524"), ["388524", "1"]);
  assert.equal(loadConfig({ ...ENV, FAELLIG_VOR_BEGINN_TAGE: "aus" }).faelligVorBeginnTage, undefined);
});

test("Freigabe-Sperre: nur Seminare der Allowlist", () => {
  const cfg = { seminarIds: ["388524"] };
  assert.equal(pruefeFreigabe(cfg, "388524"), "388524");
  assert.throws(
    () => pruefeFreigabe(cfg, "388525"),
    (error: unknown) => error instanceof IscBotError && error.code === "SEMINAR_NOT_ALLOWED",
  );
  assert.throws(() => pruefeFreigabe(cfg, "388524/../1"), IscBotError);
  assert.throws(() => pruefeFreigabe(cfg, ""), IscBotError);
});

test("Anfrage: Dry-Run ist Standard, Schreiben braucht Freigabe, fremde Seminare werden abgelehnt", () => {
  const cfg = { seminarIds: ["388524"], schreibenErlaubt: false };
  assert.equal(validateLaufRequest({ seminarId: 388524 }, cfg).dryRun, true);
  assert.equal(validateLaufRequest({ seminarId: "388524", dryRun: true, stichtag: "2026-12-01" }, cfg).stichtag?.tag.m, 12);
  assert.throws(() => validateLaufRequest({ seminarId: 388524, dryRun: false }, cfg), ValidationError);
  assert.doesNotThrow(() => validateLaufRequest({ seminarId: 388524, dryRun: false }, { ...cfg, schreibenErlaubt: true }));
  assert.throws(
    () => validateLaufRequest({ seminarId: 1, dryRun: true }, cfg),
    (error: unknown) => error instanceof IscBotError && error.code === "SEMINAR_NOT_ALLOWED",
  );
  assert.throws(() => validateLaufRequest({ seminarId: 388524, dryRun: false, stichtag: "2026-12-01" }, { ...cfg, schreibenErlaubt: true }), ValidationError);
  assert.throws(() => validateLaufRequest({ seminarId: 388524, dryRun: "nein" }, cfg), ValidationError);
  assert.throws(() => validateLaufRequest({ seminarId: 388524, sonst: 1 }, cfg), ValidationError);
  assert.throws(() => validateLaufRequest("x", cfg), ValidationError);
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

test("Parser: Seminar, Gesamtzeilen, Historie, Rechnungsnummern, Rechnungsliste", () => {
  const seminar = parseSeminar({ meldeDatum: "2026-01-28", meldeZeit: "08:00", zahlungsziel: "14", kopfText: "Datum:\n30.01. - 01.02.2030" });
  assert.equal(seminar?.zahlungsziel, 14);
  assert.deepEqual(seminar?.beginn, { j: 2030, m: 1, t: 30 });
  assert.equal(parseSeminar({ meldeDatum: "", meldeZeit: "", zahlungsziel: "14", kopfText: "" }), undefined);
  assert.equal(parseGesamtzeilen(" Zeige Zeile 1 bis 2 von 2 Zeilen. "), 2);
  assert.equal(parseGesamtzeilen(" Zeige Zeile 1 bis 0 von 0 Zeile. "), 0);
  const historie = parseHistorie([["29.11.2026 - 17:09", " aktiv", "Peter", "-", "", ""], ["", "", "", "", "", ""]]);
  assert.equal(historie.length, 1);
  assert.equal(historie[0]?.status, "aktiv");
  assert.deepEqual(parseRechnungsNummern("RPA - 1002011-SEMAPP-2026-11-061 - 90 € und 1002011-SEMAPP-2026-11-061"), ["1002011-SEMAPP-2026-11-061"]);
  const rechnungen = parseRechnungsZeilen(
    ["Lehrgang", "Rech.Nr", "Rechnungsdatum", "Fällig", "Empfänger", "Betrag", "Status"],
    [["RPA", "1002011-SEMAPP-2026-11-061", "29.11.2026", "13.12.2026", "Goldbeck, Lucas", "90,00 €", "offen"], ["x"]],
  );
  assert.equal(rechnungen.length, 1);
  assert.deepEqual(rechnungen[0]?.faellig, { t: 13, m: 12, j: 2026 });
  assert.equal(rechnungen[0]?.status, "offen");
});

test("Logger maskiert registrierte Passwörter", () => {
  const logger = new Logger(true);
  logger.registerSecret("geheimes-passwort");
  assert.equal(logger.redact("Fehler mit geheimes-passwort"), "Fehler mit ***");
});

test("Parser: Spalten werden über data-field gefunden, auch wenn die Überschrift umbenannt ist", () => {
  const felder = ["nachname", "vorname", "rolle_bez", "status", "bestaetigtTn", "hasRechnung", "bestaetigtVerwalter", "bezahlt"];
  const zeile = { anmNr: "1", zellen: ["Beispiel", "Erika", "Teilnehmer", "Bestätigt", "Ja", "Nein", "Ja", "Nein"].map((t) => ({ t, f: null })) };
  const ergebnis = parseTeilnehmer(felder.map((_, i) => `Umbenannt ${i}`), [zeile], felder);
  assert.equal(ergebnis?.[0]?.nachname, "Beispiel");
  assert.equal(ergebnis?.[0]?.verwalter, true);
  assert.equal(ergebnis?.[0]?.rechnung, false);
});
