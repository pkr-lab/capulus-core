import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { iscPruefung } from "./pruefung.js";
import { DuplikateRunner } from "./runner.js";

starteBot("isc-duplikate-bot", loadConfig, (cfg, browserReady) => {
  const lock = new RunLock(cfg.lockWaitMs);
  return createServer({
    cfg,
    runner: new DuplikateRunner(cfg, launchChromium, lock, logger),
    logger,
    browserReady,
    pruefung: () => iscPruefung(cfg, launchChromium, lock, logger),
  });
});
