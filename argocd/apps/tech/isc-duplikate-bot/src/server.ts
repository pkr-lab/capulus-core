import http from "node:http";
import type { Config } from "./config.js";
import {
  HTTP_STATUS_BY_CODE,
  HttpError,
  IscBotError,
  ValidationError,
  chromiumInstalled,
  isAuthorized,
  logger as defaultLogger,
  readBody,
  sendJson,
  type Logger,
} from "./basis.js";
import type { DuplikateApi } from "./runner.js";
import { validateAuftrag, validateAutomatik } from "./validation.js";

export { chromiumInstalled };

type ServerDeps = {
  cfg: Config;
  runner: DuplikateApi;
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
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === "GET" && url.pathname === "/readyz") {
        const ready = browserReady();
        return sendJson(res, ready ? 200 : 503, { ok: ready });
      }
      if (!isAuthorized(req.headers.authorization, cfg.apiToken)) {
        req.resume();
        return sendJson(res, 401, { ok: false, error: "Nicht autorisiert" });
      }
      if (req.method === "GET" && url.pathname === "/duplikate") {
        req.resume();
        const result = await runner.duplikate();
        return sendJson(res, result.ok ? 200 : HTTP_STATUS_BY_CODE[result.errorCode], result);
      }
      if (req.method === "POST" && (url.pathname === "/zusammenfuehren" || url.pathname === "/automatik")) {
        const contentType = req.headers["content-type"] ?? "";
        if (!contentType.startsWith("application/json")) {
          req.resume();
          return sendJson(res, 415, { ok: false, errorCode: "VALIDATION_FAILED", error: "Content-Type muss application/json sein" });
        }
        const raw = await readBody(req, cfg.maxBodyBytes);
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return sendJson(res, 400, { ok: false, errorCode: "VALIDATION_FAILED", error: "Body ist kein gültiges JSON" });
        }
        const result =
          url.pathname === "/automatik"
            ? await runner.automatik(validateAutomatik(parsed))
            : await runner.zusammenfuehren(validateAuftrag(parsed));
        return sendJson(res, result.ok ? 200 : HTTP_STATUS_BY_CODE[result.errorCode], result);
      }
      req.resume();
      return sendJson(res, 404, { ok: false, error: "Nicht gefunden" });
    } catch (error) {
      if (error instanceof HttpError) {
        return sendJson(res, error.status, { ok: false, errorCode: "VALIDATION_FAILED", error: error.message });
      }
      if (error instanceof ValidationError) {
        return sendJson(res, 400, { ok: false, errorCode: error.code, error: error.message, details: error.details });
      }
      if (error instanceof IscBotError && error.code === "BUSY") {
        return sendJson(res, 429, { ok: false, errorCode: error.code, error: error.message }, { "Retry-After": "60" });
      }
      if (error instanceof IscBotError) {
        return sendJson(res, HTTP_STATUS_BY_CODE[error.code], { ok: false, errorCode: error.code, error: error.message });
      }
      log.error("Unerwarteter Fehler", { path: url.pathname, errorName: error instanceof Error ? error.name : "unbekannt" });
      return sendJson(res, 500, { ok: false, errorCode: "INTERNAL", error: "Interner Fehler" });
    }
  });
}
