import http from "node:http";
import type { Config } from "./config.js";
import { parseAnwesenheitenQuery, parseEmailsQuery } from "./abfrage.js";
import {
  HTTP_STATUS_BY_CODE,
  HttpError,
  IscBotError,
  ValidationError,
  isAuthorized,
  logger as defaultLogger,
  readBody,
  sendJson,
  type Logger,
} from "./basis.js";
import { parseAusbildungQuery } from "./ausbildung.js";
import type { AnwesenheitApi } from "./runner.js";

const MAX_BODY_BYTES = 64 * 1024;

type ServerDeps = {
  cfg: Config;
  runner: AnwesenheitApi;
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

    try {
      if (req.method === "GET" && url.pathname === "/healthz") {
        req.resume();
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === "GET" && url.pathname === "/readyz") {
        req.resume();
        const ready = browserReady();
        return sendJson(res, ready ? 200 : 503, { ok: ready });
      }
      if (!isAuthorized(req.headers.authorization, cfg.apiToken)) {
        req.resume();
        return sendJson(res, 401, { ok: false, error: "Nicht autorisiert" });
      }
      const abfragen: Record<string, (body: unknown) => ReturnType<AnwesenheitApi["anwesenheiten" | "emails" | "ausbildungsstunden"]>> = {
        "/anwesenheiten": (body) => runner.anwesenheiten(parseAnwesenheitenQuery(body)),
        "/emails": (body) => runner.emails(parseEmailsQuery(body)),
        "/ausbildungsstunden": (body) => runner.ausbildungsstunden(parseAusbildungQuery(body)),
      };
      const abfrage = req.method === "POST" && Object.hasOwn(abfragen, url.pathname) ? abfragen[url.pathname] : undefined;
      if (abfrage) {
        const roh = await readBody(req, MAX_BODY_BYTES);
        let body: unknown;
        try {
          body = JSON.parse(roh);
        } catch {
          throw new ValidationError(`Ungültige Abfrage für ${url.pathname}`, ["Body ist kein gültiges JSON"]);
        }
        const result = await abfrage(body);
        if (result.ok) return sendJson(res, 200, result);
        return sendJson(res, HTTP_STATUS_BY_CODE[result.errorCode], result);
      }
      req.resume();
      return sendJson(res, 404, { ok: false, error: "Nicht gefunden" });
    } catch (error) {
      if (error instanceof ValidationError) {
        return sendJson(res, 400, { ok: false, errorCode: error.code, error: error.message, details: error.details });
      }
      if (error instanceof HttpError) {
        return sendJson(res, error.status, { ok: false, errorCode: "VALIDATION_FAILED", error: error.message });
      }
      if (error instanceof IscBotError && error.code === "BUSY") {
        return sendJson(res, 429, { ok: false, errorCode: error.code, error: error.message }, { "Retry-After": "60" });
      }
      log.error("Unerwarteter Fehler", { path: url.pathname, errorName: error instanceof Error ? error.name : "unbekannt" });
      return sendJson(res, 500, { ok: false, errorCode: "INTERNAL", error: "Interner Fehler" });
    }
  });
}
