import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, pruefRoute, type PruefErgebnis, type Logger } from "./basis.js";
import type { AuskunftApi } from "./runner.js";
import { validiereAnfrage } from "./basis.js";

type ServerDeps = {
  cfg: Config;
  runner: AuskunftApi;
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
      "POST /auskunft": async ({ body }) => runner.auskunft(validiereAnfrage(body)),
    },
  });
}
