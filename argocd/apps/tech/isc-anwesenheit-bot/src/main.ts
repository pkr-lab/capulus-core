import { loadConfig } from "./config.js";
import { RunLock, launchChromium, logger, starteBot } from "./basis.js";
import { createServer } from "./server.js";
import { iscPruefung } from "./pruefung.js";
import { AnwesenheitRunner } from "./runner.js";

starteBot("isc-anwesenheit-bot", loadConfig, (cfg, browserReady) => {
  const lock = new RunLock(cfg.lockWaitMs);
  return createServer({
    cfg,
    runner: new AnwesenheitRunner(cfg, launchChromium, lock, logger),
    logger,
    browserReady,
    pruefung: () => iscPruefung(cfg, launchChromium, lock, logger),
  });
});
