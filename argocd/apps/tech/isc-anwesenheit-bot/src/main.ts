import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { AnwesenheitRunner } from "./runner.js";

starteBot("isc-anwesenheit-bot", loadConfig, (cfg, browserReady) =>
  createServer({ cfg, runner: new AnwesenheitRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger), logger, browserReady }),
);
