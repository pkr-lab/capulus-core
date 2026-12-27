import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { AbzeichenRunner } from "./runner.js";

starteBot("isc-abzeichen-bot", loadConfig, (cfg, browserReady) =>
  createServer({ cfg, runner: new AbzeichenRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger), logger, browserReady }),
);
