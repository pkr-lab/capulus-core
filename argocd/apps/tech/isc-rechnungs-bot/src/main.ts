import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { iscPruefung } from "./pruefung.js";
import { RechnungsRunner } from "./runner.js";

starteBot(
  "isc-rechnungs-bot",
  loadConfig,
  (cfg, browserReady) => {
    const lock = new RunLock(cfg.lockWaitMs);
    return createServer({
      cfg,
      runner: new RechnungsRunner(cfg, launchChromium, lock, logger),
      logger,
      browserReady,
      pruefung: () => iscPruefung(cfg, launchChromium, lock, logger),
    });
  },
  { felder: (cfg) => ({ rueckblickTage: cfg.rueckblickTage, horizontTage: cfg.horizontTage, modus: cfg.modus }) },
);
