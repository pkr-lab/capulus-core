import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { IscBotError, Logger, basisConfig, boolFromEnv, createBotServer, intFromEnv, requiredFromEnv, type Route } from "../../src/basis.js";

const ENV = { API_TOKEN: "test-token-platzhalter", ISC_USERNAME: "test", ISC_PASSWORD: "test" };
const AUTH = { Authorization: "Bearer test-token-platzhalter" };
const JSON_AUTH = { ...AUTH, "Content-Type": "application/json" };

test("Env: Zahlen, Schalter und Pflichtwerte werden geprüft", () => {
  assert.equal(intFromEnv({}, "X", 7, 1), 7);
  assert.equal(intFromEnv({ X: "12" }, "X", 7, 1), 12);
  assert.throws(() => intFromEnv({ X: "0" }, "X", 7, 1), /ganze Zahl/);
  assert.throws(() => intFromEnv({ X: "1.5" }, "X", 7, 1), /ganze Zahl/);
  assert.equal(boolFromEnv({}, "X", true), true);
  assert.equal(boolFromEnv({ X: " FALSE " }, "X", true), false);
  assert.throws(() => boolFromEnv({ X: "ja" }, "X", false), /true/);
  assert.throws(() => requiredFromEnv({ X: "  " }, "X"), /Pflicht/);
});

test("Env: Grundkonfiguration mit Standardwerten, http nur ausdrücklich", () => {
  const cfg = basisConfig(ENV);
  assert.equal(cfg.port, 8080);
  assert.equal(cfg.iscBaseUrl, "https://dlrg.net");
  assert.equal(cfg.screenshotBeiFehler, false);
  assert.throws(() => basisConfig({ ...ENV, ISC_BASE_URL: "http://dlrg.net" }), /https/);
  assert.equal(basisConfig({ ...ENV, ISC_BASE_URL: "http://localhost:1/", ALLOW_HTTP_ISC: "true" }).iscBaseUrl, "http://localhost:1");
});

test("Server: Token, Routen, Body-Grenze und Fehlercodes", async () => {
  const routes: Record<string, Route> = {
    "POST /echo": async ({ body }) => ({ ok: true, body }),
    "GET /belegt": async () => {
      throw new IscBotError("BUSY", "belegt");
    },
    "GET /kaputt": async () => {
      throw new Error("geheim");
    },
  };
  const server = createBotServer({ token: ENV.API_TOKEN, routes, maxBodyBytes: 32, logger: new Logger(true), browserReady: () => false });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: string, headers: Record<string, string> = JSON_AUTH) => fetch(`${base}/echo`, { method: "POST", headers, body });
  try {
    assert.equal((await fetch(`${base}/healthz`)).status, 200);
    assert.equal((await fetch(`${base}/readyz`)).status, 503);
    assert.equal((await fetch(`${base}/belegt`)).status, 401);
    assert.equal((await fetch(`${base}/fehlt`, { headers: AUTH })).status, 404);
    assert.equal((await fetch(`${base}/constructor`, { headers: AUTH })).status, 404);
    assert.deepEqual(await (await post('{"a":1}')).json(), { ok: true, body: { a: 1 } });
    assert.equal((await post("{}", AUTH)).status, 415);
    assert.equal((await post("{")).status, 400);
    assert.equal((await post(JSON.stringify({ a: "x".repeat(64) }))).status, 413);
    const belegt = await fetch(`${base}/belegt`, { headers: AUTH });
    assert.equal(belegt.headers.get("retry-after"), "60");
    const kaputt = await fetch(`${base}/kaputt`, { headers: AUTH });
    assert.equal(kaputt.status, 500);
    assert.equal((await kaputt.text()).includes("geheim"), false);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
