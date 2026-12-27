import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, type Logger } from "./basis.js";
import type { AuskunftApi } from "./runner.js";
import { validiereAnfrage } from "./basis.js";

type ServerDeps = {
  cfg: Config;
  runner: AuskunftApi;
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
      "POST /auskunft": async ({ body }) => runner.auskunft(validiereAnfrage(body)),
    },
  });
}
