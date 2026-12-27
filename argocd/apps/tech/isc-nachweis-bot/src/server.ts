import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, pruefRoute, type PruefErgebnis, type Logger } from "./basis.js";
import type { NachweisApi } from "./runner.js";
import { validiereAnfrage } from "./entscheidung.js";

type ServerDeps = {
  cfg: Config;
  runner: NachweisApi;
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
      "POST /nachweise": async ({ body }) => runner.pruefe(validiereAnfrage(body)),
    },
  });
}
