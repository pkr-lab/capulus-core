import { test } from "node:test";
import assert from "node:assert/strict";
import { hatIscRegeln, parseIscGebuehren, waehleNachIscRegeln, type IscRegeln } from "../../src/regeln.js";

const rohe = (bezeichnung: string, modus: string, vergleich: number | null, wert: string, reihenfolge = 0) => ({
  bezeichnung,
  zuweisungModusShortText: modus,
  vergleichswertId1: vergleich,
  wert1: wert,
  reihenfolgePruefung: reihenfolge,
});
const regeln = (...zeilen: ReturnType<typeof rohe>[]): IscRegeln => ({
  gebuehren: parseIscGebuehren(JSON.stringify(zeilen)) ?? [],
  rollen: { Teilnehmender: "1", Einsatz: "551" },
});
const OPTIONEN = ["Extern (100,00€)", "Einsatz (20,00€)"];
const nachRolle = regeln(rohe("Extern", "Regel", 30, "1"), rohe("Einsatz", "Regel", 30, "551", 1));

test("ISC-Regeln: Rolle, jedem und nur manuell", () => {
  assert.equal(waehleNachIscRegeln(nachRolle, "Einsatz", OPTIONEN).gebuehr, OPTIONEN[1]);
  assert.equal(waehleNachIscRegeln(nachRolle, "Teilnehmender", OPTIONEN).gebuehr, OPTIONEN[0]);
  assert.equal(waehleNachIscRegeln(regeln(rohe("Extern", "jedem", null, "")), "Teilnehmender", OPTIONEN).gebuehr, OPTIONEN[0]);
  assert.equal(hatIscRegeln(regeln(rohe("Extern", "manuell", null, ""))), false);
});

test("ISC-Regeln: unbekannte Regel oder kein Treffer bleibt offen", () => {
  assert.equal(waehleNachIscRegeln(regeln(rohe("Extern", "Regel", 10, "18")), "Teilnehmender", OPTIONEN).gebuehr, undefined);
  assert.equal(waehleNachIscRegeln(nachRolle, "Leiter", OPTIONEN).gebuehr, undefined);
  assert.equal(parseIscGebuehren('[{"title":"Fehler"}]'), undefined);
});
