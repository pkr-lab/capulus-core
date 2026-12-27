import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { IscNewsRunner } from "./runner.js";

starteBot("isc-news-bot", loadConfig, (cfg, browserReady) =>
  createServer({ cfg, runner: new IscNewsRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger), logger, browserReady }),
);
