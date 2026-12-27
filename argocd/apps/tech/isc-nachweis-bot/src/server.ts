import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, type Logger } from "./basis.js";
import type { NachweisApi } from "./runner.js";
import { validiereAnfrage } from "./entscheidung.js";

type ServerDeps = {
  cfg: Config;
  runner: NachweisApi;
  logger?: Logger;
  browserReady?: () => boolean;
};

export function createServer({ cfg, runner, logger, browserReady }: ServerDeps): http.Server {
  return createBotServer({
    token: cfg.apiToken,
    maxBodyBytes: cfg.maxBodyBytes,
    logger,
    browserReady,
    routes: {
      "POST /nachweise": async ({ body }) => runner.pruefe(validiereAnfrage(body)),
    },
  });
}
