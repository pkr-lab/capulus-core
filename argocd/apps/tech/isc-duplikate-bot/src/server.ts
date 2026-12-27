import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, pruefRoute, type PruefErgebnis, type Logger } from "./basis.js";
import type { DuplikateApi } from "./runner.js";
import { validateAuftrag, validateAutomatik } from "./validation.js";

type ServerDeps = {
  cfg: Config;
  runner: DuplikateApi;
  logger?: Logger;
  browserReady?: () => boolean;
  pruefung?: () => Promise<PruefErgebnis>;
};

export function createServer({ cfg, runner, logger, browserReady, pruefung }: ServerDeps): http.Server {
  return createBotServer({
    token: cfg.apiToken,
    maxBodyBytes: cfg.maxBodyBytes,
    logger,
    browserReady,
    routes: {
      ...pruefRoute(pruefung),
      "GET /duplikate": () => runner.duplikate(),
      "POST /zusammenfuehren": async ({ body }) => runner.zusammenfuehren(validateAuftrag(body)),
      "POST /automatik": async ({ body }) => runner.automatik(validateAutomatik(body)),
    },
  });
}
