import { existsSync } from "node:fs";
import http from "node:http";
import { chromium } from "playwright";
import { isAuthorized } from "./auth.js";
import { ConfigError, HTTP_STATUS_BY_CODE, IscBotError, ValidationError, type ErrorCode } from "./errors.js";
import { logger as defaultLogger, type Logger } from "./logger.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function sendJson(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload), ...headers });
  res.end(payload);
}

export function readBody(req: http.IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, `Request-Body größer als ${maxBytes} Bytes`));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function chromiumInstalled(executablePath: string): boolean {
  return existsSync(executablePath);
}

export type Antwort = { ok: boolean; errorCode?: ErrorCode | undefined };
export type RoutenAnfrage = { body: unknown; query: URLSearchParams };
export type Route = (anfrage: RoutenAnfrage) => Promise<Antwort>;

export type ServerOptionen = {
  token: string;
  routes: Record<string, Route>;
  maxBodyBytes?: number;
  logger?: Logger | undefined;
  browserReady?: (() => boolean) | undefined;
};

export function createBotServer({ token, routes, maxBodyBytes = 64 * 1024, logger: log = defaultLogger, browserReady = () => true }: ServerOptionen): http.Server {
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
      if (!isAuthorized(req.headers.authorization, token)) {
        req.resume();
        return sendJson(res, 401, { ok: false, error: "Nicht autorisiert" });
      }
      const schluessel = `${req.method} ${url.pathname}`;
      const route = Object.hasOwn(routes, schluessel) ? routes[schluessel] : undefined;
      if (!route) {
        req.resume();
        return sendJson(res, 404, { ok: false, error: "Nicht gefunden" });
      }
      let body: unknown;
      if (req.method === "POST") {
        if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
          req.resume();
          return sendJson(res, 415, { ok: false, errorCode: "VALIDATION_FAILED", error: "Content-Type muss application/json sein" });
        }
        const raw = await readBody(req, maxBodyBytes);
        try {
          body = JSON.parse(raw);
        } catch {
          return sendJson(res, 400, { ok: false, errorCode: "VALIDATION_FAILED", error: "Body ist kein gültiges JSON" });
        }
      } else {
        req.resume();
      }
      const result = await route({ body, query: url.searchParams });
      return sendJson(res, result.ok ? 200 : HTTP_STATUS_BY_CODE[result.errorCode ?? "INTERNAL"], result);
    } catch (error) {
      if (error instanceof HttpError) {
        return sendJson(res, error.status, { ok: false, errorCode: "VALIDATION_FAILED", error: error.message });
      }
      if (error instanceof ValidationError) {
        return sendJson(res, 400, { ok: false, errorCode: error.code, error: error.message, details: error.details });
      }
      if (error instanceof IscBotError) {
        const headers: Record<string, string> = error.code === "BUSY" ? { "Retry-After": "60" } : {};
        return sendJson(res, HTTP_STATUS_BY_CODE[error.code], { ok: false, errorCode: error.code, error: error.message }, headers);
      }
      log.error("Unerwarteter Fehler", { path: url.pathname, errorName: error instanceof Error ? error.name : "unbekannt" });
      return sendJson(res, 500, { ok: false, errorCode: "INTERNAL", error: "Interner Fehler" });
    }
  });
}

type StartConfig = { port: number; apiToken: string; iscPassword: string; iscBaseUrl: string; gliederungEdv: string };

export function starteBot<C extends StartConfig>(
  name: string,
  loadConfig: (env: NodeJS.ProcessEnv) => C,
  baue: (cfg: C, browserReady: () => boolean) => http.Server,
  extras: { secrets?: (cfg: C) => string[]; felder?: (cfg: C) => Record<string, unknown>; logger?: Logger } = {},
): void {
  const log = extras.logger ?? defaultLogger;
  let cfg: C;
  try {
    cfg = loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`Konfigurationsfehler: ${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
  for (const secret of [cfg.iscPassword, cfg.apiToken, ...(extras.secrets?.(cfg) ?? [])]) log.registerSecret(secret);

  const server = baue(cfg, () => chromiumInstalled(chromium.executablePath()));
  server.listen(cfg.port, "0.0.0.0", () => {
    log.info(`${name} gestartet`, { port: cfg.port, iscBaseUrl: cfg.iscBaseUrl, gliederungEdv: cfg.gliederungEdv, ...extras.felder?.(cfg) });
  });

  const shutdown = (): void => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
