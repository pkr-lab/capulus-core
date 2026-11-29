import { test } from "node:test";
import assert from "node:assert/strict";
import { entscheide, zielTage, type Detail, type Rechnung, type Regeln, type SeminarDaten, type Teilnehmer } from "../../src/domain.js";
import { minutenVon, type Jetzt } from "../../src/datum.js";

const SEMINAR: SeminarDaten = {
  meldeschlussMinuten: minutenVon({ j: 2026, m: 11, t: 20 }, 8, 0),
  beginn: { j: 2026, m: 12, t: 20 },
  zahlungsziel: 14,
};

const REGELN: Regeln = { faelligVorBeginnTage: 1, erinnerungNachTagen: 1, mahnfristTage: 14 };

function jetzt(j: number, m: number, t: number, h = 12): Jetzt {
  const tag = { j, m, t };
  return { tag, minuten: minutenVon(tag, h, 0) };
}

function teilnehmer(overrides: Partial<Teilnehmer> = {}): Teilnehmer {
  return {
    anmNr: "1",
    nachname: "Muster",
    vorname: "Max",
    rolle: "Teilnehmender",
    status: "aktiv",
    bestaetigtTn: false,
    rechnung: false,
    verwalter: false,
    bezahlt: false,
    ...overrides,
  };
}

function rechnung(overrides: Partial<Rechnung> = {}): Rechnung {
  return {
    nummer: "1002011-SEMAPP-2026-11-001",
    datum: { j: 2026, m: 11, t: 10 },
    faellig: { j: 2026, m: 11, t: 24 },
    empfaenger: "Muster, Max",
    status: "versandt",
    ...overrides,
  };
}

function detail(historie: Detail["historie"] = [], nummern = ["1002011-SEMAPP-2026-11-001"]): Detail {
  return { rechnungsNummern: nummern, historie };
}

function erinnerung(j: number, m: number, t: number): Detail["historie"][number] {
  const tag = { j, m, t };
  return { tag, minuten: minutenVon(tag, 9, 0), status: "Zahlungserinnerung" };
}

function plan(t: Teilnehmer, jetztWert: Jetzt, d?: Detail, rechnungen: Rechnung[] = []) {
  return entscheide({ seminar: SEMINAR, teilnehmer: t, detail: d, rechnungen, jetzt: jetztWert, regeln: REGELN });
}

test("Teilnehmender vor dem Meldeschluss: Rechnung anlegen und bestätigen, Zahlungsziel bis einen Tag vor Beginn", () => {
  const ergebnis = plan(teilnehmer(), jetzt(2026, 11, 10));
  assert.equal(ergebnis.aktion, "rechnung_und_bestaetigung");
  assert.equal(ergebnis.nachruecker, false);
  assert.equal(ergebnis.rechnungAnlegen, true);
  assert.equal(ergebnis.status?.id, "5");
  assert.equal(ergebnis.zahlungsziel, 39);
});

test("Nach dem Meldeschluss bestätigt: Zahlungsziel 0 vor dem Statuswechsel", () => {
  const ergebnis = plan(teilnehmer(), jetzt(2026, 11, 25));
  assert.equal(ergebnis.aktion, "rechnung_und_bestaetigung");
  assert.equal(ergebnis.nachruecker, true);
  assert.equal(ergebnis.zahlungsziel, 0);
});

test("Genau zum Meldeschluss ist noch kein Nachrücker, eine Minute danach schon", () => {
  assert.equal(plan(teilnehmer(), { tag: { j: 2026, m: 11, t: 20 }, minuten: SEMINAR.meldeschlussMinuten }).nachruecker, false);
  assert.equal(plan(teilnehmer(), { tag: { j: 2026, m: 11, t: 20 }, minuten: SEMINAR.meldeschlussMinuten + 1 }).nachruecker, true);
});

test("Ohne Regel für das Zahlungsziel bleibt der Seminarwert, nur Nachrücker bekommen 0", () => {
  const ohne: Regeln = { ...REGELN, faelligVorBeginnTage: undefined };
  assert.equal(zielTage(SEMINAR, ohne, jetzt(2026, 11, 10)), undefined);
  assert.equal(zielTage(SEMINAR, ohne, jetzt(2026, 11, 25)), 0);
});

test("Zahlungsziel wird nie negativ", () => {
  assert.equal(zielTage({ ...SEMINAR, meldeschlussMinuten: minutenVon({ j: 2027, m: 1, t: 1 }, 0, 0) }, REGELN, jetzt(2026, 12, 30)), 0);
});

