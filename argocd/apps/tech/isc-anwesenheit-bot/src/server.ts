import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, type Logger } from "./basis.js";
import type { AnwesenheitApi } from "./runner.js";
import { parseAnwesenheitenQuery, parseEmailsQuery } from "./abfrage.js";
import { parseAusbildungQuery } from "./ausbildung.js";

type ServerDeps = {
  cfg: Config;
  runner: AnwesenheitApi;
  logger?: Logger;
  browserReady?: () => boolean;
};

export function createServer({ cfg, runner, logger, browserReady }: ServerDeps): http.Server {
  return createBotServer({
    token: cfg.apiToken,
    logger,
    browserReady,
    routes: {
      "POST /anwesenheiten": async ({ body }) => runner.anwesenheiten(parseAnwesenheitenQuery(body)),
      "POST /emails": async ({ body }) => runner.emails(parseEmailsQuery(body)),
      "POST /ausbildungsstunden": async ({ body }) => runner.ausbildungsstunden(parseAusbildungQuery(body)),
    },
  });
}
