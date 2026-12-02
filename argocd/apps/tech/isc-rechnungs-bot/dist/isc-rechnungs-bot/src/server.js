import http from "node:http";
import { HTTP_STATUS_BY_CODE, HttpError, IscBotError, ValidationError, chromiumInstalled, isAuthorized, logger as defaultLogger, readBody, sendJson, } from "./basis.js";
import { validateLaufRequest } from "./validation.js";
export { chromiumInstalled };
export function createServer(deps) {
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
            if (req.method === "POST" && url.pathname === "/lauf") {
                const contentType = req.headers["content-type"] ?? "";
                if (!contentType.startsWith("application/json")) {
                    req.resume();
                    return sendJson(res, 415, { ok: false, errorCode: "VALIDATION_FAILED", error: "Content-Type muss application/json sein" });
                }
                const raw = await readBody(req, cfg.maxBodyBytes);
                let parsed;
                try {
                    parsed = JSON.parse(raw);
                }
                catch {
                    return sendJson(res, 400, { ok: false, errorCode: "VALIDATION_FAILED", error: "Body ist kein gültiges JSON" });
                }
                const result = await runner.lauf(validateLaufRequest(parsed, cfg));
                if (result.ok)
                    return sendJson(res, 200, result);
                return sendJson(res, result.errorCode ? HTTP_STATUS_BY_CODE[result.errorCode] : 500, result);
            }
            req.resume();
            return sendJson(res, 404, { ok: false, error: "Nicht gefunden" });
        }
        catch (error) {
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
