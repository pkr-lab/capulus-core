import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { iscPruefung } from "./pruefung.js";
import { AbzeichenRunner } from "./runner.js";

starteBot("isc-abzeichen-bot", loadConfig, (cfg, browserReady) => {
  const lock = new RunLock(cfg.lockWaitMs);
  return createServer({
    cfg,
    runner: new AbzeichenRunner(cfg, launchChromium, lock, logger),
    logger,
    browserReady,
    pruefung: () => iscPruefung(cfg, launchChromium, lock, logger),
  });
});
