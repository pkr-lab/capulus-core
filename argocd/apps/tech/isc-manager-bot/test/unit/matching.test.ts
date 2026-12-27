import { test } from "node:test";
import assert from "node:assert/strict";
import { IscBotError } from "../../src/basis.js";
import { isTemporaryManagerId, matchPerson } from "../../src/sync/matching.js";
import type { Candidate, Target } from "../../src/sync/types.js";

const PREFIX = "1002011";

const target: Target = {
  vorname: "Erika",
  nachname: "Musterfrau",
  gebdate: "1990-05-17",
  gender: "1",
  dlrgManagerId: "1002011000001",
  strasse: undefined,
  plz: undefined,
  ort: undefined,
  land: undefined,
  eintritt: undefined,
  festnetz: undefined,
  contacts: [],
  warnings: [],
};

function cand(overrides: Partial<Candidate> = {}): Candidate {
  return { uid: "10", vorname: "Erika", nachname: "Musterfrau", gebdate: "1990-05-17", dlrgManagerId: "", memberships: [], ...overrides };
}

function code(error: unknown): string | undefined {
  return error instanceof IscBotError ? error.code : undefined;
}

test("Abgleich: Treffer über die DLRG-Manager-Id", () => {
  assert.deepEqual(matchPerson([cand({ uid: "11", dlrgManagerId: "1002011000001", vorname: "Erica" })], target, PREFIX), { kind: "byId", uid: "11" });
});

test("Abgleich: Id-Treffer hat Vorrang vor Namenstreffer", () => {
  const match = matchPerson([cand({ uid: "10" }), cand({ uid: "11", dlrgManagerId: "1002011000001", vorname: "Anders" })], target, PREFIX);
  assert.deepEqual(match, { kind: "byId", uid: "11" });
});

test("Abgleich: ohne Id-Treffer genau ein Namenstreffer ohne Id wird zugeordnet", () => {
  assert.deepEqual(matchPerson([cand({ uid: "12", vorname: " erika ", nachname: "MUSTERFRAU" })], target, PREFIX), { kind: "byName", uid: "12" });
});

test("Abgleich: Namenstreffer mit anderer Id ist ein Konflikt", () => {
  assert.throws(
    () => matchPerson([cand({ dlrgManagerId: "1002011700099" })], target, PREFIX),
    (error: unknown) => code(error) === "ISC_CONFLICT",
  );
});

test("Abgleich: mehrere Namenstreffer sind uneindeutig", () => {
  assert.throws(
    () => matchPerson([cand({ uid: "1" }), cand({ uid: "2" })], target, PREFIX),
    (error: unknown) => code(error) === "ISC_AMBIGUOUS",
  );
});

test("Abgleich: mehrere Personen mit derselben Id sind uneindeutig", () => {
  assert.throws(
    () => matchPerson([cand({ uid: "1", dlrgManagerId: "1002011000001" }), cand({ uid: "2", dlrgManagerId: "1002011000001" })], target, PREFIX),
    (error: unknown) => code(error) === "ISC_AMBIGUOUS",
  );
});

test("Abgleich: anderes Geburtsdatum oder anderer Name ergibt keinen Treffer", () => {
  assert.deepEqual(matchPerson([cand({ gebdate: "1990-05-18" }), cand({ nachname: "Muster" })], target, PREFIX), { kind: "none" });
  assert.deepEqual(matchPerson([], target, PREFIX), { kind: "none" });
});

test("Abgleich: Namenstreffer mit vorläufiger Nummer 1002011000xxx wird zugeordnet", () => {
  assert.deepEqual(matchPerson([cand({ uid: "13", dlrgManagerId: "1002011000007" })], { ...target, dlrgManagerId: "1002011700123" }, PREFIX), { kind: "byName", uid: "13" });
});

test("Abgleich: Namenstreffer mit echter Nummer 1002011700xxx ist ein Konflikt", () => {
  assert.throws(
    () => matchPerson([cand({ dlrgManagerId: "1002011700099" })], { ...target, dlrgManagerId: "1002011700123" }, PREFIX),
    (error: unknown) => code(error) === "ISC_CONFLICT",
  );
});

test("isTemporaryManagerId: nur Nummern 1002011000xxx", () => {
  assert.equal(isTemporaryManagerId("1002011000011", PREFIX), true);
  assert.equal(isTemporaryManagerId("1002011700011", PREFIX), false);
  assert.equal(isTemporaryManagerId("2002011000011", PREFIX), false);
  assert.equal(isTemporaryManagerId("", PREFIX), false);
});
