import { loadConfig } from "./config.js";
import { RunLock, launchChromium, starteBot } from "./basis.js";
import { logger } from "./logger.js";
import { createServer } from "./server.js";
import { iscPruefung } from "./pruefung.js";
import { SyncRunner } from "./runner.js";
import { TotpSource } from "./totp.js";

starteBot(
  "isc-manager-bot",
  loadConfig,
  (cfg, browserReady) => {
    const lock = new RunLock(cfg.lockWaitMs);
    return createServer({
      cfg,
      runner: new SyncRunner(cfg, launchChromium, lock, logger, new TotpSource(cfg.sewobeTotpSecret)),
      logger,
      browserReady,
      pruefung: () => iscPruefung(cfg, launchChromium, lock, logger),
    });
  },
  { logger, secrets: (cfg) => [cfg.sewobePassword, cfg.sewobeTotpSecret, ...(cfg.hiorgPassword ? [cfg.hiorgPassword] : [])] },
);
