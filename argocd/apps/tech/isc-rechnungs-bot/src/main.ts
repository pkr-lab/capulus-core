import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { RechnungsRunner } from "./runner.js";

starteBot("isc-rechnungs-bot", loadConfig, (cfg, browserReady) =>
  createServer({ cfg, runner: new RechnungsRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger), logger, browserReady }),
  { felder: (cfg) => ({ rueckblickTage: cfg.rueckblickTage, horizontTage: cfg.horizontTage, modus: cfg.modus }) },
);
