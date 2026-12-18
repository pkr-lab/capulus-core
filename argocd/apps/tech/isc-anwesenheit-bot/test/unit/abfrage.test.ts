import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAnwesenheitenQuery, tageZurueck } from "../../src/abfrage.js";
import { ValidationError } from "../../src/basis.js";

const ID = "1002011000001";

test("Standard sind 180 Tage und der heutige Tag in Berlin", () => {
  const query = parseAnwesenheitenQuery({ managerIds: [ID, ID] }, new Date("2026-12-17T23:30:00Z"));
  assert.deepEqual(query, { managerIds: [ID], tage: 180, heute: "2026-12-18" });
});

test("ungültige Abfragen werden abgelehnt", () => {
  for (const body of [null, [], {}, { managerIds: [] }, { managerIds: ["123"] }, { managerIds: [ID], tage: 0 }, { managerIds: [ID], tage: 1.5 }, { managerIds: [ID], heute: "17.12.2026" }, { managerIds: [ID], heute: "2026-02-30" }]) {
    assert.throws(() => parseAnwesenheitenQuery(body), ValidationError);
  }
});

test("tageZurueck rechnet über Monats- und Jahresgrenzen", () => {
  assert.equal(tageZurueck("2026-12-17", 180), "2026-06-20");
  assert.equal(tageZurueck("2026-01-05", 10), "2025-12-26");
});
