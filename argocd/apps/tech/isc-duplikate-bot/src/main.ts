import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { DuplikateRunner } from "./runner.js";

starteBot("isc-duplikate-bot", loadConfig, (cfg, browserReady) =>
  createServer({ cfg, runner: new DuplikateRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger), logger, browserReady }),
);
