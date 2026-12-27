import type http from "node:http";
import type { Config } from "./config.js";
import { createBotServer, pruefRoute, type PruefErgebnis, parseUrkundenQuery, type Logger, type UrkundenQuery } from "./basis.js";
import type { NewsResult, CategoriesResult, UrkundenResult } from "./runner.js";
import { validateNewsRequest } from "./validation.js";

type NewsApi = {
  createNews(news: ReturnType<typeof validateNewsRequest>): Promise<NewsResult>;
  listCategories(): Promise<CategoriesResult>;
  listUrkunden(query: UrkundenQuery): Promise<UrkundenResult>;
};

type ServerDeps = {
  cfg: Config;
  runner: NewsApi;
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
      "GET /categories": () => runner.listCategories(),
      "GET /urkunden": async ({ query }) => runner.listUrkunden(parseUrkundenQuery(query)),
      "POST /news": async ({ body }) => runner.createNews(validateNewsRequest(body, cfg)),
    },
  });
}
