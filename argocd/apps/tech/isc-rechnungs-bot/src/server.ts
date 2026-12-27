import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, type Logger } from "./basis.js";
import type { RechnungsApi } from "./runner.js";
import { validateLaufRequest } from "./validation.js";

type ServerDeps = {
  cfg: Config;
  runner: RechnungsApi;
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
      "POST /lauf": async ({ body }) => runner.lauf(validateLaufRequest(body, cfg.modus)),
    },
  });
}