test("Warteliste, andere Rollen und andere Status werden nicht angefasst", () => {
  assert.equal(plan(teilnehmer({ status: "Warteliste" }), jetzt(2026, 11, 10)).aktion, "keine");
  assert.equal(plan(teilnehmer({ rolle: "Leiter" }), jetzt(2026, 11, 10)).aktion, "keine");
  assert.equal(plan(teilnehmer({ status: "abgesagt" }), jetzt(2026, 11, 10)).aktion, "keine");
});

test("Rechnung ist schon da, Bestätigung fehlt, vor dem Meldeschluss: nur Status setzen", () => {
  const ergebnis = plan(teilnehmer({ rechnung: true }), jetzt(2026, 11, 10), detail(), [rechnung()]);
  assert.equal(ergebnis.aktion, "bestaetigung");
  assert.equal(ergebnis.rechnungAnlegen, false);
});

test("Nachrücker mit bestehender Rechnung und späterer Fälligkeit: manuell, kein Status", () => {
  const ergebnis = plan(teilnehmer({ rechnung: true }), jetzt(2026, 11, 25), detail(), [rechnung({ faellig: { j: 2026, m: 12, t: 9 } })]);
  assert.equal(ergebnis.aktion, "manuell");
  assert.equal(ergebnis.status, undefined);
});

test("Nachrücker mit bereits fälliger Rechnung darf bestätigt werden", () => {
  const ergebnis = plan(teilnehmer({ rechnung: true }), jetzt(2026, 11, 25), detail(), [rechnung({ faellig: { j: 2026, m: 11, t: 25 } })]);
  assert.equal(ergebnis.aktion, "bestaetigung");
});

test("Bestätigt und noch nicht fällig: nichts tun", () => {
  const ergebnis = plan(teilnehmer({ rechnung: true, verwalter: true }), jetzt(2026, 11, 24), detail(), [rechnung()]);
  assert.equal(ergebnis.aktion, "keine");
});

test("Einen Tag nach Fälligkeit ohne bisherige Erinnerung: Erinnerung", () => {
  const ergebnis = plan(teilnehmer({ rechnung: true, verwalter: true }), jetzt(2026, 11, 25), detail(), [rechnung()]);
  assert.equal(ergebnis.aktion, "erinnerung");
  assert.equal(ergebnis.status?.id, "25");
});

test("Am Fälligkeitstag selbst noch keine Erinnerung", () => {
  const ergebnis = plan(teilnehmer({ rechnung: true, verwalter: true }), jetzt(2026, 11, 24), detail(), [rechnung()]);
  assert.equal(ergebnis.aktion, "keine");
});

test("Bezahlt: weder Erinnerung noch Mahnung", () => {
  assert.equal(plan(teilnehmer({ rechnung: true, verwalter: true, bezahlt: true }), jetzt(2026, 12, 30), detail(), [rechnung()]).aktion, "keine");
  assert.equal(plan(teilnehmer({ rechnung: true, verwalter: true }), jetzt(2026, 12, 30), detail(), [rechnung({ status: "bezahlt" })]).aktion, "keine");
});

test("Erinnerung bereits verschickt, Mahnfrist läuft noch: nichts doppelt", () => {
  const ergebnis = plan(teilnehmer({ rechnung: true, verwalter: true }), jetzt(2026, 12, 8), detail([erinnerung(2026, 11, 25)]), [rechnung()]);
  assert.equal(ergebnis.aktion, "keine");
});

test("14 Tage nach der Erinnerung: Mahnung", () => {
  const ergebnis = plan(teilnehmer({ rechnung: true, verwalter: true }), jetzt(2026, 12, 9), detail([erinnerung(2026, 11, 25)]), [rechnung()]);
  assert.equal(ergebnis.aktion, "mahnung");
  assert.equal(ergebnis.status?.id, "25");
});

test("Erinnerung und Mahnung schon da: keine dritte Aktion", () => {
  const ergebnis = plan(
    teilnehmer({ rechnung: true, verwalter: true }),
    jetzt(2027, 3, 1),
    detail([erinnerung(2026, 11, 25), erinnerung(2026, 12, 9)]),
    [rechnung()],
  );
  assert.equal(ergebnis.aktion, "keine");
});

test("Bestätigt ohne Rechnung oder ohne auffindbare Rechnung: manuell", () => {
  assert.equal(plan(teilnehmer({ verwalter: true }), jetzt(2026, 12, 1)).aktion, "manuell");
  assert.equal(plan(teilnehmer({ rechnung: true, verwalter: true }), jetzt(2026, 12, 1), detail(), []).aktion, "manuell");
});
