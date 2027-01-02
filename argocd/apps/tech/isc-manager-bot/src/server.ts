import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, pruefRoute, type PruefErgebnis } from "./basis.js";
import { logger as defaultLogger, type Logger } from "./logger.js";
import type { SyncApi } from "./runner.js";
import { validateNewMembersRequest, validateNewPersonsRequest, validateSyncRequest } from "./validation.js";

type ServerDeps = {
  cfg: Config;
  runner: SyncApi;
  logger?: Logger;
  browserReady?: () => boolean;
  pruefung?: () => Promise<PruefErgebnis>;
};

export function createServer({ cfg, runner, logger = defaultLogger, browserReady, pruefung }: ServerDeps): http.Server {
  return createBotServer({
    token: cfg.apiToken,
    maxBodyBytes: cfg.maxBodyBytes,
    logger,
    browserReady,
    routes: {
      ...pruefRoute(pruefung),
      "POST /mitglieder/pruefen": async () => runner.checkMembers(),
      "POST /sync": async ({ body }) => runner.sync(validateSyncRequest(body)),
      "POST /members/new": async ({ body }) => runner.newMembers(validateNewMembersRequest(body)),
      "POST /personen/anlegen": async ({ body }) => runner.newPersons(validateNewPersonsRequest(body)),
    },
  });
}
