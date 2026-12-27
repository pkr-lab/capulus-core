import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { AuskunftRunner } from "./runner.js";

starteBot("isc-auskunft-bot", loadConfig, (cfg, browserReady) =>
  createServer({ cfg, runner: new AuskunftRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger), logger, browserReady }),
);
