import { test } from "node:test";
import assert from "node:assert/strict";
import { abnahmenAm, parseAbnahmenQuery } from "../../src/abfrage.js";
import { STANDARD_PO_NUMMERN, ValidationError, filtereUrkunden } from "../../src/basis.js";
import { MOCK_URKUNDEN } from "../../../../../../libs/isc-common/test/urkunden.js";

test("ohne datum gilt der heutige Tag in Berlin", () => {
  const query = parseAbnahmenQuery(new URLSearchParams(), new Date("2026-10-07T22:30:00Z"));
  assert.equal(query.datum, "2026-10-08");
  assert.deepEqual(query.poNummern, [...STANDARD_PO_NUMMERN]);
});

test("ungültiges datum und ungültige PO-Nummer werden abgelehnt", () => {
  assert.throws(() => parseAbnahmenQuery(new URLSearchParams({ datum: "08.10.2026" })), ValidationError);
  assert.throws(() => parseAbnahmenQuery(new URLSearchParams({ datum: "2026-02-30" })), ValidationError);
  assert.throws(() => parseAbnahmenQuery(new URLSearchParams({ ausbildungen: "abc" })), ValidationError);
});

test("nur Abnahmen mit Prüfung am gesuchten Tag", () => {
  const alle = filtereUrkunden(MOCK_URKUNDEN, STANDARD_PO_NUMMERN);
  assert.equal(abnahmenAm(alle, "2026-10-08").length, 2);
  assert.equal(abnahmenAm(alle, "2026-10-09").length, 0);
});
