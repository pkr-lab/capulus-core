import http from "node:http";
import type { Config } from "./config.js";
import { parseAbnahmenQuery } from "./abfrage.js";
import {
  HTTP_STATUS_BY_CODE,
  IscBotError,
  ValidationError,
  isAuthorized,
  logger as defaultLogger,
  sendJson,
  type Logger,
} from "./basis.js";
import type { AbzeichenApi } from "./runner.js";

type ServerDeps = {
  cfg: Config;
  runner: AbzeichenApi;
  logger?: Logger;
  browserReady?: () => boolean;
};

export function createServer(deps: ServerDeps): http.Server {
  const log = deps.logger ?? defaultLogger;
  const { cfg, runner } = deps;
  const browserReady = deps.browserReady ?? (() => true);

  return http.createServer(async (req, res) => {
    const started = Date.now();
    const url = new URL(req.url ?? "/", "http://localhost");
    res.on("finish", () => {
      log.info("http", { method: req.method, path: url.pathname, status: res.statusCode, durationMs: Date.now() - started });
    });
    req.resume();

    try {
      if (req.method === "GET" && url.pathname === "/healthz") {
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === "GET" && url.pathname === "/readyz") {
        const ready = browserReady();
        return sendJson(res, ready ? 200 : 503, { ok: ready });
      }
      if (!isAuthorized(req.headers.authorization, cfg.apiToken)) {
        return sendJson(res, 401, { ok: false, error: "Nicht autorisiert" });
      }
      if (req.method === "GET" && url.pathname === "/abnahmen") {
        const result = await runner.abnahmen(parseAbnahmenQuery(url.searchParams));
        if (result.ok) return sendJson(res, 200, result);
        return sendJson(res, HTTP_STATUS_BY_CODE[result.errorCode], result);
      }
      return sendJson(res, 404, { ok: false, error: "Nicht gefunden" });
    } catch (error) {
      if (error instanceof ValidationError) {
        return sendJson(res, 400, { ok: false, errorCode: error.code, error: error.message, details: error.details });
      }
      if (error instanceof IscBotError && error.code === "BUSY") {
        return sendJson(res, 429, { ok: false, errorCode: error.code, error: error.message }, { "Retry-After": "60" });
      }
      log.error("Unerwarteter Fehler", { path: url.pathname, errorName: error instanceof Error ? error.name : "unbekannt" });
      return sendJson(res, 500, { ok: false, errorCode: "INTERNAL", error: "Interner Fehler" });
    }
  });
}
