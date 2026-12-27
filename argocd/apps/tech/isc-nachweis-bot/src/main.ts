import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { NachweisRunner } from "./runner.js";

starteBot("isc-nachweis-bot", loadConfig, (cfg, browserReady) =>
  createServer({ cfg, runner: new NachweisRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger), logger, browserReady }),
  { felder: (cfg) => ({ modus: cfg.modus }) },
);
