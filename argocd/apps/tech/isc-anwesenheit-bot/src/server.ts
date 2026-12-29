import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, pruefRoute, type PruefErgebnis, type Logger } from "./basis.js";
import type { AnwesenheitApi } from "./runner.js";
import { parseAnwesenheitenQuery, parseEmailsQuery, parseNichtMitgliederQuery } from "./abfrage.js";
import { parseAusbildungQuery } from "./ausbildung.js";
import { parseAenderungQuery, parseJahresendeQuery } from "./jahresende.js";

type ServerDeps = {
  cfg: Config;
  runner: AnwesenheitApi;
  logger?: Logger;
  browserReady?: () => boolean;
  pruefung?: () => Promise<PruefErgebnis>;
};

export function createServer({ cfg, runner, logger, browserReady, pruefung }: ServerDeps): http.Server {
  return createBotServer({
    token: cfg.apiToken,
    logger,
    browserReady,
    routes: {
      ...pruefRoute(pruefung),
      "POST /anwesenheiten": async ({ body }) => runner.anwesenheiten(parseAnwesenheitenQuery(body)),
      "POST /nichtmitglieder": async ({ body }) => runner.nichtMitglieder(parseNichtMitgliederQuery(body)),
      "POST /jahresende": async ({ body }) => runner.jahresende(parseJahresendeQuery(body)),
      "POST /gruppen/aendern": async ({ body }) => runner.gruppenAendern(parseAenderungQuery(body)),
      "POST /emails": async ({ body }) => runner.emails(parseEmailsQuery(body)),
      "POST /ausbildungsstunden": async ({ body }) => runner.ausbildungsstunden(parseAusbildungQuery(body)),
    },
  });
}
