import { loadConfig } from "./config.js";
import { RunLock, launchChromium, starteBot } from "./basis.js";
import { logger } from "./logger.js";
import { createServer } from "./server.js";
import { SyncRunner } from "./runner.js";
import { TotpSource } from "./totp.js";

starteBot(
  "isc-manager-bot",
  loadConfig,
  (cfg, browserReady) =>
    createServer({
      cfg,
      runner: new SyncRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger, new TotpSource(cfg.sewobeTotpSecret)),
      logger,
      browserReady,
    }),
  { logger, secrets: (cfg) => [cfg.sewobePassword, cfg.sewobeTotpSecret] },
);
