import { chromium } from "playwright";
import { loadConfig } from "./config.js";
import { ConfigError, RunLock, logger } from "./basis.js";
import { createServer, chromiumInstalled } from "./server.js";
import { DuplikateRunner, launchChromium } from "./runner.js";

function startup(): void {
  let cfg;
  try {
    cfg = loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`Konfigurationsfehler: ${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
  logger.registerSecret(cfg.iscPassword);
  logger.registerSecret(cfg.apiToken);

  const runner = new DuplikateRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger);
  const server = createServer({
    cfg,
    runner,
    logger,
    browserReady: () => chromiumInstalled(chromium.executablePath()),
  });

  server.listen(cfg.port, "0.0.0.0", () => {
    logger.info("isc-duplikate-bot gestartet", {
      port: cfg.port,
      iscBaseUrl: cfg.iscBaseUrl,
      gliederungEdv: cfg.gliederungEdv,
    });
  });

  const shutdown = (): void => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

startup();
