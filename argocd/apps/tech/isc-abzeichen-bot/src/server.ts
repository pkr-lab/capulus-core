import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, type Logger } from "./basis.js";
import type { AbzeichenApi } from "./runner.js";
import { parseAbnahmenQuery } from "./abfrage.js";

type ServerDeps = {
  cfg: Config;
  runner: AbzeichenApi;
  logger?: Logger;
  browserReady?: () => boolean;
};

export function createServer({ cfg, runner, logger, browserReady }: ServerDeps): http.Server {
  return createBotServer({
    token: cfg.apiToken,
    logger,
    browserReady,
    routes: {
      "GET /abnahmen": async ({ query }) => runner.abnahmen(parseAbnahmenQuery(query)),
    },
  });
}
