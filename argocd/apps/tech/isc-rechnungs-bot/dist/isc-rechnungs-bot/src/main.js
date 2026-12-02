import { chromium } from "playwright";
import { loadConfig } from "./config.js";
import { ConfigError, RunLock, logger } from "./basis.js";
import { createServer, chromiumInstalled } from "./server.js";
import { RechnungsRunner, launchChromium } from "./runner.js";
function startup() {
    let cfg;
    try {
        cfg = loadConfig(process.env);
    }
    catch (error) {
        if (error instanceof ConfigError) {
            process.stderr.write(`Konfigurationsfehler: ${error.message}\n`);
            process.exit(1);
        }
        throw error;
    }
    logger.registerSecret(cfg.iscPassword);
    logger.registerSecret(cfg.apiToken);
    const runner = new RechnungsRunner(cfg, launchChromium, new RunLock(cfg.lockWaitMs), logger);
    const server = createServer({
        cfg,
        runner,
        logger,
        browserReady: () => chromiumInstalled(chromium.executablePath()),
    });
    server.listen(cfg.port, "0.0.0.0", () => {
        logger.info("isc-rechnungs-bot gestartet", {
            port: cfg.port,
            iscBaseUrl: cfg.iscBaseUrl,
            gliederungEdv: cfg.gliederungEdv,
            seminarIds: cfg.seminarIds.join(","),
            schreibenErlaubt: cfg.schreibenErlaubt,
        });
    });
    const shutdown = () => {
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 5000).unref();
    };
    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
}
startup();
